"""Employees, what they earn, the money they borrow, and the monthly payroll (ADR-0015)."""

from decimal import ROUND_HALF_UP, Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils.translation import gettext_lazy as _

from apps.core.models import BaseModel, Sequence

ZERO = Decimal("0.00")
CENT = Decimal("0.01")
MONTH_DAYS = 30
MONEY = {"max_digits": 12, "decimal_places": 2}
PART = {**MONEY, "default": ZERO, "validators": [MinValueValidator(ZERO)]}
PARTS = ("basic", "housing", "transport", "other")


def _person(related_name):
    return models.ForeignKey(
        "users.User", on_delete=models.SET_NULL, null=True, blank=True, editable=False, related_name=related_name
    )


def _entry(related_name):
    return models.OneToOneField(
        "accounting.JournalEntry", on_delete=models.PROTECT, null=True, editable=False, related_name=related_name
    )


def _money_account(related_name):
    return models.ForeignKey(
        "accounting.Account", on_delete=models.PROTECT, null=True, blank=True, related_name=related_name
    )


class _Numbered(BaseModel):
    """A record with a number of its company, given when it is saved first."""

    PREFIX = ""
    number = models.CharField(_("الرقم"), max_length=50, blank=True)

    class Meta:
        abstract = True

    def __str__(self):
        return self.number

    def save(self, *args, **kwargs):
        if not self.number:
            key = f"{self._meta.model_name}_{self.company_id}"
            self.number = Sequence.next_number(key, prefix=self.PREFIX, padding=5)
        super().save(*args, **kwargs)


class Employee(_Numbered):
    """Someone who gets a salary. Not a user: most employees never sign in."""

    PREFIX = "EMP-"
    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="employees")
    branch = models.ForeignKey("core.Branch", on_delete=models.PROTECT, related_name="employees")
    name = models.CharField(_("الاسم"), max_length=255)
    job_title = models.CharField(_("الوظيفة"), max_length=255, blank=True)
    phone = models.CharField(_("الجوال"), max_length=30, blank=True)
    hired_on = models.DateField(_("تاريخ المباشرة"))
    left_on = models.DateField(_("آخر يوم عمل"), null=True, blank=True)
    notes = models.TextField(_("ملاحظات"), blank=True)

    class Meta:
        verbose_name = _("موظف")
        verbose_name_plural = _("الموظفون")
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_employee_number"),
            models.CheckConstraint(
                condition=Q(left_on=None) | Q(left_on__gte=F("hired_on")), name="employee_leaves_after_joining"
            ),
        ]
        indexes = [models.Index(fields=["company", "branch"])]

    def __str__(self):
        return self.name


class Salary(BaseModel):
    """What an employee earns from a month on. A raise is a new row, so an old month keeps its old salary."""

    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name="salaries")
    effective_from = models.DateField(_("من شهر"), help_text=_("The first day of the month."))
    basic = models.DecimalField(_("الأساسي"), **MONEY, validators=[MinValueValidator(CENT)])
    housing = models.DecimalField(_("بدل السكن"), **PART)
    transport = models.DecimalField(_("بدل النقل"), **PART)
    other = models.DecimalField(_("بدلات أخرى"), **PART)

    class Meta:
        verbose_name = _("راتب")
        verbose_name_plural = _("الرواتب")
        ordering = ["-effective_from"]
        constraints = [
            models.UniqueConstraint(fields=["employee", "effective_from"], name="unique_salary_month_per_employee"),
            models.CheckConstraint(
                condition=Q(basic__gt=0, housing__gte=0, transport__gte=0, other__gte=0), name="salary_is_positive"
            ),
            models.CheckConstraint(condition=Q(effective_from__day=1), name="salary_starts_with_a_month"),
        ]

    @property
    def total(self):
        return sum((getattr(self, part) for part in PARTS), ZERO)


