"""
Profit by line of a posted sale (ADR-0024).

- **Sales** are without VAT, after discounts and returns, on the day of the invoice. A cancelled invoice is not there.
- **The cost** is that of the stock document made when the invoice was posted, never the average cost of today. Goods
  that came back into stock take their cost off again.
- **A line without a known cost** (a service, or goods that left at a cost of zero) counts as a sale and stays out of
  the cost, the profit and the margin.
- Costs are rounded per document, as the entries are, so the sum of the lines is the cost in the ledger.
"""

from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import F, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Concat

from apps.accounting.models import JournalItem
from apps.accounting.services.reports import branch_entry_q
from apps.core.models.pricing import ZERO, cents
from apps.inventory.models import StockMovement
from apps.returns.models import InvoiceReturn, InvoiceReturnLine
from apps.sales.models import SalesInvoice, SalesInvoiceItem

COST_ACCOUNT, REVENUE_ACCOUNT = "5001", "4001"
SERVICE, NO_COST = "service", "no_cost"


@dataclass
class SaleLine:
    invoice: object
    number: str
    date: object
    branch: object
    branch_name: str
    customer: object
    customer_name: str
    rep: object
    rep_name: str
    warehouse: object
    item: object
    product: object
    product_name: str
    sku: str
    kind: str
    category: object
    category_name: str
    sold: Decimal
    returned: Decimal
    line_total: Decimal
    returned_net: Decimal
    posted_at: object
    unit_cost: Decimal | None = None
    """None: the posting moved no stock for this line. The product may have become something else since."""
    cost: Decimal = ZERO

    @property
    def quantity(self):
        return self.sold - self.returned

    @property
    def sales(self):
        return self.line_total - self.returned_net

    @property
    def without_cost(self):
        """Why the cost is not known, or None."""
        if self.unit_cost:
            return None
        return SERVICE if self.unit_cost is None and self.kind == "service" else NO_COST

    @property
    def at_or_below_cost(self):
        return self.without_cost is None and self.line_total <= self.sold * self.unit_cost


_COLUMNS = {
    "invoice": "invoice_id", "number": "invoice__invoice_number", "date": "invoice__date",
    "branch": "invoice__branch_id", "branch_name": "invoice__branch__name",
    "customer": "invoice__customer_id", "customer_name": "invoice__customer__name",
    "rep": "invoice__sales_rep_id", "rep_name": "invoice__sales_rep__name",
    "warehouse": "invoice__warehouse_id", "item": "id",
    "product": "product_id", "product_name": "product__name", "sku": "product__sku", "kind": "product__product_type",
    "category": "product__category_id", "category_name": "product__category__name",
    "sold": "quantity", "returned": "returned_quantity", "line_total": "line_total", "returned_net": "returned_net",
    "posted_at": "invoice__posted_at",
}  # fmt: skip


def spread(values):
    """Each value in cents, so that they add up to the sum in cents. The largest one takes what rounding leaves."""
    parts = [cents(value) for value in values]
    if parts:
        largest = max(range(len(parts)), key=lambda n: values[n])
        parts[largest] += cents(sum(values, ZERO)) - sum(parts, ZERO)
    return parts


def _of_invoices(company, start, end, branch, customer=None, rep=None):
    """The invoices of a period as a filter, with the path to the invoice in front of each name."""
    wanted = {"company": company, "status": "posted", "is_deleted": False, "date__gte": start, "date__lte": end}
    for name, value in (("branch", branch), ("customer", customer), ("sales_rep", rep)):
        if value is not None:
            wanted[name] = value
    return lambda path="": {f"{path}{name}": value for name, value in wanted.items()}


