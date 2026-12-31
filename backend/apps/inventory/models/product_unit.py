from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models.base import BaseModel


class ProductUnit(BaseModel):
    """
    Another unit a product is bought or sold in: a carton of 12 pieces. `factor` says how many of the unit of the
    product are in it. Stock, average cost and counts stay in the unit of the product.
    """

    product = models.ForeignKey("inventory.Product", on_delete=models.CASCADE, related_name="units")
    unit = models.ForeignKey("inventory.Unit", on_delete=models.PROTECT, related_name="+")
    factor = models.DecimalField(
        _("المعامل"), max_digits=10, decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("100000"))],
    )  # fmt: skip
    barcode = models.CharField(_("باركود"), max_length=100, blank=True, default="")
    # Empty: the price of the product times the factor.
    sale_price = models.DecimalField(
        _("سعر البيع"), max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(0)]
    )
    is_active = models.BooleanField(_("نشطة"), default=True)

    class Meta:
        verbose_name = _("وحدة صنف")
        verbose_name_plural = _("وحدات الأصناف")
        ordering = ["factor", "id"]
        constraints = [
            models.UniqueConstraint(fields=["product", "unit"], name="unit_of_a_product_once"),
            models.CheckConstraint(condition=Q(factor__gt=0), name="unit_factor_is_positive"),
        ]

    def __str__(self):
        return f"{self.unit.name} = {self.factor} {self.product.unit.name}"

    # What its name is made of.
    LABEL_FROM = ("product__unit", "unit")

    @property
    def label(self):
        """Its name in the activity log."""
        return str(self)
