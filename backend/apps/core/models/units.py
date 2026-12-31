"""Lines that are written in another unit of their product, as a carton of 12 pieces."""

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import models

CENT = Decimal("0.01")
# What the quantity of a line can hold.
LARGEST = Decimal("100000000")


class InUnit(models.Model):
    """
    A line that may be written in another unit of its product. `quantity` is always in the unit of the product, so
    whatever adds quantities up reads that one. The line keeps the unit, the quantity that was typed and the factor of
    that day; all three are empty when the line is in the unit of the product.
    """

    unit = models.ForeignKey("inventory.ProductUnit", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    unit_factor = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True, editable=False)
    entered_quantity = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    class Meta:
        abstract = True

    def take_unit(self):
        """Works out `quantity` from what was typed. A factor that is there already stays: see the class."""
        if self.unit_id is None:
            self.unit_factor = self.entered_quantity = None
            return
        if self.unit.product_id != self.product_id:
            raise ValidationError({"unit": "This unit belongs to another product."})
        if self.unit_factor is None:
            if not self.unit.is_active:
                raise ValidationError({"unit": "This unit is closed."})
            self.unit_factor = self.unit.factor
        self.quantity = to_base(self.entered_quantity, self.unit_factor)


def to_base(entered, factor):
    """How many of the unit of the product this is. Refused when it does not fit the decimals of the stock."""
    if entered is None or entered <= 0:
        raise ValidationError({"entered_quantity": "The quantity must be greater than zero."})
    quantity = entered * factor
    if quantity != quantity.quantize(CENT):
        raise ValidationError({"entered_quantity": f"{entered:f} x {factor:f} has more than two decimals."})
    if quantity >= LARGEST:
        raise ValidationError({"entered_quantity": "This quantity is too large."})
    return quantity.quantize(CENT)
