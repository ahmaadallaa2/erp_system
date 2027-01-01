from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.core.api.exceptions import Conflict
from apps.core.services.locks import lock_by_id
from apps.inventory.models import (
    Category,
    Product,
    StockBalance,
    StockCount,
    StockCountLine,
    StockMovement,
    StockTransaction,
)
from apps.inventory.services import documents

ZERO = Decimal("0.00")


def _with_subcategories(category):
    """The ids of a category and of everything below it."""
    ids, level = set(), [category.pk]
    while level:
        ids.update(level)
        level = [pk for pk in Category.objects.filter(parent__in=level).values_list("pk", flat=True) if pk not in ids]
    return ids


@transaction.atomic
def start(user, *, warehouse, date, category=None, notes=""):
    """A count of what the warehouse holds now. The balances are kept, so sales may go on during the count."""
    count = StockCount.objects.create(
        company=user.company, warehouse=warehouse, date=date, category=category, notes=notes, created_by=user
    )
    held = StockBalance.objects.filter(warehouse=warehouse, product__is_deleted=False).exclude(quantity=0)
    if category:
        held = held.filter(product__category__in=_with_subcategories(category))
    StockCountLine.objects.bulk_create(
        StockCountLine(count=count, product_id=product, expected=quantity)
        for product, quantity in held.values_list("product", "quantity")
    )
    return count


@transaction.atomic
def record(pk, quantities, named=None):
    """Saves what was counted: {product: quantity or None}, and {product: numbers that were found or are missing}. A product that was not on the list is added to it."""
    count = _draft(pk)
    named = named or {}
    lines = {line.product_id: line for line in count.lines.all()}
    changed = []
    for product, counted in quantities.items():
        line = lines.get(product.pk)
        if line is None:
            held = StockBalance.objects.filter(warehouse=count.warehouse, product=product).first()
            line = StockCountLine(count=count, product=product, expected=held.quantity if held else ZERO)
            line.counted, line.lots = counted, named.get(product, [])
            line.save()
        else:
            line.counted, line.lots = counted, named.get(product, line.lots)
            changed.append(line)
    StockCountLine.objects.bulk_update(changed, ["counted", "lots"])
    count.save(update_fields=["updated_at"])


@transaction.atomic
def post(pk, user):
    """Corrects the balances by the differences. What was sold or bought since the count began stays counted in."""
    count = _draft(pk)
    lines = [line for line in count.lines.select_related("product").order_by("product__sku") if line.counted is not None]
    if not lines:
        raise ValueError("Enter the counted quantities first.")
    over = [(line.product, line.counted - line.expected, line.lots) for line in lines if line.counted > line.expected]
    under = [(line.product, line.expected - line.counted, line.lots) for line in lines if line.counted < line.expected]
    count.receipt = _document(count, "IN", StockTransaction.Reason.SURPLUS, over)
    count.issue = _document(count, "OUT", StockTransaction.Reason.SHORTAGE, under)
    # Both have their numbers, and now the balances, in the order in which every stock document takes them. Posting one
    # after the other would hold some of them while it waits for the rest.
    products = [product.pk for product, *_ in over + under]
    balances = StockBalance.objects.filter(warehouse=count.warehouse, product__in=products).order_by("product_id")
    list(balances.select_for_update().values_list("pk"))
    for document in (count.receipt, count.issue):
        if document:
            documents.post(document.pk, user)
            document.refresh_from_db()
    count.status = StockCount.Status.POSTED
    count.posted_by = user
    count.posted_at = timezone.now()
    count.save()
    return count


def _document(count, kind, reason, differences):
    if not differences:
        return None
    document = StockTransaction.objects.create(
        company=count.company,
        transaction_type=kind,
        source_warehouse=count.warehouse,
        date=count.date,
        reference=count.number,
        reason=reason,
        notes=f"Stock count {count.number}",
    )
    for product, quantity, named in differences:
        # What is found comes in at the average cost, so the average does not change.
        cost = product.average_cost if kind == "IN" else ZERO
        StockMovement.objects.create(transaction=document, product=product, quantity=quantity, unit_cost=cost, lots=named)
    return document


@transaction.atomic
def delete(pk):
    _draft(pk).delete()


def summary(count):
    """How much was found and how much is missing, at the average cost."""
    totals = {"over_value": ZERO, "under_value": ZERO, "over": 0, "under": 0, "uncounted": 0}
    for line in count.lines.all():
        if line.counted is None:
            totals["uncounted"] += 1
            continue
        difference = line.counted - line.expected
        if difference:
            side = "over" if difference > 0 else "under"
            totals[side] += 1
            totals[f"{side}_value"] += (abs(difference) * line.product.average_cost).quantize(Decimal("0.01"))
    return totals


def products_of(company):
    return Product.objects.filter(company=company, is_deleted=False).exclude(product_type="service")


def _draft(pk):
    count = lock_by_id(StockCount, pk)
    if count.status != StockCount.Status.DRAFT:
        raise Conflict()
    return count
