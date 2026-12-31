"""The price a sale starts with, who may change it, and changing many prices at once (FEAT-005)."""

import hashlib
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from django.core.exceptions import ValidationError
from django.db import transaction

from apps.core.api.exceptions import Conflict
from apps.core.models.pricing import ZERO, cents
from apps.inventory.models import Category, Product
from apps.purchases.models import PurchaseInvoiceItem
from apps.sales.models import CustomerPrice, PriceChange, PriceChangeLine, ProductPrice
from apps.users.roles import has_erp_action_permission

EDIT_PRICE, BELOW_MINIMUM = "sales.price.edit", "sales.price.below_minimum"
MOST_ROWS = 5000
LARGEST = Decimal("99999999.99")


# --- The suggested price -----------------------------------------------------


@dataclass
class Suggested:
    price: Decimal
    source: str
    """`customer`: agreed with them. `level`: the level of the customer. `product`: the usual price."""
    minimum: Decimal | None


class PriceBook:
    """The prices of some products for one customer, read with two queries."""

    def __init__(self, products, customer=None):
        products = [getattr(product, "pk", product) for product in products]
        self.special = self.level = {}
        if customer is not None:
            self.special = self._read(CustomerPrice.objects.filter(customer=customer, product__in=products))
            level = customer.price_level
            if level and level.is_active:
                self.level = self._read(ProductPrice.objects.filter(level=level, product__in=products))

    @staticmethod
    def _read(rows):
        return {(product, unit): price for product, unit, price in rows.values_list("product_id", "unit_id", "price")}

    def of(self, product, unit=None) -> Suggested:
        """A price of the unit itself comes before one worked out from the price of the unit of the product."""
        factor = unit.factor if unit else Decimal("1")
        minimum = None if product.minimum_price is None else cents(product.minimum_price * factor)
        for source, prices in (("customer", self.special), ("level", self.level)):
            if unit and (product.pk, unit.pk) in prices:
                return Suggested(prices[product.pk, unit.pk], source, minimum)
            if (product.pk, None) in prices:
                return Suggested(cents(prices[product.pk, None] * factor), source, minimum)
        if unit and unit.sale_price is not None:
            return Suggested(unit.sale_price, "product", minimum)
        return Suggested(cents(product.sale_price * factor), "product", minimum)


# --- Who may change it -------------------------------------------------------


def _typed(line):
    """What the user wrote: the unit, its price and the discount of the line."""
    return line.unit_id, line.entered_price if line.unit_id else line.unit_price, line.discount_percent


def _per_unit(line):
    return line.line_total / line.quantity


class PriceGuard:
    """
    Refuses a price the user may not give. Two rules, and both are off until the company uses them: `lock_prices` keeps
    everyone without `sales.price.edit` at the suggested price, and `minimum_price` of a product stops who has no
    `sales.price.below_minimum`. What somebody with the right wrote before stays.

    Made before the change, with the lines there are, and asked after it. `key` names a line in both: a quotation is
    written whole each time, and has a product once.
    """

    def __init__(self, user, document, key="pk"):
        self.user, self.document, self.key = user, document, key
        self.locked = document.company.lock_prices and not has_erp_action_permission(user, EDIT_PRICE)
        self.limited = not has_erp_action_permission(user, BELOW_MINIMUM)
        self.before, self.discount = {}, ZERO
        if document.pk and (self.locked or self.limited):
            self.discount = document.discount_amount
            self.before = {getattr(line, key): (_typed(line), _per_unit(line)) for line in self._lines()}

    def _lines(self):
        related = self.document.lines if hasattr(self.document, "lines") else self.document.items
        return related.model.objects.filter(**{related.field.name: self.document}).select_related("product", "unit")

    def check(self, customer):
        if not (self.locked or self.limited):
            return
        lines = list(self._lines())
        if self.locked:
            self._check_locked(lines, customer)
        if self.limited:
            self._check_minimum(lines)

    def _check_locked(self, lines, customer):
        lines = [line for line in lines if self.before.get(getattr(line, self.key), (None,))[0] != _typed(line)]
        book = PriceBook([line.product_id for line in lines], customer)
        for line in lines:
            suggested = book.of(line.product, line.unit).price
            if _typed(line)[1] != suggested or line.discount_percent:
                raise ValidationError(f"The price of '{line.product.name}' is {suggested:f}, and you may not change it.")
        if self.document.discount_amount > self.discount:
            raise ValidationError("You may not give a discount.")

    def _check_minimum(self, lines):
        """After every discount. A discount of the document lowers the other lines too, so all of them are looked at."""
        for line in lines:
            minimum = line.product.minimum_price
            if minimum is None or line.line_total >= cents(minimum * line.quantity):
                continue
            before = self.before.get(getattr(line, self.key))
            if before is None or _per_unit(line) < before[1]:
                raise ValidationError(f"The price of '{line.product.name}' is under its lowest price ({minimum:f}).")


