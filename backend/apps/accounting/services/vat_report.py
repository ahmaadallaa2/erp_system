"""The figures of the VAT return, from the posted documents of a period."""

from decimal import Decimal

from django.db.models import F, Q, Sum

from apps.accounting.models import Expense, JournalItem
from apps.accounting.services.reports import branch_entry_q
from apps.purchases.models import PurchaseInvoice
from apps.returns.models import InvoiceReturn
from apps.sales.models import SalesInvoice

ZERO = Decimal("0.00")
RATED = ("S", "Z", "E")


def vat_report(company, start, end, branch=None):
    """
    Sales and purchases of each VAT category, and the VAT to pay.

    A cancelled invoice counts on its own date, and is taken off on the day it was cancelled, as in the ledger: a
    return that was already sent does not change. The VAT accounts of the ledger are shown beside it, so a manual entry
    on them is not missed.
    """
    sales = _documents(SalesInvoice, "date", company, branch, start, end)
    purchases = _documents(PurchaseInvoice, "invoice_date", company, branch, start, end)
    expenses = _expenses(company, branch, start, end)
    sales_returns = _returns("sales", company, branch, start, end)
    purchase_returns = _returns("purchases", company, branch, start, end)
    output = _tax(sales) - _tax(sales_returns)
    inputs = _tax(purchases) - _tax(purchase_returns) + expenses["tax"]
    ledger = _ledger(company, branch, start, end)
    return {
        "sales": sales,
        "sales_returns": sales_returns,
        "purchases": purchases,
        "purchase_returns": purchase_returns,
        "expenses": expenses,
        "output_tax": output,
        "input_tax": inputs,
        "net_tax": output - inputs,
        "ledger_net_tax": ledger,
        "matches_ledger": ledger == output - inputs,
    }


def _documents(model, date_field, company, branch, start, end):
    here = Q(company=company, is_deleted=False)
    if branch:
        here &= Q(branch=branch)
    totals = {category: {"taxable": ZERO, "tax": ZERO} for category in RATED}
    issued = model.objects.filter(
        here, Q(**{f"{date_field}__range": (start, end)}), status__in=("posted", "cancelled")
    )
    cancelled = model.objects.filter(here, status="cancelled", cancelled_at__date__range=(start, end))
    for documents, sign in ((issued, 1), (cancelled, -1)):
        for document in documents.select_related("company").prefetch_related("items"):
            for row in document.tax_lines(list(document.items.all())):
                totals[row["category"]]["taxable"] += sign * row["taxable"]
                totals[row["category"]]["tax"] += sign * row["tax"]
    return [{"category": category, **totals[category]} for category in RATED]


def _returns(kind, company, branch, start, end):
    """A return counts on its own day, whatever the day of its invoice."""
    rows = InvoiceReturn.objects.filter(company=company, kind=kind, status="posted", date__range=(start, end))
    if branch:
        rows = rows.filter(branch=branch)
    totals = {category: {"taxable": ZERO, "tax": ZERO} for category in RATED}
    for document in rows.prefetch_related("lines"):
        for row in document.tax_lines(list(document.lines.all())):
            totals[row["category"]]["taxable"] += row["taxable"]
            totals[row["category"]]["tax"] += row["tax"]
    return [{"category": category, **totals[category]} for category in RATED]


def _tax(rows):
    return sum((row["tax"] for row in rows), ZERO)


def _expenses(company, branch, start, end):
    here = Q(company=company, is_deleted=False, tax_amount__gt=0)
    if branch:
        here &= Q(branch=branch)
    totals = {"taxable": ZERO, "tax": ZERO}
    for when, sign in (
        (Q(date__range=(start, end), status__in=("posted", "cancelled")), 1),
        (Q(cancelled_at__date__range=(start, end), status="cancelled"), -1),
    ):
        row = Expense.objects.filter(here, when).aggregate(tax=Sum("tax_amount"), net=Sum(F("amount") - F("tax_amount")))
        totals["taxable"] += sign * (row["net"] or ZERO)
        totals["tax"] += sign * (row["tax"] or ZERO)
    return totals


def _ledger(company, branch, start, end):
    items = JournalItem.objects.filter(
        account__company=company,
        account__system_role__in=("vat_output", "vat_input"),
        entry__status="posted",
        entry__is_deleted=False,
        entry__date__range=(start, end),
    )
    if branch:
        items = items.filter(branch_entry_q(branch, "entry__"))
    row = items.aggregate(debit=Sum("debit"), credit=Sum("credit"))
    return (row["credit"] or ZERO) - (row["debit"] or ZERO)
