"""
Serial numbers and batches (FEAT-007, ADR-0026).

The lines of a draft name them (`lots`), and posting the stock document moves them: that is the only place where a lot
changes its warehouse. The caller has locked the stock balance of the product, so one lot moves once at a time.
"""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

from django.db import transaction
from django.db.models import Case, F, Q, Sum, When

from apps.inventory.models import LotBalance, MovementLot, Product, StockBalance, StockLot
from apps.notifications.models import Notification
from apps.notifications.services import people_who_may, tell

ZERO, ONE = Decimal("0.00"), Decimal("1.00")
Tracking, On = Product.Tracking, Product.TrackedOn
NAMES_NEEDED = {"IN": (On.BOTH, On.IN), "OUT": (On.BOTH, On.OUT), "TRANSFER": (On.BOTH, On.IN)}


def is_tracked(product) -> bool:
    return product.tracking != Tracking.NONE


def must_name(product, kind) -> bool:
    """Whether the numbers of this product are written on a document of this kind."""
    return is_tracked(product) and product.tracked_on in NAMES_NEEDED[kind]


def _entries(lots):
    for entry in lots:
        made, expires = (entry.get(name) and date.fromisoformat(entry[name]) for name in ("made_on", "expires_on"))
        yield entry["number"], Decimal(entry.get("quantity") or ONE), made, expires


def entry(lot, quantity) -> dict:
    """How the line of a draft names a lot."""
    return {
        "number": lot.number,
        "quantity": str(quantity),
        "made_on": lot.made_on and lot.made_on.isoformat(),
        "expires_on": lot.expires_on and lot.expires_on.isoformat(),
    }


def moved(movement) -> list[dict]:
    """The lots a posted line moved, to move them back."""
    return [entry(row.lot, row.quantity) for row in movement.moved_lots.select_related("lot").order_by("lot__number")]


def move(document, items, *, as_it_was=False, fresh_on=None):
    """
    Moves the lots that the lines name. `as_it_was`: a cancelled document takes back what it moved, also when it named
    nothing. `fresh_on`: a sale on this day gives no batch that has expired.
    """
    seen = defaultdict(set)
    rows = []
    for item in items:
        if not is_tracked(item.product):
            continue
        for lot, quantity in _move_line(document, item, seen[item.product_id], as_it_was, fresh_on):
            rows.append(MovementLot(movement=item, lot=lot, quantity=quantity))
    MovementLot.objects.bulk_create(rows)


def _move_line(document, item, seen, as_it_was, fresh_on):
    product, kind, name = item.product, document.transaction_type, item.product.name
    named = list(_entries(item.lots))
    if not named and not as_it_was and kind != "IN" and not must_name(product, kind) and product.tracking == Tracking.BATCH:
        # Nobody has to say which batch: the one that expires first goes.
        named = [
            (lot.number, quantity, None, None)
            for lot, quantity in first_to_expire(product, document.source_warehouse, item.quantity, fresh_on)
        ]
    total = sum((quantity for _, quantity, _, _ in named), ZERO)
    if total > item.quantity or (total < item.quantity and must_name(product, kind) and not as_it_was):
        what = "serial numbers" if product.tracking == Tracking.SERIAL else "batches"
        raise ValueError(f"The {what} of '{name}' are for {total}, and the quantity is {item.quantity}.")
    found = []
    for number, quantity, made, expires in named:
        if number in seen:
            raise ValueError(f"'{number}' of '{name}' is on the document twice.")
        seen.add(number)
        if product.tracking == Tracking.SERIAL and quantity != ONE:
            raise ValueError(f"The serial number '{number}' of '{name}' is for one piece.")
        lot = _lot(product, kind, number, made, expires)
        if fresh_on and lot.expires_on and lot.expires_on < fresh_on:
            raise ValueError(f"The batch '{number}' of '{name}' expired on {lot.expires_on}.")
        if product.tracked_on == On.OUT:
            _issue_only(lot, kind, quantity, name)
        else:
            if kind != "IN":
                _take(lot, document.source_warehouse, quantity, name)
            if kind != "OUT":
                _put(lot, document.destination_warehouse if kind == "TRANSFER" else document.source_warehouse, quantity, name)
        found.append((lot, quantity))
    if product.tracked_on == On.BOTH and kind != "IN" and total < item.quantity:
        _check_unnamed(product, document.source_warehouse)
    return found