def _issues(company, start, end) -> dict:
    """
    The stock documents that postings made: {(invoice number, warehouse, day): [(posted at, {product: unit cost})]}.

    Nearly always there is one. A number repeats in another branch, and a warehouse can move to that branch, so there
    may be more; and a person can write the same note on an issue of their own. The one of an invoice was posted with it.
    """
    rows = StockMovement.objects.filter(
        transaction__company=company,
        transaction__transaction_type="OUT",
        transaction__status="posted",
        transaction__date__gte=start,
        transaction__date__lte=end,
        # A person may write the number of an invoice on an issue of their own. This text is written by the posting.
        transaction__notes=Concat(Value("Sales Invoice: "), F("transaction__reference")),
    )
    rows = rows.values_list(
        "transaction__reference", "transaction__source_warehouse_id", "transaction__date", "transaction_id",
        "transaction__posted_at", "product_id", "unit_cost",
    )  # fmt: skip
    documents = {}
    for number, warehouse, day, document, posted_at, product, cost in rows.iterator():
        same = documents.setdefault((number, warehouse, day), {})
        same.setdefault(document, (posted_at, {}))[1][product] = cost
    return {key: list(same.values()) for key, same in documents.items()}


def _costs_of(line, issues) -> dict:
    found = issues.get((line.number, line.warehouse, line.date), [])
    if len(found) < 2 or line.posted_at is None:
        return found[0][1] if found else {}
    # The posting writes the stock document just before the invoice, so it is the last one that is not after it.
    before = [issue for issue in found if issue[0] and issue[0] <= line.posted_at]
    return max(before or found, key=lambda issue: issue[0] or datetime.min.replace(tzinfo=UTC))[1]


def _by(rows, key):
    groups = {}
    for row in rows:
        groups.setdefault(key(row), []).append(row)
    return groups.values()


def sale_lines(company, start, end, *, branch=None, customer=None, rep=None) -> list[SaleLine]:
    """Every line of the posted invoices of the period, with its cost."""
    of_invoices = _of_invoices(company, start, end, branch, customer, rep)
    rows = SalesInvoiceItem.objects.filter(**of_invoices("invoice__")).order_by("invoice__date", "invoice_id", "id")
    lines = [SaleLine(*row) for row in rows.values_list(*_COLUMNS.values()).iterator()]
    issues = _issues(company, start, end)
    for line in lines:
        line.unit_cost = _costs_of(line, issues).get(line.product)

    for group in _by((line for line in lines if line.without_cost is None), lambda line: line.invoice):
        for line, cost in zip(group, spread([line.sold * line.unit_cost for line in group])):
            line.cost = cost

    by_item = {line.item: line for line in lines}
    came_back = (
        InvoiceReturnLine.objects.filter(
            invoice_return__status=InvoiceReturn.Status.POSTED,
            # Goods that did not come back into stock keep their cost.
            invoice_return__stock_transaction__isnull=False,
            **of_invoices("invoice_return__sales_invoice__"),
        )
        .annotate(
            unit_cost=Subquery(
                StockMovement.objects.filter(
                    transaction=OuterRef("invoice_return__stock_transaction"), product=OuterRef("product")
                ).values("unit_cost")[:1]
            )
        )
        .order_by("invoice_return_id", "id")
        .values_list("invoice_return_id", "sales_item_id", "quantity", "unit_cost")
    )
    for group in _by(came_back, lambda row: row[0]):
        for (_, item, _, _), cost in zip(group, spread([quantity * (cost or ZERO) for _, _, quantity, cost in group])):
            if by_item[item].without_cost is None:
                by_item[item].cost -= cost
    return lines


# --- Grouping ----------------------------------------------------------------

# by: (key, name, code) of a line.
GROUPS = {
    "invoice": lambda line: (line.invoice, line.number, line.customer_name),
    "product": lambda line: (line.product, line.product_name, line.sku),
    "category": lambda line: (line.category, line.category_name, ""),
    "customer": lambda line: (line.customer, line.customer_name, ""),
    "rep": lambda line: (line.rep, line.rep_name, ""),
    "branch": lambda line: (line.branch, line.branch_name, ""),
    "month": lambda line: (line.date.replace(day=1), None, ""),
}


