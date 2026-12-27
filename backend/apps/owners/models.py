"""The people who own the company: their shares, what they paid in and took out, and how profit is divided (ADR-0014)."""

from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, Sequence

ZERO = Decimal("0.00")
MONEY = {"max_digits": 12, "decimal_places": 2}
PERCENT = {"max_digits": 7, "decimal_places": 4, "validators": [MinValueValidator(0), MaxValueValidator(100)]}


def _person(related_name):
    return models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, editable=False, related_name=related_name
    )


def _entry(related_name):
    return models.OneToOneField(
        "accounting.JournalEntry", on_delete=models.PROTECT, null=True, editable=False, related_name=related_name
    )


class Owner(BaseModel):
    """One partner of the company. Not a `partners.Partner`: that is a customer or a supplier."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="owners")
    name = models.CharField(_("الاسم"), max_length=255)
    phone = models.CharField(_("الجوال"), max_length=30, blank=True)
    agreed_capital = models.DecimalField(
        _("رأس المال المتفق عليه"), **MONEY, default=ZERO, help_text=_("What this owner agreed to pay in.")
    )
    opening_capital = models.DecimalField(
        _("مدفوع قبل النظام"),
        **MONEY,
        default=ZERO,
        help_text=_("Capital that is already in the books. It makes no entry."),
    )
    notes = models.TextField(_("ملاحظات"), blank=True)

    class Meta:
        verbose_name = _("شريك")
        verbose_name_plural = _("الشركاء")
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["company", "name"], name="unique_owner_name_per_company"),
            models.CheckConstraint(
                condition=Q(opening_capital__gte=0, agreed_capital__gte=models.F("opening_capital")),
                name="owner_agreed_covers_opening_capital",
            ),
        ]

    def __str__(self):
        return self.name


class ShareTable(BaseModel):
    """Who holds how much from a day on. It holds until the next one starts, so old profit keeps its old shares."""

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="share_tables")
    effective_from = models.DateField(_("ساري من"))
    notes = models.TextField(_("ملاحظات"), blank=True)

    class Meta:
        verbose_name = _("توزيع الحصص")
        verbose_name_plural = _("توزيعات الحصص")
        ordering = ["-effective_from"]
        constraints = [
            models.UniqueConstraint(fields=["company", "effective_from"], name="unique_share_table_day_per_company"),
        ]

    def __str__(self):
        return str(self.effective_from)


class Share(models.Model):
    """The two percentages may differ: an owner who also runs the company often gets more of the profit."""

    table = models.ForeignKey(ShareTable, on_delete=models.CASCADE, related_name="shares")
    owner = models.ForeignKey(Owner, on_delete=models.PROTECT, related_name="shares")
    ownership = models.DecimalField(_("نسبة الملكية"), **PERCENT)
    profit = models.DecimalField(_("نسبة الربح"), **PERCENT)

    class Meta:
        verbose_name = _("حصة")
        verbose_name_plural = _("الحصص")
        ordering = ["-ownership", "owner__name"]
        constraints = [
            models.UniqueConstraint(fields=["table", "owner"], name="unique_owner_per_share_table"),
            models.CheckConstraint(
                condition=Q(ownership__gte=0, ownership__lte=100, profit__gte=0, profit__lte=100),
                name="share_is_a_percentage",
            ),
        ]


class Movement(BaseModel):
    """Money between the company and one owner. A draft waits for approval; approving posts it."""

    class Kind(models.TextChoices):
        CAPITAL_IN = "capital_in", _("دفع رأس مال")
        CAPITAL_OUT = "capital_out", _("رد رأس مال")
        DEPOSIT = "deposit", _("إيداع في الحساب الجاري")
        WITHDRAWAL = "withdrawal", _("سحب من الحساب الجاري")

    class Status(models.TextChoices):
        DRAFT = "draft", _("بانتظار الموافقة")
        POSTED = "posted", _("مرحّل")
        CANCELLED = "cancelled", _("ملغي")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="owner_movements")
    owner = models.ForeignKey(Owner, on_delete=models.PROTECT, related_name="movements")
    number = models.CharField(_("الرقم"), max_length=50, blank=True)
    kind = models.CharField(_("النوع"), max_length=20, choices=Kind.choices)
    date = models.DateField(_("التاريخ"))
    amount = models.DecimalField(_("المبلغ"), **MONEY, validators=[MinValueValidator(Decimal("0.01"))])
    account = models.ForeignKey(
        "accounting.Account", on_delete=models.PROTECT, related_name="owner_movements", help_text=_("Cash or bank.")
    )
    notes = models.TextField(_("البيان"), blank=True)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.DRAFT)
    journal_entry = _entry("owner_movement")
    posted_by = _person("posted_owner_movements")
    posted_at = models.DateTimeField(null=True, editable=False)
    cancelled_by = _person("cancelled_owner_movements")
    cancelled_at = models.DateTimeField(null=True, editable=False)
    cancellation_reason = models.CharField(max_length=1000, blank=True)

    class Meta:
        verbose_name = _("حركة شريك")
        verbose_name_plural = _("حركات الشركاء")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_owner_movement_number"),
            models.CheckConstraint(condition=Q(amount__gt=0), name="owner_movement_amount_is_positive"),
            models.CheckConstraint(
                condition=Q(status="draft", journal_entry=None) | ~Q(status="draft") & Q(journal_entry__isnull=False),
                name="owner_movement_has_an_entry_once_posted",
            ),
        ]
        indexes = [models.Index(fields=["company", "status"]), models.Index(fields=["owner", "date"])]

    def __str__(self):
        return self.number

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(f"owner_movement_{self.company_id}", prefix="OWN-", padding=5)
        super().save(*args, **kwargs)


class Distribution(BaseModel):
    """A decision to divide profit. Approving credits every owner's current account; paying is a withdrawal from it."""

    class Status(models.TextChoices):
        DRAFT = "draft", _("بانتظار الموافقة")
        APPROVED = "approved", _("معتمد")
        CANCELLED = "cancelled", _("ملغي")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="profit_distributions")
    number = models.CharField(_("الرقم"), max_length=50, blank=True)
    date = models.DateField(_("التاريخ"), help_text=_("The day of the entry."))
    period_start = models.DateField(_("من"))
    period_end = models.DateField(_("إلى"))
    shares = models.ForeignKey(ShareTable, on_delete=models.PROTECT, related_name="distributions")
    net_profit = models.DecimalField(
        _("صافي ربح الفترة"), **MONEY, help_text=_("As it was when the draft was written, or approved.")
    )
    amount = models.DecimalField(_("المبلغ الموزع"), **MONEY, validators=[MinValueValidator(Decimal("0.01"))])
    notes = models.TextField(_("ملاحظات"), blank=True)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.DRAFT)
    journal_entry = _entry("profit_distribution")
    approved_by = _person("approved_distributions")
    approved_at = models.DateTimeField(null=True, editable=False)
    cancelled_by = _person("cancelled_distributions")
    cancelled_at = models.DateTimeField(null=True, editable=False)
    cancellation_reason = models.CharField(max_length=1000, blank=True)

    class Meta:
        verbose_name = _("توزيع أرباح")
        verbose_name_plural = _("توزيعات الأرباح")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_distribution_number"),
            models.CheckConstraint(
                condition=Q(amount__gt=0, period_end__gte=models.F("period_start")), name="distribution_makes_sense"
            ),
            models.CheckConstraint(
                condition=Q(status="draft", journal_entry=None) | ~Q(status="draft") & Q(journal_entry__isnull=False),
                name="distribution_has_an_entry_once_approved",
            ),
        ]
        indexes = [models.Index(fields=["company", "status"])]

    def __str__(self):
        return self.number

    def save(self, *args, **kwargs):
        if not self.number:
            self.number = Sequence.next_number(f"distribution_{self.company_id}", prefix="DIV-", padding=5)
        super().save(*args, **kwargs)


class DistributionLine(models.Model):
    """The part of one owner, with the percentage it was made of."""

    distribution = models.ForeignKey(Distribution, on_delete=models.CASCADE, related_name="lines")
    owner = models.ForeignKey(Owner, on_delete=models.PROTECT, related_name="distribution_lines")
    percent = models.DecimalField(**PERCENT)
    amount = models.DecimalField(_("المبلغ"), **MONEY)

    class Meta:
        verbose_name = _("نصيب شريك")
        verbose_name_plural = _("أنصبة الشركاء")
        ordering = ["-amount", "owner__name"]
        constraints = [
            models.UniqueConstraint(fields=["distribution", "owner"], name="unique_owner_per_distribution"),
            models.CheckConstraint(condition=Q(amount__gte=0), name="distribution_line_is_not_negative"),
        ]
