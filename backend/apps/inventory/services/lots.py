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
from django.db.models import Case, Count, F, Q, Sum, When

from apps.core.models.audit import AuditLog
from apps.core.models.base import log_change
from apps.inventory.models import LotBalance, MovementLot, Product, StockBalance, StockLot, StockMovement
from apps.notifications.models import Notification
from apps.notifications.services import people_who_may, tell

ZERO, ONE = Decimal("0.00"), Decimal("1.00")
MOST_IN_DOCUMENT = 5000
STEPS_SHOWN = 200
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


def plain(quantity) -> str:
    """3 and not 3.00, for a sentence."""
    return f"{Decimal(quantity).normalize():f}"


def key(number: str) -> str:
    """`sn-1` and `SN-1` are one number."""
    return number.upper()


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
    # Read again now that the balances are locked: the tracking may have changed since (see `lock_for_tracking`). A
    # first receipt had no balance to lock, so the products that are tracked are locked too, after the balances.
    products = Product.all_objects.filter(pk__in={item.product_id for item in items})
    tracked = products.exclude(tracking=Tracking.NONE).select_for_update(no_key=True).order_by("pk")
    ways = {pk: way for pk, *way in tracked.values_list("pk", "tracking", "tracked_on")}
    for item in items:
        item.product.tracking, item.product.tracked_on = ways.get(item.product_id, (Tracking.NONE, On.BOTH))
    items = [item for item in items if is_tracked(item.product)]
    if sum(len(item.lots) for item in items) > MOST_IN_DOCUMENT:
        raise ValueError(f"One document names at most {MOST_IN_DOCUMENT} numbers.")
    seen = defaultdict(set)
    rows = []
    for item in items:
        found = _move_line(document, item, seen[item.product_id], as_it_was, fresh_on)
        rows += [MovementLot(movement=item, lot=lot, quantity=quantity) for lot, quantity in found]
        if found and not item.lots:
            # Whoever hands over the goods sees which batch was taken for them.
            item.lots = [entry(lot, quantity) for lot, quantity in found]
            StockMovement.objects.filter(pk=item.pk).update(lots=item.lots)
    MovementLot.objects.bulk_create(rows, batch_size=1000)


def _move_line(document, item, seen, as_it_was, fresh_on):
    product, kind, name = item.product, document.transaction_type, item.product.name
    serial, source = product.tracking == Tracking.SERIAL, document.source_warehouse
    named = list(_entries(item.lots))
    if not named and not as_it_was and kind != "IN" and not must_name(product, kind) and not serial:
        # Nobody has to say which batch: the one that expires first goes.
        named = [(lot.number, quantity, None, None) for lot, quantity in first_to_expire(product, source, item.quantity, fresh_on)]
    total = sum((quantity for _, quantity, _, _ in named), ZERO)
    if total > item.quantity or (total < item.quantity and must_name(product, kind) and not as_it_was):
        raise ValueError(f"The {'serial numbers' if serial else 'batches'} of '{name}' are for {plain(total)}, and the quantity is {plain(item.quantity)}.")
    # A batch may be on two lines, one of them free of charge. A piece is there once.
    before = seen if serial else set()
    for number, *_ in named:
        if key(number) in before:
            raise ValueError(f"'{number}' of '{name}' is on the document twice.")
        before.add(key(number))
    lots = _lots(product, kind, named)
    for number, _, _, written in named if fresh_on else ():
        # Where people write numbers only on a sale, the date is on its line.
        ends = min(filter(None, (lots[key(number)].expires_on, written)), default=None)
        if ends and ends < fresh_on:
            raise ValueError(f"The batch '{number}' of '{name}' expired on {ends}.")
    found = [(lots[key(number)], quantity) for number, quantity, _, _ in named]
    if product.tracked_on == On.OUT:
        if serial and kind != "TRANSFER":
            _check_issues(found, kind, name)
        return found
    if kind != "IN":
        _take(found, source, name)
    if kind != "OUT":
        _put(found, document.destination_warehouse if kind == "TRANSFER" else source, name)
    if kind != "IN" and total < item.quantity:
        _check_unnamed(product, source, fresh_on)
    return found


