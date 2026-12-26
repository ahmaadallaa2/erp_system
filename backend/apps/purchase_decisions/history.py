"""What the ERP knows about products in one warehouse: sales by day and stock at the end of each day. Reads only."""

from collections import defaultdict
from collections.abc import Collection
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Case, F, Min, Q, Sum, When

from apps.core.models.pricing import LINE_QUANTITY
from apps.inventory.models import StockBalance, StockMovement
from apps.sales.models.sales_invoice_item import SalesInvoiceItem

from .engine.demand import HISTORY_DAYS
from .engine.types import Day

ZERO = Decimal("0.00")


@dataclass(frozen=True)
class Reading:
    days: tuple[Day, ...]  # from the first movement, at most 26 weeks back, to the day before `today`
    stock_now: Decimal


def read_history(warehouse, products: Collection, today: date) -> dict:
    window = today - timedelta(days=HISTORY_DAYS)
    stock = stock_at_end_of_days(warehouse, products, window, today)
    sold = _sales(warehouse, products, window, today)
    first = dict(_movements(warehouse, products).values_list("product_id").annotate(Min("transaction__date")))
    readings = {}
    for product in products:
        # Without a movement, and for one that comes later, there is no day to read.
        skipped = min(HISTORY_DAYS, max(0, (first.get(product, today) - window).days))
        readings[product] = Reading(
            days=tuple(
                Day(sold=sold[product, window + timedelta(days=n)], stock_at_end=stock[product][n])
                for n in range(skipped, HISTORY_DAYS)
            ),
            stock_now=stock[product][-1],
        )
    return readings


def stock_at_end_of_days(warehouse, products: Collection, first: date, last: date) -> dict:
    """From the balance of now back through the movements dated later. A day below zero reads as nothing in stock."""
    balance = dict(
        StockBalance.objects.filter(warehouse=warehouse, product__in=products).values_list("product_id", "quantity")
    )
    changes = defaultdict(lambda: ZERO)
    rows = (
        _movements(warehouse, products)
        .filter(transaction__date__gt=first)
        .values_list("product_id", "transaction__date")
        .annotate(
            change=Sum(
                Case(
                    When(transaction__transaction_type="IN", then=F("quantity")),
                    When(transaction__destination_warehouse=warehouse, then=F("quantity")),
                    default=-F("quantity"),
                )
            )
        )
    )
    for product, day, change in rows:
        changes[product, min(day, last + timedelta(days=1))] += change
    result = {}
    for product in products:
        level, levels = balance.get(product, ZERO), []
        for n in range((last - first).days, -1, -1):
            level -= changes[product, first + timedelta(days=n + 1)]
            levels.append(max(ZERO, level))
        result[product] = levels[::-1]
    return result


def _movements(warehouse, products):
    here = Q(transaction__source_warehouse=warehouse) | Q(transaction__destination_warehouse=warehouse)
    return StockMovement.objects.filter(here, transaction__status="posted", product__in=products).order_by()


def _sales(warehouse, products, first: date, today: date) -> dict:
    """Demand is what posted invoices sold from here. A cancelled invoice and a transfer are not demand."""
    rows = (
        SalesInvoiceItem.objects.filter(
            invoice__warehouse=warehouse,
            invoice__status="posted",
            invoice__is_deleted=False,
            invoice__date__gte=first,
            invoice__date__lt=today,
            product__in=products,
        )
        .order_by()
        .values_list("product_id", "invoice__date")
        .annotate(sold=Sum(LINE_QUANTITY))
    )
    return defaultdict(lambda: ZERO, {(product, day): sold for product, day, sold in rows})