class Advance(_Numbered):
    """Money an employee borrows from the company: asked for, approved, paid, then taken from the salary by instalments."""

    PREFIX = "ADV-"

    class Status(models.TextChoices):
        REQUESTED = "requested", _("بانتظار الموافقة")
        APPROVED = "approved", _("معتمدة وتنتظر الصرف")
        REJECTED = "rejected", _("مرفوضة")
        PAID = "paid", _("مصروفة")
        CANCELLED = "cancelled", _("ملغاة")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="advances")
    branch = models.ForeignKey("core.Branch", on_delete=models.PROTECT, related_name="advances")
    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name="advances")
    date = models.DateField(_("تاريخ الطلب"))
    amount = models.DecimalField(_("المبلغ"), **MONEY, validators=[MinValueValidator(CENT)])
    instalment = models.DecimalField(_("القسط الشهري"), **MONEY, validators=[MinValueValidator(CENT)])
    first_month = models.DateField(_("أول شهر للخصم"), help_text=_("The first day of the month."))
    reason = models.CharField(_("السبب"), max_length=1000, blank=True)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.REQUESTED)
    decided_by = _person("decided_advances")
    decided_at = models.DateTimeField(null=True, editable=False)
    decision_note = models.CharField(max_length=1000, blank=True)
    account = _money_account("advances")
    paid_on = models.DateField(null=True, blank=True)
    paid_by = _person("paid_advances")
    journal_entry = _entry("advance")
    cancelled_by = _person("cancelled_advances")
    cancelled_at = models.DateTimeField(null=True, editable=False)
    cancellation_reason = models.CharField(max_length=1000, blank=True)

    class Meta:
        verbose_name = _("سلفة")
        verbose_name_plural = _("السلف")
        ordering = ["-date", "-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_advance_number"),
            models.CheckConstraint(
                condition=Q(amount__gt=0, instalment__gt=0, instalment__lte=F("amount")), name="advance_instalment_fits"
            ),
            models.CheckConstraint(
                condition=~Q(status="paid") | Q(journal_entry__isnull=False, account__isnull=False, paid_on__isnull=False),
                name="paid_advance_has_an_entry",
            ),
        ]
        indexes = [models.Index(fields=["company", "status"]), models.Index(fields=["employee", "status"])]


class PayrollRun(_Numbered):
    """The salaries of one branch for one month: written, sent for approval, approved, then paid."""

    PREFIX = "PAY-"

    class Status(models.TextChoices):
        DRAFT = "draft", _("مسودة")
        SUBMITTED = "submitted", _("بانتظار الموافقة")
        APPROVED = "approved", _("معتمد وينتظر الصرف")
        PAID = "paid", _("مصروف")
        CANCELLED = "cancelled", _("ملغي")

    company = models.ForeignKey("core.Company", on_delete=models.CASCADE, related_name="payroll_runs")
    branch = models.ForeignKey("core.Branch", on_delete=models.PROTECT, related_name="payroll_runs")
    month = models.DateField(_("الشهر"), help_text=_("The first day of the month."))
    notes = models.TextField(_("ملاحظات"), blank=True)
    status = models.CharField(_("الحالة"), max_length=20, choices=Status.choices, default=Status.DRAFT)
    returned_note = models.CharField(max_length=1000, blank=True, help_text=_("Why the approver sent it back."))
    submitted_by = _person("submitted_payrolls")
    submitted_at = models.DateTimeField(null=True, editable=False)
    approved_by = _person("approved_payrolls")
    approved_at = models.DateTimeField(null=True, editable=False)
    journal_entry = _entry("payroll_run")
    account = _money_account("payroll_runs")
    paid_on = models.DateField(null=True, blank=True)
    paid_by = _person("paid_payrolls")
    payment_entry = _entry("payroll_payment")
    cancelled_by = _person("cancelled_payrolls")
    cancelled_at = models.DateTimeField(null=True, editable=False)
    cancellation_reason = models.CharField(max_length=1000, blank=True)

    class Meta:
        verbose_name = _("مسير رواتب")
        verbose_name_plural = _("مسيرات الرواتب")
        ordering = ["-month", "branch__name"]
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="unique_payroll_number"),
            models.UniqueConstraint(
                fields=["branch", "month"], condition=~Q(status="cancelled"), name="unique_payroll_per_branch_and_month"
            ),
            models.CheckConstraint(condition=Q(month__day=1), name="payroll_month_is_a_month"),
            models.CheckConstraint(
                condition=~Q(status__in=["approved", "paid"]) | Q(journal_entry__isnull=False),
                name="approved_payroll_has_an_entry",
            ),
            models.CheckConstraint(
                condition=~Q(status="paid") | Q(payment_entry__isnull=False, account__isnull=False, paid_on__isnull=False),
                name="paid_payroll_has_a_payment",
            ),
        ]
        indexes = [models.Index(fields=["company", "status"])]


