from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel

PRICE = {"max_digits": 10, "decimal_places": 2, "validators": [MinValueValidator(0)]}


class PriceLevel(BaseModel):
    """A price list with a name of the company's own: wholesale, export. A customer may have one."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="price_levels")
    name = models.CharField(_("الاسم"), max_length=80)
    is_active = models.BooleanField(_("نشط"), default=True)

    class Meta:
        verbose_name = _("مستوى أسعار")
        verbose_name_plural = _("مستويات الأسعار")
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["company", "name"], name="unique_price_level_per_company")]

    def __str__(self):
        return self.name


class _PriceOfUnit(BaseModel):
    """A price of a product in one of its units. `unit` is empty for the unit of the product."""

    product = models.ForeignKey("inventory.Product", on_delete=models.CASCADE, related_name="+")
    unit = models.ForeignKey("inventory.ProductUnit", on_delete=models.RESTRICT, null=True, blank=True, related_name="+")
    price = models.DecimalField(_("السعر"), **PRICE)

    class Meta:
        abstract = True

    @property
    def label(self):
        """Its name in the activity log."""
        return str(self)


class ProductPrice(_PriceOfUnit):
    """The price of a product on a level."""

    level = models.ForeignKey(PriceLevel, on_delete=models.CASCADE, related_name="prices")

    class Meta:
        verbose_name = _("سعر صنف")
        verbose_name_plural = _("أسعار الأصناف")
        ordering = ["product__name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["level", "product", "unit"], nulls_distinct=False, name="one_price_per_level_and_unit"
            )
        ]

    LABEL_FROM = ("product", "level")

    def __str__(self):
        return f"{self.product.name} / {self.level.name}: {self.price}"


class CustomerPrice(_PriceOfUnit):
    """A price agreed with one customer. It comes before the price of the level."""

    customer = models.ForeignKey("partners.Partner", on_delete=models.CASCADE, related_name="special_prices")

    class Meta:
        verbose_name = _("سعر خاص لعميل")
        verbose_name_plural = _("أسعار خاصة للعملاء")
        ordering = ["customer__name", "product__name", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["customer", "product", "unit"], nulls_distinct=False, name="one_price_per_customer_and_unit"
            )
        ]

    LABEL_FROM = ("product", "customer")

    def __str__(self):
        return f"{self.product.name} / {self.customer.name}: {self.price}"


class PriceChange(models.Model):
    """Many prices changed at once. It is a record: it does not change and is not deleted."""

    class Method(models.TextChoices):
        PERCENT = "percent", _("نسبة")
        AMOUNT = "amount", _("مبلغ")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="price_changes")
    level = models.ForeignKey(PriceLevel, on_delete=models.SET_NULL, null=True, related_name="+")
    # What was chosen, by name, so that it is still readable when a category or a supplier is gone.
    level_name = models.CharField(max_length=80, blank=True)
    category_name = models.CharField(max_length=255, blank=True)
    supplier_name = models.CharField(max_length=255, blank=True)
    from_sale_price = models.BooleanField(default=False)
    method = models.CharField(max_length=10, choices=Method.choices)
    value = models.DecimalField(max_digits=10, decimal_places=2)
    rounding = models.DecimalField(max_digits=6, decimal_places=2)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = _("تغيير أسعار")
        verbose_name_plural = _("تغييرات الأسعار")
        ordering = ["-created_at", "-id"]


class PriceChangeLine(models.Model):
    change = models.ForeignKey(PriceChange, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey("inventory.Product", on_delete=models.CASCADE, related_name="+")
    unit = models.ForeignKey("inventory.ProductUnit", on_delete=models.SET_NULL, null=True, related_name="+")
    # Of the day of the change: the unit may be deleted later.
    unit_name = models.CharField(max_length=50)
    # Empty: there was no price on this level.
    old_price = models.DecimalField(max_digits=12, decimal_places=2, null=True)
    new_price = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        ordering = ["product__name", "id"]
        constraints = [models.CheckConstraint(condition=Q(new_price__gte=0), name="changed_price_is_not_negative")]
