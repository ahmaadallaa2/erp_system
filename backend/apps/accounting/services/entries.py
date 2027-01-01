"""Writing journal entries: the one place that turns lines into a posted entry, or into its reversal."""

from dataclasses import dataclass, replace
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.accounting.models import Account, JournalEntry, JournalItem
from apps.accounting.services import cost_centers
from apps.accounting.services.accounting_service import AccountingService

ZERO = Decimal("0.00")

JOURNALS = {
    "GEN": ("General Journal", "general"),
    "CSH": ("دفتر الخزينة", "cash"),
    "BNK": ("دفتر البنك", "bank"),
}


@dataclass(frozen=True)
class Line:
    """One line of an entry. A positive amount is a debit, a negative one a credit."""

    account: Account
    amount: Decimal
    description: str
    partner: object = None
    cost_center: object = None


def journal(company, code):
    name, kind = JOURNALS[code]
    return AccountingService._get_or_create_journal(company, code, name, kind)


def money_journal(account):
    """The journal of money that leaves or enters this account: the bank's for the bank, else the cash one."""
    return journal(account.company, "BNK" if account.code == "1001" else "CSH")


def check_money_account(company, account, field="account"):
    """Refuses an account that money cannot sit in: a receivable, a group, a VAT account or one of another company."""
    usable = account.account_type == "asset" and account.is_postable and account.is_active and not account.is_deleted
    if account.company_id != company.pk or not usable or account.allow_reconciliation or account.system_role:
        raise ValidationError({field: "Choose a cash or bank account that can be posted to."})


def lock_account(account):
    """
    Two documents that spend from one account at the same moment must see each other. `no_key`: see core/services/locks.
    """
    return Account.objects.select_for_update(no_key=True).get(pk=account.pk)


@transaction.atomic
def write_entry(*, company, branch, journal, date, reference, notes, lines, post=True, center=None, ask_center=False, **fields):
    """`center`: that of the document, for all of its lines. `ask_center`: a person could have chosen one, so it may be required."""
    entry = JournalEntry.objects.create(
        company=company, branch=branch, journal=journal, date=date, reference=reference, notes=notes, **fields
    )
    add_lines(entry, [replace(line, cost_center=center) for line in lines] if center else lines)
    if ask_center:
        cost_centers.check(entry)
    if post:
        entry.post()
    return entry


def add_lines(entry, lines):
    for line in lines:
        if line.amount:
            JournalItem.objects.create(
                entry=entry,
                account=line.account,
                partner=line.partner,
                cost_center=line.cost_center,
                description=line.description[:255],
                debit=max(line.amount, ZERO),
                credit=max(-line.amount, ZERO),
            )


@transaction.atomic
def reverse_entry(entry, *, reference, notes, **fields):
    """A posted entry of today that takes this one back. The entry itself stays as it is."""
    if entry.status != "posted":
        raise ValidationError("Only posted journal entries can be reversed.")
    items = entry.items.select_related("account", "partner", "cost_center")
    return write_entry(
        company=entry.company,
        branch=entry.branch,
        journal=entry.journal,
        date=timezone.localdate(),
        reference=reference,
        notes=notes,
        lines=[
            Line(i.account, i.credit - i.debit, f"Reversal: {i.description}", i.partner, i.cost_center) for i in items
        ],
        **fields,
    )