def _lots(product, kind, named) -> dict:
    """{key of the number: lot} for what a line names. A receipt makes those that are new, and may add a date that was missing."""
    serial = product.tracking == Tracking.SERIAL
    for number, quantity, _, _ in named:
        if serial and quantity != ONE:
            raise ValueError(f"The serial number '{number}' of '{product.name}' is for one piece.")
    rows = StockLot.objects.filter(product=product, key__in=[key(number) for number, *_ in named])
    known = {lot.key: lot for lot in rows}
    new = [each for each in named if key(each[0]) not in known]
    if new:
        if kind != "IN" and product.tracked_on != On.OUT:
            raise ValueError(f"'{new[0][0]}' of '{product.name}' is not known.")
        # Another document may write the same number now: the database keeps the first, and both read it.
        StockLot.objects.bulk_create(
            [
                StockLot(company_id=product.company_id, product=product, number=number, key=key(number), is_serial=serial, made_on=made, expires_on=expires)
                for number, _, made, expires in new
            ],
            batch_size=1000, ignore_conflicts=True,
        )  # fmt: skip
        known = {lot.key: lot for lot in rows.all()}
    for number, _, made, expires in named:
        lot = known[key(number)]
        if lot.is_serial != serial:
            raise ValueError(f"'{number}' of '{product.name}' is known as {'a serial number' if lot.is_serial else 'a batch'}.")
        if kind == "IN":
            _dates(lot, product, made, expires)
    return known


def _dates(lot, product, made, expires):
    changed = []
    for field, value in (("made_on", made), ("expires_on", expires)):
        known = getattr(lot, field)
        if value and known and value != known:
            raise ValueError(f"'{lot.number}' of '{product.name}' is known with another date.")
        if value and not known:
            setattr(lot, field, value)
            changed.append(field)
    if lot.made_on and lot.expires_on and lot.expires_on < lot.made_on:
        raise ValueError(f"The expiry date of '{lot.number}' of '{product.name}' is before its production date.")
    if changed:
        lot.save(update_fields=[*changed, "updated_at"])


def _balances(found, warehouse) -> dict:
    rows = LotBalance.objects.select_for_update(no_key=True).filter(warehouse=warehouse, lot__in=[lot for lot, _ in found])
    return {row.lot_id: row for row in rows.order_by("lot_id")}


def _add(found, balances, sign):
    """Every serial number moves one piece, so one statement does for all of them."""
    same = defaultdict(list)
    for lot, quantity in found:
        same[quantity].append(balances[lot.pk].pk)
    for quantity, rows in same.items():
        LotBalance.objects.filter(pk__in=rows).update(quantity=F("quantity") + sign * quantity)


def _take(found, warehouse, name):
    balances = _balances(found, warehouse)
    for lot, quantity in found:
        held = balances[lot.pk].quantity if lot.pk in balances else ZERO
        if held < quantity:
            if lot.is_serial:
                raise ValueError(f"The serial number '{lot.number}' of '{name}' is not in '{warehouse.name}'.")
            raise ValueError(f"Only {plain(held)} of the batch '{lot.number}' of '{name}' is left in '{warehouse.name}'.")
    _add(found, balances, -1)


def _put(found, warehouse, name):
    serials = [lot for lot, _ in found if lot.is_serial]
    there = serials and LotBalance.objects.filter(lot__in=serials, quantity__gt=0).select_related("lot").first()
    if there:
        # Where it is may be a branch that this user does not see.
        raise ValueError(f"The serial number '{there.lot.number}' of '{name}' is in stock already.")
    LotBalance.objects.bulk_create(
        [LotBalance(lot=lot, warehouse=warehouse, is_serial=lot.is_serial) for lot, _ in found], batch_size=1000, ignore_conflicts=True
    )
    _add(found, _balances(found, warehouse), 1)


def _check_issues(found, kind, name):
    """The company writes the numbers only when the goods leave, so no warehouse holds them. One still leaves once."""
    lots = [lot for lot, _ in found]
    list(StockLot.objects.select_for_update(no_key=True).filter(pk__in=[lot.pk for lot in lots]).order_by("pk"))
    signed = Case(
        When(movement__transaction__transaction_type="IN", then=F("quantity")),
        When(movement__transaction__transaction_type="OUT", then=-F("quantity")),
        default=ZERO,
    )
    net = dict(MovementLot.objects.filter(lot__in=lots).order_by().values_list("lot").annotate(net=Sum(signed)))
    for lot in lots:
        if kind == "OUT" and net.get(lot.pk, ZERO) < 0:
            raise ValueError(f"The serial number '{lot.number}' of '{name}' has left already.")
        if kind == "IN" and net.get(lot.pk, ZERO) >= 0:
            raise ValueError(f"The serial number '{lot.number}' of '{name}' has not left, so it cannot come back.")


