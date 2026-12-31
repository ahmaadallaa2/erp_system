from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel


class SalesRep(BaseModel):
    """
    Who sells to a customer. A rep may be a user of the system or not. One that is on a document is closed, not deleted.
    """

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="sales_reps")
    name = models.CharField(_("الاسم"), max_length=150)
    phone = models.CharField(_("رقم الهاتف"), max_length=20, blank=True, default="")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="sales_reps"
    )
    branch = models.ForeignKey(
        "core.Branch",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="sales_reps",
        help_text=_("Empty: the rep sells for every branch."),
    )
    is_active = models.BooleanField(_("نشط"), default=True)

    class Meta:
        verbose_name = _("مندوب مبيعات")
        verbose_name_plural = _("مناديب المبيعات")
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["company", "name"], name="unique_sales_rep_name_per_company"),
            models.UniqueConstraint(
                fields=["company", "user"], condition=Q(user__isnull=False), name="one_sales_rep_per_user"
            ),
        ]

    def __str__(self):
        return self.name

    def sells_for(self, branch_id) -> bool:
        return self.branch_id is None or self.branch_id == branch_id


class SalesTarget(BaseModel):
    """What a rep should sell in a month, or what a customer should buy. The achieved part is read, not stored."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="sales_targets")
    month = models.DateField(_("الشهر"), help_text=_("The first day of the month."))
    sales_rep = models.ForeignKey(SalesRep, on_delete=models.CASCADE, null=True, blank=True, related_name="targets")
    customer = models.ForeignKey(
        "partners.Partner", on_delete=models.CASCADE, null=True, blank=True, related_name="sales_targets"
    )
    amount = models.DecimalField(
        _("قيمة المبيعات المستهدفة"),
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        validators=[MinValueValidator(Decimal("0"))],
        help_text=_("Without VAT, after discounts and returns."),
    )
    invoice_count = models.PositiveIntegerField(_("عدد الفواتير المستهدف"), default=0)

    class Meta:
        verbose_name = _("هدف مبيعات")
        verbose_name_plural = _("أهداف المبيعات")
        ordering = ["-month", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(sales_rep__isnull=False, customer__isnull=True)
                | Q(sales_rep__isnull=True, customer__isnull=False),
                name="target_of_a_rep_or_a_customer",
            ),
            models.CheckConstraint(condition=Q(month__day=1), name="target_month_is_its_first_day"),
            models.CheckConstraint(condition=Q(amount__gt=0) | Q(invoice_count__gt=0), name="target_asks_for_something"),
            models.UniqueConstraint(
                fields=["sales_rep", "month"], condition=Q(sales_rep__isnull=False), name="one_target_per_rep_and_month"
            ),
            models.UniqueConstraint(
                fields=["customer", "month"],
                condition=Q(customer__isnull=False),
                name="one_target_per_customer_and_month",
            ),
        ]
        indexes = [models.Index(fields=["company", "month"])]

    def __str__(self):
        return f"{self.sales_rep or self.customer} {self.month:%Y-%m}"

    def clean(self):
        super().clean()
        for party in (self.sales_rep, self.customer):
            if party and party.company_id != self.company_id:
                raise ValidationError(_("The target belongs to another company."))
