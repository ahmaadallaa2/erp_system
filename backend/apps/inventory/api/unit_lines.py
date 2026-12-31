"""A line that may be written in another unit of its product, for the serializers of documents (FEAT-005)."""

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.core.models.pricing import cents
from apps.core.models.units import to_base
from apps.inventory.models import ProductUnit

REQUIRED = "This field is required."


class ProductUnitField(serializers.PrimaryKeyRelatedField):
    """A unit of a product of the company of the signed-in user."""

    def get_queryset(self):
        return ProductUnit.objects.filter(product__company=self.context["request"].user.company_id).select_related("unit")


def read_line(values, before=None, price=None, written=None):
    """
    Checks what a request says about the quantity and, with `price`, the price of a line, and returns the fields to
    save. With a `unit` these are `entered_quantity` and `entered_price`, and the rest is worked out. `written`: the same
    line as it is saved, when all lines are sent again.
    """

    def value(name):
        return values[name] if name in values else getattr(before, name, None)

    unit = value("unit")
    typed = ("entered_quantity", *(("entered_price",) if price else ()))
    plain = ("quantity", *((price,) if price else ()))
    if unit is None:
        # A line that goes back to the unit of the product needs its own quantity and price: the old ones were worked out.
        fresh = before is None or before.unit_id is not None
        missing = [name for name in plain if (name not in values if fresh else value(name) is None)]
        if missing:
            raise serializers.ValidationError({name: REQUIRED for name in missing})
        return {**values, "unit": None}
    if before is not None and before.unit_id and any(name in values for name in plain) and not set(typed) & set(values):
        raise serializers.ValidationError({plain[0]: "This line is in another unit. Send entered_quantity and entered_price."})
    missing = [name for name in typed if value(name) is None]
    if missing:
        raise serializers.ValidationError({name: REQUIRED for name in missing})
    product = value("product")
    if unit.product_id != product.pk:
        raise serializers.ValidationError({"unit": "This unit belongs to another product."})
    saved = before or written
    same = saved is not None and saved.unit_id == unit.pk
    if not same and not unit.is_active:
        raise serializers.ValidationError({"unit": "This unit is closed."})
    # A line that keeps its unit keeps the factor it was written with.
    factor = saved.unit_factor if same else unit.factor
    try:
        quantity = to_base(value("entered_quantity"), factor)
    except DjangoValidationError as error:
        raise serializers.ValidationError(error.message_dict) from error
    if price and value("entered_price") and cents(value("entered_price") / factor) == 0:
        raise serializers.ValidationError({"entered_price": "This is less than 0.01 for one unit of the product."})
    fields = {name: field for name, field in values.items() if name not in plain}
    return {**fields, "unit": unit, "unit_factor": factor, "quantity": quantity}


class UnitLineMixin(metaclass=serializers.SerializerMetaclass):
    """
    `unit` of a line: `null` for the unit of the product. With it, `entered_quantity` and `entered_price` are what the
    user wrote, and `quantity` and `unit_price` are worked out for the unit of the product.
    """

    price_field = None

    unit = ProductUnitField(required=False, allow_null=True, help_text="`null`: the unit of the product.")
    entered_unit_name = serializers.CharField(source="unit.unit.name", read_only=True, default=None)

    def validate(self, attrs):
        return read_line(super().validate(attrs), self.instance, self.price_field)


UNIT_FIELDS = ["unit", "entered_unit_name", "unit_factor", "entered_quantity"]