def _check_unnamed(product, warehouse, fresh_on):
    """Goods left without a number: there must be enough of them that have none."""
    if unnamed(product, warehouse) < 0:
        expired = fresh_on and LotBalance.objects.filter(lot__product=product, warehouse=warehouse, quantity__gt=0, lot__expires_on__lt=fresh_on)
        if expired and expired.exists():
            raise ValueError(f"What is left of '{product.name}' in '{warehouse.name}' has expired.")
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
        raise ValueError(f"Only {plain(max(free, ZERO))} of '{product.name}' in '{warehouse.name}' has no number.")
    known = _lots(product, "IN", named)
    moved_before = MovementLot.objects.filter(lot__in=[lot for lot in known.values() if lot.is_serial]).select_related("lot").first()
    if moved_before:
        # It left, or it is somewhere: only a document brings it back.
        raise ValueError(f"The serial number '{moved_before.lot.number}' of '{product.name}' has moved with a document already.")
    _put([(known[key(number)], quantity) for number, quantity, _, _ in named], warehouse, product.name)
    told = ", ".join(f"{number} ({quantity})" if quantity != ONE else number for number, quantity, _, _ in named)
    log_change(product, AuditLog.ACTION_UPDATE, {"numbered_stock": {"old": None, "new": f"{warehouse.name}: {told}"}})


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


def of_documents(documents) -> dict:
    """{product id: {number: quantity}} that posted stock documents moved, all together."""
    found = defaultdict(dict)
    for row in MovementLot.objects.filter(movement__transaction__in=documents).select_related("lot"):
        numbers = found[row.lot.product_id]
        numbers[row.lot.number] = numbers.get(row.lot.number, ZERO) + row.quantity
    return found


def expiry_of(numbers) -> dict:
    """{product id: {number: expiry date}} for {product id: numbers}, as `of_documents` gives them."""
    found = defaultdict(dict)
    wanted = {number for names in numbers.values() for number in names}
    for lot in StockLot.objects.filter(product__in=list(numbers), number__in=wanted, expires_on__isnull=False):
        found[lot.product_id][lot.number] = lot.expires_on.isoformat()
    return found


def history(lot, branch=None):
    """The last posted documents that moved it, the newest first."""
    rows = MovementLot.objects.filter(lot=lot, movement__transaction__status="posted").select_related(
        "movement__transaction__source_warehouse", "movement__transaction__destination_warehouse",
        "movement__transaction__invoice_return__sales_invoice__customer", "movement__transaction__invoice_return__purchase_invoice__supplier",
        "movement__transaction__sales_invoice__customer", "movement__transaction__purchase_invoice__supplier",
    )
    if branch is not None:
        rows = rows.filter(
            Q(movement__transaction__source_warehouse__branch=branch) | Q(movement__transaction__destination_warehouse__branch=branch)
        )
    return rows.order_by("-movement__transaction__posted_at", "-pk")[:STEPS_SHOWN]


def refuse_tracking(product, tracking, tracked_on) -> str | None:
    """Why this product cannot be tracked in another way, or None. What its numbers did so far has to keep its meaning."""
    lots = StockLot.objects.filter(product=product)
    if LotBalance.objects.filter(lot__product=product, quantity__gt=0).exists():
        return "There are numbers of this product in stock, so this does not change."
    if tracking != Tracking.NONE and lots.exclude(is_serial=tracking == Tracking.SERIAL).exists():
        return "This product has numbers of the other kind on its documents. Make a new product."
    if tracked_on == On.OUT and product.tracked_on != On.OUT and lots.exists():
        return "This product has numbers that were written on receipt. They are needed on receipt from now on."
    return None


def lock_for_tracking(product):
    """
    Before the tracking changes. A posting holds the balances, or adds a row that names the product, until it is done;
    one that comes later waits here and reads the new way.
    """
    list(StockBalance.objects.select_for_update().filter(product=product).order_by("pk"))
    return Product.objects.select_for_update().get(pk=product.pk)


# --- Every day ---------------------------------------------------------------


def tell_what_expires(company, today):
    """
    One message for each warehouse that holds batches which expire soon, on a day when there is another one. It counts
    those from before too, because it takes the place of a message that nobody read.
    """
    rows = LotBalance.objects.filter(
        lot__company=company, quantity__gt=0, lot__expires_on__lte=today + timedelta(days=company.expiry_notice_days)
    )
    new = Count("pk", filter=Q(told_on=None))
    for place, count in rows.order_by().values_list("warehouse").annotate(count=Count("pk"), new=new).filter(new__gt=0).values_list("warehouse", "count"):
        there = rows.filter(warehouse=place)
        first = there.select_related("lot__product", "warehouse").order_by("lot__expires_on", "lot__number").first()
        about = SimpleNamespace(pk=place, number=str(count))
        people = people_who_may(company, "inventory.stock_transaction.create", first.warehouse.branch_id)
        tell(people, Notification.Kind.LOTS_EXPIRE, about, detail=f"{first.warehouse.name}: {first.lot.product.name}, {first.lot.expires_on}")
    LotBalance.objects.filter(pk__in=rows.filter(told_on=None).order_by().values("pk")).update(told_on=today)