def _lot(product, kind, number, made, expires) -> StockLot:
    lot = StockLot.objects.filter(product=product, number=number).first()
    if lot is None:
        if kind != "IN" and product.tracked_on != On.OUT:
            raise ValueError(f"'{number}' of '{product.name}' is not known.")
        lot, _ = StockLot.objects.get_or_create(
            product=product, number=number,
            defaults={"company_id": product.company_id, "is_serial": product.tracking == Tracking.SERIAL, "made_on": made, "expires_on": expires},
        )  # fmt: skip
        return lot
    if kind == "IN":
        for field, value in (("made_on", made), ("expires_on", expires)):
            known = getattr(lot, field)
            if value and known and value != known:
                raise ValueError(f"'{number}' of '{product.name}' is known with another date: {known}.")
            if value and not known:
                setattr(lot, field, value)
                lot.save(update_fields=[field, "updated_at"])
    return lot


def _balance(lot, warehouse) -> LotBalance:
    return LotBalance.objects.select_for_update(no_key=True).get_or_create(
        lot=lot, warehouse=warehouse, defaults={"is_serial": lot.is_serial}
    )[0]


def _take(lot, warehouse, quantity, name):
    balance = _balance(lot, warehouse)
    if balance.quantity < quantity:
        if lot.is_serial:
            raise ValueError(f"The serial number '{lot.number}' of '{name}' is not in '{warehouse.name}'.")
        raise ValueError(f"Only {balance.quantity} of the batch '{lot.number}' of '{name}' is in '{warehouse.name}'.")
    balance.quantity -= quantity
    balance.save(update_fields=["quantity"])


def _put(lot, warehouse, quantity, name):
    if lot.is_serial:
        there = lot.balances.filter(quantity__gt=0).select_related("warehouse").first()
        if there:
            raise ValueError(f"The serial number '{lot.number}' of '{name}' is already in '{there.warehouse.name}'.")
    balance = _balance(lot, warehouse)
    balance.quantity += quantity
    balance.save(update_fields=["quantity"])


def _issue_only(lot, kind, quantity, name):
    """The company writes the numbers only when the goods leave, so no warehouse holds them. One still leaves once."""
    if not lot.is_serial or kind == "TRANSFER":
        return
    StockLot.objects.select_for_update(no_key=True).get(pk=lot.pk)
    net = _net(lot)
    if kind == "OUT" and net < 0:
        raise ValueError(f"The serial number '{lot.number}' of '{name}' has left already.")
    if kind == "IN" and net >= 0:
        raise ValueError(f"The serial number '{lot.number}' of '{name}' has not left, so it cannot come back.")


def _net(lot) -> Decimal:
    signed = Case(
        When(movement__transaction__transaction_type="IN", then=F("quantity")),
        When(movement__transaction__transaction_type="OUT", then=-F("quantity")),
        default=ZERO,
    )
    return lot.movements.aggregate(net=Sum(signed))["net"] or ZERO


def _check_unnamed(product, warehouse):
    """Goods left without a number: there must be enough of them that have none."""
    if unnamed(product, warehouse) < 0:
        raise ValueError(f"Name the numbers of '{product.name}': what is left in '{warehouse.name}' has numbers.")


def unnamed(product, warehouse) -> Decimal:
    """What a warehouse holds from before the product was tracked. It has no numbers yet."""
    held = StockBalance.objects.filter(product=product, warehouse=warehouse).aggregate(q=Sum("quantity"))["q"] or ZERO
    named = LotBalance.objects.filter(lot__product=product, warehouse=warehouse).aggregate(q=Sum("quantity"))["q"] or ZERO
    return held - named


