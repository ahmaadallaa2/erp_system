from decimal import Decimal

from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from apps.accounting.models.cost_center import HasCostCenter
from apps.core.models import Sequence, SoftDeleteModel
from apps.core.models.pricing import cents


class Expense(HasCostCenter, SoftDeleteModel):
    """Money a branch spends on something other than goods: rent, salaries, electricity."""

    class Status(models.TextChoices):
        DRAFT = "draft", _("مسودة")
        POSTED = "posted", _("مرحّل")
        CANCELLED = "cancelled", _("ملغي")

    company = models.ForeignKey(
        "core.Company", on_delete=models.RESTRICT, related_name="expenses", verbose_name=_("الشركة")
    )
    branch = models.ForeignKey(
        "core.Branch", on_delete=models.RESTRICT, related_name="expenses", verbose_name=_("الفرع")
    )
    number = models.CharField(_("رقم المصروف"), max_length=50, blank=True)
    date = models.DateField(_("التاريخ"), default=timezone.localdate)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.DRAFT)
    account = models.ForeignKey(
        "accounting.Account", on_delete=models.RESTRICT, related_name="expenses", verbose_name=_("حساب المصروف")
    )
    paid_from = models.ForeignKey(
        "accounting.Account",
        on_delete=models.RESTRICT,
        related_name="expenses_paid",
        verbose_name=_("مدفوع من"),
    )
    amount = models.DecimalField(
        _("المبلغ"), max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    tax_amount = models.DecimalField(
        _("ضريبة القيمة المضافة"),
        max_digits=12,
        decimal_places=2,
        default=Decimal("0.00"),
        editable=False,
        help_text=_("Part of the amount: what the company gets back."),
    )
    has_vat = models.BooleanField(
        _("يشمل ضريبة"), default=False, help_text=_("The amount on the receipt includes VAT.")
    )
    payee = models.CharField(_("المستفيد"), max_length=255, blank=True)
    reference = models.CharField(_("المرجع"), max_length=100, blank=True)
    notes = models.TextField(_("البيان"), blank=True)
    journal_entry = models.OneToOneField(
        "accounting.JournalEntry", on_delete=models.SET_NULL, null=True, blank=True, related_name="expense"
    )
    posted_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="posted_expenses"
    )
    posted_at = models.DateTimeField(null=True, blank=True)
    cancelled_by = models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="cancelled_expenses"
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.TextField(blank=True)

    class Meta:
        verbose_name = _("مصروف")
        verbose_name_plural = _("المصروفات")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["branch", "number"],
                condition=Q(is_deleted=False),
                name="unique_expense_number_per_branch",
            ),
            models.CheckConstraint(condition=Q(amount__gt=0), name="expense_amount_is_positive"),
        ]
        indexes = [models.Index(fields=["company", "date"]), models.Index(fields=["company", "status"])]

    def __str__(self):
        return f"{self.number} - {self.amount}"

    def clean(self):
        super().clean()
        if self.branch_id and self.branch.company_id != self.company_id:
            raise ValidationError({"branch": _("الفرع لا يتبع نفس الشركة.")})
        for field, kind, message in (
            ("account", "expense", "Choose an expense account that can be posted to."),
            ("paid_from", "asset", "Choose a cash or bank account that can be posted to."),
        ):
            account = getattr(self, field) if getattr(self, f"{field}_id") else None
            if account is None:
                continue
            usable = account.is_postable and account.is_active and not account.allow_reconciliation
            if account.company_id != self.company_id or account.account_type != kind or not usable:
                raise ValidationError({field: message})

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(f"expense_branch_{self.branch_id}", prefix="EXP-", padding=5)
        if self.status == self.Status.DRAFT:
            taxed = self.has_vat and self.company.vat_registered
            rate = self.company.vat_rate if taxed else Decimal("0")
            self.tax_amount = cents(self.amount * rate / (100 + rate))
        self.full_clean()
        super().save(*args, **kwargs)
