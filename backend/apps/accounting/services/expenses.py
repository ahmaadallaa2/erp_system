from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.accounting.models import Expense
from apps.accounting.services.entries import Line, lock_account, money_journal, reverse_entry, write_entry
from apps.accounting.services.system_accounts import system_account
from apps.core.services.locks import lock_by_id


@transaction.atomic
def post(pk, user):
    expense = lock_by_id(Expense, pk)
    if expense.status != Expense.Status.DRAFT:
        raise ValidationError("Only draft expenses can be posted.")
    money = lock_account(expense.paid_from)
    if expense.amount > money.current_balance:
        raise ValidationError(
            f"رصيد الحساب المالي ({money.current_balance}) لا يكفي لصرف المبلغ المطلوب ({expense.amount})."
        )
    about = expense.notes or expense.payee or expense.account.name
    expense.journal_entry = write_entry(
        company=expense.company,
        branch=expense.branch,
        journal=money_journal(money),
        date=expense.date,
        reference=expense.number,
        notes=about,
        center=expense.cost_center,
        ask_center=True,
        lines=[
            Line(expense.account, expense.amount - expense.tax_amount, about),
            *([Line(system_account(expense.company, "vat_input"), expense.tax_amount, about)] if expense.tax_amount else []),
            Line(money, -expense.amount, about),
        ],
    )
    expense.status = Expense.Status.POSTED
    expense.posted_by = user
    expense.posted_at = timezone.now()
    expense.save()
    return expense


@transaction.atomic
def cancel(pk, user, reason):
    expense = lock_by_id(Expense, pk)
    if expense.status != Expense.Status.POSTED:
        raise ValidationError("Only posted expenses can be cancelled.")
    reverse_entry(
        expense.journal_entry,
        reference=f"REV-{expense.number}",
        notes=f"Reversal of expense {expense.number}: {reason}".rstrip(": "),
    )
    expense.status = Expense.Status.CANCELLED
    expense.cancelled_by = user
    expense.cancelled_at = timezone.now()
    expense.cancellation_reason = reason
    expense.save()
    return expense
