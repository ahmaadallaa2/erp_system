from django.db import models
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel


class PartnerCategory(BaseModel):
    """A group of customers with a name of the company's own: hospitals, retail shops."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="partner_categories")
    name = models.CharField(_("الاسم"), max_length=80)
    is_active = models.BooleanField(_("نشط"), default=True)

    class Meta:
        verbose_name = _("تصنيف عملاء")
        verbose_name_plural = _("تصنيفات العملاء")
        ordering = ["name"]
        constraints = [models.UniqueConstraint(fields=["company", "name"], name="unique_partner_category")]

    def __str__(self):
        return self.name


class DeliveryPlace(BaseModel):
    """Where goods of a customer go: one of their branches."""

    partner = models.ForeignKey("partners.Partner", on_delete=models.CASCADE, related_name="delivery_places")
    name = models.CharField(_("الاسم"), max_length=150)
    address = models.CharField(_("العنوان"), max_length=500, blank=True, default="")
    city = models.CharField(_("المدينة"), max_length=100, blank=True, default="")
    phone = models.CharField(_("الهاتف"), max_length=30, blank=True, default="")
    is_active = models.BooleanField(_("نشط"), default=True)

    class Meta:
        verbose_name = _("موقع تسليم")
        verbose_name_plural = _("مواقع التسليم")
        ordering = ["name", "id"]
        constraints = [models.UniqueConstraint(fields=["partner", "name"], name="unique_place_per_partner")]

    def __str__(self):
        return f"{self.partner.name} / {self.name}"