@transaction.atomic
def name_stock(product, warehouse, lots):
    """Gives numbers to goods that are in stock without one. Nothing moves, so there is no document and no entry."""
    list(StockBalance.objects.select_for_update().filter(product=product, warehouse=warehouse))
    product.refresh_from_db(fields=["tracking", "tracked_on"])
    if not is_tracked(product) or product.tracked_on == On.OUT:
        raise ValueError(f"'{product.name}' has no numbers in stock.")
    named = list(_entries(lots))
    total, free = sum((quantity for _, quantity, _, _ in named), ZERO), unnamed(product, warehouse)
    if total > free:
        raise ValueError(f"Only {free} of '{product.name}' in '{warehouse.name}' has no number.")
    for number, quantity, made, expires in named:
        if product.tracking == Tracking.SERIAL and quantity != ONE:
            raise ValueError(f"The serial number '{number}' of '{product.name}' is for one piece.")
        _put(_lot(product, "IN", number, made, expires), warehouse, quantity, product.name)


# --- Reading -----------------------------------------------------------------


def available(product, warehouse, fresh_on=None):
    """The lots a warehouse holds, what expires first before the others."""
    rows = LotBalance.objects.filter(lot__product=product, warehouse=warehouse, quantity__gt=0).select_related("lot")
    if fresh_on:
        rows = rows.exclude(lot__expires_on__lt=fresh_on)
    return rows.order_by(F("lot__expires_on").asc(nulls_last=True), "lot__created_at", "lot__number")


def first_to_expire(product, warehouse, quantity, fresh_on=None) -> list[tuple[StockLot, Decimal]]:
    chosen, left = [], quantity
    for row in available(product, warehouse, fresh_on):
        if left <= 0:
            break
        part = min(left, row.quantity)
        chosen.append((row.lot, part))
        left -= part
    return chosen


def of_document(document) -> dict:
    """{product id: {number: quantity}} that a posted stock document moved."""
    found = defaultdict(dict)
    for row in MovementLot.objects.filter(movement__transaction=document).select_related("lot"):
        numbers = found[row.lot.product_id]
        numbers[row.lot.number] = numbers.get(row.lot.number, ZERO) + row.quantity
    return found


def history(lot, branch=None):
    """Every posted document that moved it, the newest first."""
    rows = MovementLot.objects.filter(lot=lot, movement__transaction__status="posted").select_related(
        "movement__transaction__source_warehouse", "movement__transaction__destination_warehouse",
        "movement__transaction__invoice_return__sales_invoice__customer", "movement__transaction__invoice_return__purchase_invoice__supplier",
    )
    if branch is not None:
        rows = rows.filter(
            Q(movement__transaction__source_warehouse__branch=branch) | Q(movement__transaction__destination_warehouse__branch=branch)
        )
    return rows.order_by("-movement__transaction__posted_at", "-pk")


def may_change_tracking(product) -> bool:
    return not LotBalance.objects.filter(lot__product=product, quantity__gt=0).exists()


# --- Every day ---------------------------------------------------------------


def tell_what_expires(company, today):
    """One message for each warehouse that holds batches which expire soon. A batch is told about once."""
    rows = LotBalance.objects.filter(
        lot__company=company, lot__told_on=None, quantity__gt=0,
        lot__expires_on__lte=today + timedelta(days=company.expiry_notice_days),
    ).select_related("lot__product", "warehouse")  # fmt: skip
    places = defaultdict(list)
    for row in rows.order_by("lot__expires_on", "lot__number"):
        places[row.warehouse].append(row.lot)
    for warehouse, lots in places.items():
        first = lots[0]
        about = SimpleNamespace(pk=warehouse.pk, number=str(len(lots)))
        people = people_who_may(company, "inventory.stock_transaction.create", warehouse.branch_id)
        tell(people, Notification.Kind.LOTS_EXPIRE, about, detail=f"{warehouse.name}: {first.product.name}, {first.expires_on}")
    StockLot.objects.filter(pk__in={lot.pk for lots in places.values() for lot in lots}).update(told_on=today)
