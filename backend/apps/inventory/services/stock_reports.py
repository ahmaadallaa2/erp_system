"""Reports on the stock of a company or a branch (FEAT-006). Each gives one row for a product in a warehouse."""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Case, DecimalField, F, Max, Sum, When

from apps.inventory.models import Product, StockBalance, StockMovement, StockTransaction, Warehouse
from apps.purchases.models import PurchaseInvoiceItem
from apps.sales.models import SalesInvoiceItem

ZERO = Decimal("0.00")
# Days since the goods came in, up to and including.
AGES = ("d30", 30), ("d60", 60), ("d90", 90), ("d180", 180)
OLDER = "older"
REVERSAL = "REV-"


def _balances(company, branch, warehouse=None):
    rows = StockBalance.objects.filter(company=company, product__is_deleted=False)
    if branch is not None:
        rows = rows.filter(warehouse__branch=branch)
    return rows.filter(warehouse=warehouse) if warehouse else rows


def _row(product, warehouse, **more):
    return {
        "product": product.pk, "name": product.name, "sku": product.sku, "unit": product.unit.name,
        "warehouse": warehouse.pk, "warehouse_name": warehouse.name, **more,
    }  # fmt: skip


def over_maximum(company, branch, warehouse=None) -> list[dict]:
    rows = _balances(company, branch, warehouse).filter(quantity__gt=F("product__maximum_stock"))
    return [
        _row(
            row.product, row.warehouse, quantity=row.quantity, maximum=row.product.maximum_stock,
            excess=row.quantity - row.product.maximum_stock, value=(row.quantity - row.product.maximum_stock) * row.product.average_cost,
        )
        for row in rows.select_related("product__unit", "warehouse")
    ]  # fmt: skip


def _moved(company, until=None):
    """{(product, warehouse): quantity} from the posted movements, up to and including a day."""
    rows = StockMovement.objects.filter(transaction__company=company, transaction__status="posted").order_by()
    if until:
        rows = rows.filter(transaction__date__lte=until)
    signed = Case(
        When(transaction__transaction_type="IN", then=F("quantity")), default=-F("quantity"),
        output_field=DecimalField(max_digits=20, decimal_places=2),
    )  # fmt: skip
    totals = defaultdict(lambda: ZERO)
    for product, warehouse, quantity in rows.values_list("product_id", "transaction__source_warehouse_id").annotate(q=Sum(signed)):
        totals[product, warehouse] += quantity
    arrived = rows.filter(transaction__transaction_type="TRANSFER")
    for product, warehouse, quantity in arrived.values_list("product_id", "transaction__destination_warehouse_id").annotate(q=Sum("quantity")):
        totals[product, warehouse] += quantity
    return totals


def _named(company, branch, warehouse):
    warehouses = Warehouse.objects.filter(company=company)
    if branch is not None:
        warehouses = warehouses.filter(branch=branch)
    if warehouse:
        warehouses = warehouses.filter(pk=warehouse.pk)
    # Deleted ones too: what was there on a past day does not change.
    products = Product.all_objects.filter(company=company).select_related("unit")
    return {p.pk: p for p in products}, {w.pk: w for w in warehouses}


def stock_at(company, branch, day, warehouse=None) -> list[dict]:
    """What was there at the end of a day, from the movements. The value of that day is not kept, so there is none."""
    products, warehouses = _named(company, branch, warehouse)
    return [
        _row(products[product], warehouses[place], quantity=quantity)
        for (product, place), quantity in _moved(company, day).items()
        if quantity and place in warehouses and product in products
    ]


def differences(company, branch, warehouse=None) -> list[dict]:
    """Where the balance is not the sum of its movements. There should be none."""
    products, warehouses = _named(company, branch, warehouse)
    moved = _moved(company)
    held = {(b.product_id, b.warehouse_id): b.quantity for b in StockBalance.objects.filter(company=company)}
    return [
        _row(products[key[0]], warehouses[key[1]], quantity=held.get(key, ZERO), moved=moved.get(key, ZERO), difference=held.get(key, ZERO) - moved.get(key, ZERO))
        for key in {*moved, *held}
        if key[1] in warehouses and key[0] in products and held.get(key, ZERO) != moved.get(key, ZERO)
    ]


def _cancelled(company):
    """
    What cancels an invoice carries its number after "REV-", and has no other link to it. Returns what tells whether a
    receipt was cancelled, or is itself the cancellation of a sale. A person may write "REV-" too: that says nothing.
    """
    posted = StockTransaction.objects.filter(company=company, status="posted").order_by()
    columns = "transaction_type", "source_warehouse_id", "reference"
    reversals = set(posted.filter(reference__startswith=REVERSAL).values_list(*columns))
    sold = {reference.removeprefix(REVERSAL) for kind, _, reference in reversals if kind == "IN"}
    sold = set(posted.filter(transaction_type="OUT", reference__in=sold).values_list("source_warehouse_id", "reference"))

    def answer(warehouse, reference):
        reference = reference or ""
        taken_back = ("OUT", warehouse, REVERSAL + reference) in reversals
        return taken_back or (reference.startswith(REVERSAL) and (warehouse, reference.removeprefix(REVERSAL)) in sold)

    return answer