def _margin(profit, sales):
    """Percent of the sales with a known cost. Without such sales there is no margin."""
    return (profit * 100 / sales).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) if sales > 0 else None


def add_up(lines) -> dict:
    sales = known = cost = quantity = ZERO
    invoices = set()
    for line in lines:
        sales += line.sales
        quantity += line.quantity
        invoices.add(line.invoice)
        if line.without_cost is None:
            known += line.sales
            cost += line.cost
    return {
        "sales": sales,
        "sales_with_cost": known,
        "cost": cost,
        "profit": known - cost,
        "margin": _margin(known - cost, known),
        "sales_without_cost": sales - known,
        "quantity": quantity,
        "invoice_count": len(invoices),
    }


def profit_by(lines, by) -> list[dict]:
    """One row for each invoice, product, ... with its figures. `id` is None for what has none, as no rep."""
    group_of, groups = GROUPS[by], {}
    for line in lines:
        groups.setdefault(group_of(line), []).append(line)
    return [
        {"id": str(key) if key else None, "name": name or "", "code": code or "", "date": group[0].date, **add_up(group)}
        for (key, name, code), group in groups.items()
    ]


# --- The ledger --------------------------------------------------------------


def _booked(entries) -> dict:
    """Sales and cost of goods in these entries, both as positive figures."""
    items = JournalItem.objects.filter(entry__status="posted", entry__is_deleted=False).filter(entries)
    totals = items.aggregate(
        revenue=Sum(
            F("credit") - F("debit"), filter=Q(account__code=REVENUE_ACCOUNT) | Q(account__system_role="sales_returns")
        ),
        cost=Sum(F("debit") - F("credit"), filter=Q(account__code=COST_ACCOUNT)),
    )
    return {"sales": totals["revenue"] or ZERO, "cost": totals["cost"] or ZERO}


def compare_with_ledger(company, start, end, branch, totals) -> dict:
    """
    The report counts a return and a cancellation on the day of the invoice, the ledger on the day they were made
    (ADR-0009). `other_days` is that difference, worked out from the documents. `other_entries` is what people wrote on
    these accounts by hand. What is left after both, `difference`, has to be zero.
    """
    in_period = Q(entry__company=company, entry__date__gte=start, entry__date__lte=end)
    if branch is not None:
        in_period &= Q(pk__in=JournalItem.objects.filter(branch_entry_q(branch, prefix="entry__")).values("pk"))
    ledger = _booked(in_period)
    others = _booked(in_period & ~Q(entry__journal__code="SAL"))

    def booked_by(documents, path):
        return _booked(Q(**{f"entry__{path}__in": documents.values("pk")}))

    scope = {"company": company, **({"branch": branch} if branch is not None else {})}
    this = {"date__gte": start, "date__lte": end}
    cancelled = SalesInvoice.objects.filter(**scope, status="cancelled")
    returns = InvoiceReturn.objects.filter(**scope, kind="sales", status="posted")
    of_this = {f"sales_invoice__{name}": value for name, value in this.items()}
    # In the ledger of the period and not in the report, and the other way round.
    steps = [
        (1, booked_by(cancelled.filter(**this), "sales_invoice")),
        (-1, booked_by(cancelled.filter(cancelled_at__date__gte=start, cancelled_at__date__lte=end), "sales_invoice")),
        (1, booked_by(returns.filter(**this).exclude(**of_this), "invoice_return")),
        (-1, booked_by(returns.filter(**of_this).exclude(**this), "invoice_return")),
    ]
    other_days = {key: sum((sign * booked[key] for sign, booked in steps), ZERO) for key in ("sales", "cost")}
    return {
        key: {
            "report": totals[key],
            "ledger": ledger[key],
            "other_days": other_days[key],
            "other_entries": others[key],
            "difference": ledger[key] - totals[key] - other_days[key] - others[key],
        }
        for key in ("sales", "cost")
    }
