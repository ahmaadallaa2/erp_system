from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, Sequence
from apps.core.models.lots import NamesLots


class StockCount(BaseModel):
    """Counting what a warehouse really holds, and correcting the balances to it."""

    class Status(models.TextChoices):
        DRAFT = "draft", _("مسودة")
        POSTED = "posted", _("مرحّل")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="stock_counts")
    number = models.CharField(_("رقم الجرد"), max_length=50, blank=True)
    warehouse = models.ForeignKey("inventory.Warehouse", on_delete=models.PROTECT, related_name="stock_counts")
    category = models.ForeignKey(
        "inventory.Category", on_delete=models.SET_NULL, null=True, blank=True, related_name="stock_counts"
    )
    date = models.DateField(_("تاريخ الجرد"), default=timezone.localdate)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.DRAFT)
    notes = models.TextField(_("ملاحظات"), blank=True)
    receipt = models.OneToOneField(
        "inventory.StockTransaction", on_delete=models.PROTECT, null=True, blank=True, related_name="count_surplus",
        help_text=_("The posted receipt of what was found over the balance."),
    )  # fmt: skip
    issue = models.OneToOneField(
        "inventory.StockTransaction", on_delete=models.PROTECT, null=True, blank=True, related_name="count_shortage",
        help_text=_("The posted issue of what was missing."),
    )  # fmt: skip
    posted_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="posted_stock_counts"
    )
    posted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = _("جرد")
        verbose_name_plural = _("الجرد")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_stock_count_number_per_company")
        ]

    def __str__(self):
        return self.number

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(f"stock_count_comp_{self.company_id}", prefix="CNT-", padding=5)
        super().save(*args, **kwargs)


class StockCountLine(NamesLots):
    count = models.ForeignKey(StockCount, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey("inventory.Product", on_delete=models.PROTECT, related_name="+")
    expected = models.DecimalField(
        _("الرصيد وقت الجرد"), max_digits=12, decimal_places=2, help_text=_("The balance when the count began.")
    )
    counted = models.DecimalField(
        _("الكمية المعدودة"), max_digits=12, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal("0"))], help_text=_("Empty: not counted, and left as it is."),
    )  # fmt: skip

    class Meta:
        verbose_name = _("بند جرد")
        verbose_name_plural = _("بنود الجرد")
        constraints = [
            models.UniqueConstraint(fields=["count", "product"], name="unique_product_per_stock_count"),
            models.CheckConstraint(condition=models.Q(counted__gte=0), name="counted_quantity_not_negative"),
        ]
