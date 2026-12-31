from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel


class ProductAttribute(BaseModel):
    """A detail of products that the company added for itself: voltage, material."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="product_attributes")
    name = models.CharField(_("الاسم"), max_length=80)
    is_active = models.BooleanField(_("نشطة"), default=True)

    class Meta:
        verbose_name = _("خاصية صنف")
        verbose_name_plural = _("خصائص الأصناف")
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["company", "name"], name="unique_attribute_per_company")]

    def __str__(self):
        return self.name


class ProductAttributeValue(models.Model):
    product = models.ForeignKey("inventory.Product", on_delete=models.CASCADE, related_name="attribute_values")
    attribute = models.ForeignKey(ProductAttribute, on_delete=models.CASCADE, related_name="values")
    value = models.CharField(max_length=200)

    class Meta:
        ordering = ["attribute__name"]
        constraints = [models.UniqueConstraint(fields=["product", "attribute"], name="one_value_per_attribute")]
        indexes = [models.Index(fields=["attribute", "value"], name="attribute_value_idx")]