class PayrollLine(models.Model):
    """One employee in one month. The salary is a copy, so a later raise does not change a month that is over."""

    run = models.ForeignKey(PayrollRun, on_delete=models.CASCADE, related_name="lines")
    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name="payroll_lines")
    basic = models.DecimalField(**PART)
    housing = models.DecimalField(**PART)
    transport = models.DecimalField(**PART)
    other = models.DecimalField(**PART)
    days = models.PositiveSmallIntegerField(_("أيام العمل"), default=MONTH_DAYS, validators=[MaxValueValidator(MONTH_DAYS)])
    addition = models.DecimalField(_("إضافات"), **PART)
    addition_note = models.CharField(max_length=255, blank=True)
    deduction = models.DecimalField(_("خصومات"), **PART)
    deduction_note = models.CharField(max_length=255, blank=True)
    advance = models.DecimalField(_("أقساط السلف"), **PART)
    due = models.DecimalField(_("الراتب المستحق"), **PART, editable=False, help_text=_("The salary for the days worked."))
    net = models.DecimalField(_("الصافي"), **PART, editable=False)

    class Meta:
        verbose_name = _("راتب موظف")
        verbose_name_plural = _("رواتب الموظفين")
        ordering = ["employee__name"]
        constraints = [
            models.UniqueConstraint(fields=["run", "employee"], name="unique_employee_per_payroll"),
            models.CheckConstraint(
                condition=Q(
                    days__lte=MONTH_DAYS, due__gte=0, addition__gte=0, deduction__gte=0, advance__gte=0, net__gte=0,
                    net=F("due") + F("addition") - F("deduction") - F("advance"),
                ),
                name="payroll_line_adds_up",
            ),
        ]  # fmt: skip

    @property
    def salary(self):
        return sum((getattr(self, part) for part in PARTS), ZERO)

    def work_out(self):
        """Fills `due` and `net` from the rest. A month counts as 30 days."""
        self.due = (self.salary * self.days / MONTH_DAYS).quantize(CENT, ROUND_HALF_UP)
        self.net = self.due + self.addition - self.deduction - self.advance
        return self


class Repayment(BaseModel):
    """Part of an advance that came back: an instalment from a salary, or cash."""

    advance = models.ForeignKey(Advance, on_delete=models.CASCADE, related_name="repayments")
    amount = models.DecimalField(_("المبلغ"), **MONEY, validators=[MinValueValidator(CENT)])
    date = models.DateField(_("التاريخ"))
    line = models.ForeignKey(PayrollLine, on_delete=models.PROTECT, null=True, related_name="repayments")
    account = _money_account("advance_repayments")
    journal_entry = _entry("advance_repayment")

    class Meta:
        verbose_name = _("سداد سلفة")
        verbose_name_plural = _("سداد السلف")
        ordering = ["date", "created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="repayment_is_positive"),
            models.CheckConstraint(
                condition=Q(line__isnull=False, account=None, journal_entry=None)
                | Q(line=None, account__isnull=False, journal_entry__isnull=False),
                name="repayment_is_a_salary_or_cash",
            ),
        ]