def _sent_back(company):
    """{(warehouse, number of the purchase, product): how much of it the supplier took back}."""
    rows = PurchaseInvoiceItem.objects.filter(invoice__company=company, invoice__status="posted", returned_quantity__gt=0).order_by()
    rows = rows.values_list("invoice__warehouse", "invoice__invoice_number", "product").annotate(back=Sum("returned_quantity"))
    return {tuple(where): back for *where, back in rows}


def _receipts(company, products):
    """
    When goods came to a warehouse, the newest first: (product, warehouse, warehouse they left or None, day, quantity).
    A document that was cancelled and the one that cancels it are left out, and so are goods that went back to the
    supplier, and goods that a customer brought back: they are as old as the stock they came from.
    """
    rows = StockMovement.objects.filter(
        transaction__transaction_type__in=("IN", "TRANSFER"), transaction__company=company, transaction__status="posted",
        transaction__reversal_of=None, transaction__reversed_by=None, transaction__invoice_return=None, product__in=products,
    )  # fmt: skip
    rows = rows.order_by("-transaction__date").values_list(
        "product_id", "transaction__transaction_type", "transaction__source_warehouse_id", "transaction__destination_warehouse_id",
        "transaction__reference", "transaction__date", "quantity",
    )  # fmt: skip
    cancelled, sent_back = _cancelled(company), _sent_back(company)
    for product, kind, source, destination, reference, day, quantity in rows.iterator():
        if kind == "TRANSFER":
            yield product, destination, source, day, quantity
        elif not cancelled(source, reference):
            back = min(quantity, sent_back.get((source, reference, product), ZERO))
            if back:
                sent_back[source, reference, product] -= back
            if quantity > back:
                yield product, source, None, day, quantity - back


def stock_age(company, branch, today, warehouse=None) -> list[dict]:
    """
    How long the goods have been there. What came in last is taken to be there still, as with goods that leave in the
    order they came. A transfer is a receipt of the warehouse it goes to.
    """
    balances = list(_balances(company, branch, warehouse).filter(quantity__gt=0).select_related("product__unit", "warehouse"))
    receipts = defaultdict(list)
    for product, place, _, day, quantity in _receipts(company, {b.product_id for b in balances}):
        receipts[product, place].append((day, quantity))

    found = []
    for balance in balances:
        ages, left, oldest = dict.fromkeys([name for name, _ in AGES] + [OLDER], ZERO), balance.quantity, None
        for day, quantity in receipts[balance.product_id, balance.warehouse_id]:
            part = min(left, quantity)
            days = (today - day).days
            ages[next((name for name, limit in AGES if days <= limit), OLDER)] += part
            left, oldest = left - part, day
            if not left:
                break
        ages[OLDER] += left  # stock from before the first receipt
        cost = balance.product.average_cost
        found.append(
            _row(balance.product, balance.warehouse, quantity=balance.quantity, oldest=oldest, value=balance.quantity * cost, old_value=ages[OLDER] * cost, **ages)
        )
    return found


def not_sold(company, branch, today, days, warehouse=None) -> list[dict]:
    """
    Goods in stock that nobody bought in the last days, in the branch of their warehouse. Goods that came to the branch
    for the first time within these days are new, not idle. Moving them between its warehouses does not make them new.
    """
    sales = SalesInvoiceItem.objects.filter(invoice__company=company, invoice__status="posted", invoice__is_deleted=False)
    if branch is not None:
        sales = sales.filter(invoice__branch=branch)
    last = {
        (product, place): day
        for product, place, day in sales.order_by().values_list("product_id", "invoice__branch_id").annotate(day=Max("invoice__date"))
    }
    since = today - timedelta(days=days)
    rows = _balances(company, branch, warehouse).filter(quantity__gt=0).select_related("product__unit", "warehouse")
    rows = list(rows)
    branch_of = dict(Warehouse.all_objects.filter(company=company).values_list("pk", "branch_id"))
    first, latest = {}, {}
    for product, place, left, day, _ in _receipts(company, {row.product_id for row in rows}):
        latest.setdefault((product, place), day)
        if left is None or branch_of[left] != branch_of[place]:
            first[product, branch_of[place]] = day  # the newest comes first, so the oldest stays
    found = []
    for row in rows:
        here = row.product_id, row.warehouse.branch_id
        day, came = last.get(here), first.get(here)
        if day is None and came and came > since:
            continue
        if day is None or day < since:
            idle = (today - day).days if day else None
            found.append(_row(row.product, row.warehouse, quantity=row.quantity, last_sale=day, last_receipt=latest.get((row.product_id, row.warehouse_id)), idle_days=idle, value=row.quantity * row.product.average_cost))
    return found
