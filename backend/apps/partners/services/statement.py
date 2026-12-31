"""What a partner owes, or is owed: the movements of a period, and the unpaid invoices by age."""

from datetime import timedelta
from decimal import Decimal

from django.db.models import DecimalField, F, Q, Sum, Value
from django.db.models.functions import Coalesce

from apps.accounting.models import JournalItem, Payment
from apps.accounting.services.reports import branch_entry_q
from apps.core.models.pricing import DUE, UNPAID
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice

ZERO = Decimal("0.00")
MONEY = DecimalField(max_digits=20, decimal_places=2)
SOURCES = ("sales_invoice", "purchase_invoice", "linked_payment", "invoice_return")

SIDES = {
    "customer": (SalesInvoice, "date", "inbound"),
    "supplier": (PurchaseInvoice, "invoice_date", "outbound"),
}

# What customers owe.
RECEIVABLE = "1003"


def statement(partner, start=None, end=None, branch=None, *, sales_only=False):
    """
    The posted entries of the partner, oldest first, with a running balance.

    The balance has the sign of `Partner.current_balance`: what a customer owes the company, and what the company owes
    a supplier. For a user of one branch it holds the entries of the branch, without the opening balance of the
    company. With `sales_only` it holds what they owe as a customer, and nothing about what was bought from them.
    """
    items = JournalItem.objects.filter(partner=partner, entry__status="posted", entry__is_deleted=False)
    if branch:
        items = items.filter(branch_entry_q(branch, "entry__"))
    if sales_only:
        items = items.filter(account__code=RECEIVABLE)
    customer = partner.partner_type == Partner.PartnerType.CUSTOMER
    sign = 1 if customer or sales_only else -1

    # The opening balance of one who is both is of the two sides together.
    balance = ZERO if branch or (sales_only and not customer) else partner.initial_balance or ZERO
    if start:
        before = items.filter(entry__date__lt=start).aggregate(debit=_sum("debit"), credit=_sum("credit"))
        balance += sign * (before["debit"] - before["credit"])
        items = items.filter(entry__date__gte=start)
    if end:
        items = items.filter(entry__date__lte=end)

    opening, debit, credit, rows = balance, ZERO, ZERO, []
    related = [f"entry__{source}" for source in SOURCES]
    for item in items.select_related("entry", *related).order_by("entry__date", "entry__created_at", "id"):
        balance += sign * (item.debit - item.credit)
        debit += item.debit
        credit += item.credit
        rows.append(
            {
                "date": item.entry.date,
                "entry": item.entry_id,
                "reference": item.entry.reference or item.entry.entry_number,
                "source": _source(item.entry),
                "description": item.entry.notes or item.description,
                "debit": item.debit,
                "credit": item.credit,
                "balance": balance,
            }
        )
    return {"opening": opening, "debit": debit, "credit": credit, "closing": balance, "rows": rows}


def _source(entry):
    for name in SOURCES:
        document = getattr(entry, name, None)
        if document is not None:
            return {"type": name.removeprefix("linked_"), "id": document.pk}
    return None


def ageing(company, side, today, branch=None):
    """
    What is still to be paid on posted invoices, by partner: not due yet, or by the days since the due date. An invoice
    without a due date counts from its own date. Payments that no invoice has used yet are shown beside it.
    """
    model, date_field, payment_type = SIDES[side]
    invoices = model.objects.filter(company=company, status="posted").filter(UNPAID)
    payments = Payment.objects.filter(company=company, status="posted", is_deleted=False).filter(
        Q(payment_type=payment_type, is_refund=False) | Q(is_refund=True) & ~Q(payment_type=payment_type)
    )
    if branch:
        invoices, payments = invoices.filter(branch=branch), payments.filter(branch=branch)

    day = Coalesce("due_date", date_field)
    limits = {name: today - timedelta(days=days) for name, days in (("d30", 30), ("d60", 60), ("d90", 90))}
    buckets = {
        "not_due": Q(since__gte=today),
        "d30": Q(since__lt=today, since__gte=limits["d30"]),
        "d60": Q(since__lt=limits["d30"], since__gte=limits["d60"]),
        "d90": Q(since__lt=limits["d60"], since__gte=limits["d90"]),
        "older": Q(since__lt=limits["d90"]),
    }
    rows = {
        row["partner"]: {**row, "unallocated": ZERO}
        for row in invoices.annotate(since=day)
        .order_by()
        .values(partner=F(side))
        .annotate(total=_sum(DUE), **{name: _sum(DUE, when) for name, when in buckets.items()})
    }
    nothing = {"total": ZERO, **{name: ZERO for name in buckets}}
    free = payments.annotate(
        used=Coalesce(
            Sum("allocations__amount", filter=Q(allocations__is_deleted=False)), Value(ZERO), output_field=MONEY
        )
    )
    for partner, amount, used, refund in free.values_list("partner", "amount", "used", "is_refund"):
        if amount > used:
            rows.setdefault(partner, {"partner": partner, **nothing, "unallocated": ZERO})
            rows[partner]["unallocated"] += -amount if refund else amount - used
    rows = {pk: row for pk, row in rows.items() if row["total"] or row["unallocated"]}

    names = Partner.objects.in_bulk(rows)
    result = [
        {**row, "id": pk, "name": names[pk].name, "code": names[pk].code, "phone": names[pk].phone or ""}
        for pk, row in rows.items()
    ]
    result.sort(key=lambda row: (-(row["total"] - row["not_due"]), -row["total"], row["name"]))
    columns = ("total", *buckets, "unallocated")
    return {"rows": result, "totals": {name: sum((row[name] for row in result), ZERO) for name in columns}}


def _sum(value, when=None):
    return Coalesce(Sum(value, filter=when), Value(ZERO), output_field=MONEY)