def follow_customer(invoice, customer):
    """The lines take the prices of the new customer. For a user who may not change a price by hand."""
    items = list(invoice.items.select_related("product", "unit"))
    book = PriceBook([item.product_id for item in items], customer)
    for item in items:
        setattr(item, "entered_price" if item.unit_id else "unit_price", book.of(item.product, item.unit).price)
        item.save()


# --- Many prices at once -----------------------------------------------------


@dataclass
class Row:
    product: Product
    unit: object
    old: Decimal | None
    new: Decimal
    record: object
    """What holds the price: a product, a unit of it, or a price of a level. None when it has to be made."""


def _products(company, category, supplier):
    products = Product.objects.filter(company=company, is_deleted=False, is_active=True)
    if category:
        family, found = {category.pk}, [category.pk]
        while found:
            found = list(Category.objects.filter(parent__in=found, is_deleted=False).exclude(pk__in=family).values_list("pk", flat=True))
            family.update(found)
        products = products.filter(category__in=family)
    if supplier:
        bought = PurchaseInvoiceItem.objects.filter(
            invoice__supplier=supplier, invoice__status="posted", invoice__is_deleted=False
        )
        products = products.filter(pk__in=bought.values("product"))
    return products


def _new_price(old, method, value, rounding):
    price = old * (1 + value / 100) if method == PriceChange.Method.PERCENT else old + value
    price = cents((price / rounding).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * rounding)
    if price < 0 or price > LARGEST:
        raise ValidationError({"value": "This change gives a price that is negative or too large."})
    return price


def plan(company, *, level, category, supplier, from_sale_price, method, value, rounding, lock=False) -> list[Row]:
    """
    The prices that would change. Without a level these are the usual prices of the products and of their units. With
    one, its own prices, or with `from_sale_price` new ones for the level, worked out from the usual prices.
    """
    products = _products(company, category, supplier).select_related("unit").prefetch_related("units__unit").order_by("pk")
    if lock:
        products = products.select_for_update(of=("self",), no_key=True)
    products = {product.pk: product for product in products[: MOST_ROWS + 1]}
    on_level = {}
    if level:
        rows = ProductPrice.objects.filter(level=level, product__in=products)
        on_level = {(row.product_id, row.unit_id): row for row in rows}
    found = []
    for product in products.values():
        units = [unit for unit in product.units.all() if unit.is_active]
        for unit in (None, *units):
            usual = product.sale_price if unit is None else unit.sale_price
            if level is None:
                record, old = unit or product, usual
                basis = usual
            else:
                record = on_level.get((product.pk, unit and unit.pk))
                old = record and record.price
                basis = usual if from_sale_price else old
            # No price, or a price of zero, is not one to raise by a percentage.
            if not basis:
                continue
            new = _new_price(basis, method, value, rounding)
            if new != old:
                found.append(Row(product, unit, old, new, record))
    if len(products) > MOST_ROWS or len(found) > MOST_ROWS:
        raise ValidationError(f"This changes more than {MOST_ROWS} prices. Choose a category or a supplier.")
    return sorted(found, key=lambda row: (row.product.name, row.unit.factor if row.unit else ZERO))


def token(rows) -> str:
    """Names exactly these rows. Applying asks for it, so what is saved is what was shown."""
    text = "|".join(f"{row.product.pk}:{row.unit and row.unit.pk}:{row.old}:{row.new}" for row in rows)
    return hashlib.sha256(text.encode()).hexdigest()


@transaction.atomic
def apply(user, shown, **chosen) -> PriceChange:
    company, level = user.company, chosen["level"]
    rows = plan(company, lock=True, **chosen)
    if not rows:
        raise ValidationError("No price changes.")
    if token(rows) != shown:
        raise Conflict("Prices have changed since the preview. Look at the preview again.")
    change = PriceChange.objects.create(
        company=company,
        level=level,
        level_name=level.name if level else "",
        category_name=chosen["category"].name if chosen["category"] else "",
        supplier_name=chosen["supplier"].name if chosen["supplier"] else "",
        from_sale_price=chosen["from_sale_price"],
        method=chosen["method"],
        value=chosen["value"],
        rounding=chosen["rounding"],
        created_by=user,
    )
    changed, made = {}, []
    for row in rows:
        if row.record is None:
            made.append(ProductPrice(level=level, product=row.product, unit=row.unit, price=row.new, created_by=user))
            continue
        field = "sale_price" if level is None else "price"
        setattr(row.record, field, row.new)
        changed.setdefault((type(row.record), field), []).append(row.record)
    ProductPrice.objects.bulk_create(made)
    # The history of these prices is the record of the change, not one line of the activity log for each.
    for (model, field), records in changed.items():
        model.objects.bulk_update(records, [field], batch_size=500)
    PriceChangeLine.objects.bulk_create(
        PriceChangeLine(change=change, product=row.product, unit=row.unit, old_price=row.old, new_price=row.new) for row in rows
    )
    return change
