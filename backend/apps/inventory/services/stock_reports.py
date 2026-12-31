"""Reports on the stock of a company or a branch (FEAT-006). Each gives one row for a product in a warehouse."""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.db.models import Case, DecimalField, Exists, F, Max, OuterRef, Q, Sum, Value, When
from django.db.models.functions import Concat

from apps.inventory.models import Product, StockBalance, StockMovement, StockTransaction, Warehouse
from apps.sales.models import SalesInvoiceItem

ZERO = Decimal("0.00")
# Days since the goods came in, up to and including.
AGES = ("d30", 30), ("d60", 60), ("d90", 90), ("d180", 180)
OLDER = "older"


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


def _receipts(company, products, warehouse=None):
    """
    When goods came to a warehouse, the newest first: (product, warehouse, day, quantity). A document that was
    cancelled and the one that cancels it are left out, and so are goods that a customer brought back: they are as old
    as the stock they came from.
    """
    invoices = StockTransaction.objects.filter(
        company=company, transaction_type="OUT", status="posted", source_warehouse=OuterRef("transaction__source_warehouse"),
        reference=Concat(Value("REV-"), OuterRef("transaction__reference")),
    )  # fmt: skip
    rows = StockMovement.objects.filter(
        transaction__transaction_type__in=("IN", "TRANSFER"), transaction__company=company, transaction__status="posted",
        transaction__reversal_of=None, transaction__reversed_by=None, transaction__invoice_return=None, product__in=products,
    ).exclude(transaction__reference__startswith="REV-")  # fmt: skip
    rows = rows.exclude(Exists(invoices))
    if warehouse:
        rows = rows.filter(Q(transaction__source_warehouse=warehouse) | Q(transaction__destination_warehouse=warehouse))
    rows = rows.order_by("-transaction__date").values_list(
        "product_id", "transaction__transaction_type", "transaction__source_warehouse_id", "transaction__destination_warehouse_id",
        "transaction__date", "quantity",
    )  # fmt: skip
    for product, kind, source, destination, day, quantity in rows.iterator():
        yield product, destination if kind == "TRANSFER" else source, day, quantity


def stock_age(company, branch, today, warehouse=None) -> list[dict]:
    """
    How long the goods have been there. What came in last is taken to be there still, as with goods that leave in the
    order they came. A transfer is a receipt of the warehouse it goes to.
    """
    balances = list(_balances(company, branch, warehouse).filter(quantity__gt=0).select_related("product__unit", "warehouse"))
    receipts = defaultdict(list)
    for product, place, day, quantity in _receipts(company, {b.product_id for b in balances}, warehouse):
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
    Goods in stock that nobody bought in the last days, in the branch of their warehouse. Goods that came for the first
    time within these days are new, not idle.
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
    came = defaultdict(list)
    for product, place, day, _ in _receipts(company, {row.product_id for row in rows}, warehouse):
        came[product, place].append(day)
    found = []
    for row in rows:
        day, days_in = last.get((row.product_id, row.warehouse.branch_id)), came[row.product_id, row.warehouse_id]
        if day is None and days_in and min(days_in) > since:
            continue
        if day is None or day < since:
            idle = (today - day).days if day else None
            found.append(_row(row.product, row.warehouse, quantity=row.quantity, last_sale=day, last_receipt=max(days_in, default=None), idle_days=idle, value=row.quantity * row.product.average_cost))
    return found
