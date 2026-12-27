from decimal import Decimal

from rest_framework import serializers

from apps.accounting.models import Account
from apps.payroll import services
from apps.payroll.models import MONTH_DAYS, PARTS, Advance, Employee, PayrollLine, PayrollRun, Repayment, Salary
from apps.users.api.branch_field import DocumentBranchMixin
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch, user_can_access_branch_id

MONEY = {"max_digits": 12, "decimal_places": 2}
ZERO, CENT = Decimal("0"), Decimal("0.01")


class MonthField(serializers.DateField):
    """A month, as any day of it. It is kept as the first one."""

    def to_internal_value(self, value):
        return super().to_internal_value(value).replace(day=1)


class AccountField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return Account.objects.filter(company=self.context["request"].user.company, is_deleted=False)


class EmployeeField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        user = self.context["request"].user
        return scope_queryset_to_user_branch(Employee.objects.filter(company=user.company), user, "branch_id")


# ---------- Employees ----------


class SalarySerializer(serializers.ModelSerializer):
    effective_from = MonthField()
    total = serializers.DecimalField(**MONEY, read_only=True)

    class Meta:
        model = Salary
        fields = ["id", "effective_from", *PARTS, "total"]
        # One row a month: writing a month again corrects it.
        validators = []


class EmployeeSerializer(DocumentBranchMixin, serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    monthly_salary = serializers.DecimalField(
        **MONEY, source="salary", read_only=True, allow_null=True, help_text="Of this month. Null: no salary yet."
    )
    owes = serializers.DecimalField(**MONEY, read_only=True, help_text="Advances that are not paid back yet.")
    salary = SalarySerializer(write_only=True, required=False, help_text="The first salary, with a new employee.")

    class Meta:
        model = Employee
        fields = [
            "id", "number", "name", "job_title", "phone", "branch", "branch_name", "hired_on", "left_on", "notes",
            "monthly_salary", "owes", "salary",
        ]  # fmt: skip
        read_only_fields = ["number"]

    def validate_branch(self, branch):
        # Unlike a document, an employee may move to another branch.
        user = self.context["request"].user
        if branch.company_id != user.company_id or not user_can_access_branch_id(user, branch.pk):
            raise serializers.ValidationError("Selected branch is outside the user's branch access.")
        return branch

    def validate(self, attrs):
        attrs = super().validate(attrs)
        hired, left = (attrs.get(f, getattr(self.instance, f, None)) for f in ("hired_on", "left_on"))
        if left and left < hired:
            raise serializers.ValidationError({"left_on": "The last day is before the first one."})
        if self.instance:
            attrs.pop("salary", None)
            services.check_leaving(self.instance, left)
        return attrs


class SalaryRowSerializer(SalarySerializer):
    is_used = serializers.BooleanField(help_text="A payroll was approved with it, so it stays.")

    class Meta(SalarySerializer.Meta):
        fields = [*SalarySerializer.Meta.fields, "is_used"]


class NameSerializer(serializers.ModelSerializer):
    """For whoever asks for an advance and may not see salaries."""

    branch_name = serializers.CharField(source="branch.name")

    class Meta:
        model = Employee
        fields = ["id", "name", "job_title", "branch_name"]


# ---------- Advances ----------


class RepaymentSerializer(serializers.ModelSerializer):
    run = serializers.UUIDField(source="line.run_id", default=None)
    run_number = serializers.CharField(source="line.run.number", default=None)
    month = serializers.DateField(source="line.run.month", default=None)
    account_name = serializers.CharField(source="account.name", default=None)

    class Meta:
        model = Repayment
        fields = ["id", "date", "amount", "run", "run_number", "month", "account_name", "journal_entry"]


class AdvanceSerializer(serializers.ModelSerializer):
    employee = EmployeeField()
    employee_name = serializers.CharField(source="employee.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    first_month = MonthField()
    repaid = serializers.DecimalField(**MONEY, read_only=True)
    balance = serializers.DecimalField(**MONEY, read_only=True, help_text="What is left. Counts from the day it is paid.")

    class Meta:
        model = Advance
        fields = [
            "id", "number", "status", "date", "employee", "employee_name", "branch_name", "amount", "instalment",
            "first_month", "reason", "repaid", "balance",
        ]  # fmt: skip
        read_only_fields = ["number", "status"]

    def validate(self, attrs):
        get = lambda name: attrs.get(name, getattr(self.instance, name, None))  # noqa: E731
        if get("instalment") > get("amount"):
            raise serializers.ValidationError({"instalment": "The instalment is more than the advance."})
        if get("first_month") < get("date").replace(day=1):
            raise serializers.ValidationError({"first_month": "The first instalment is before the advance."})
        return attrs

    def _with_branch(self, data):
        return {**data, "branch": data["employee"].branch} if "employee" in data else data

    def create(self, data):
        user = self.context["request"].user
        return Advance.objects.create(company=user.company, created_by=user, **self._with_branch(data))

    def update(self, instance, data):
        return super().update(instance, self._with_branch(data))


class _EmployeeMoneySerializer(serializers.Serializer):
    monthly_salary = serializers.DecimalField(**MONEY, source="salary", allow_null=True)
    owes = serializers.DecimalField(**MONEY, help_text="Of all paid advances, this one included.")


class AdvanceDetailSerializer(AdvanceSerializer):
    repayments = RepaymentSerializer(many=True, read_only=True)
    account_name = serializers.CharField(source="account.name", default=None, read_only=True)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None, read_only=True)
    decided_by_name = serializers.CharField(source="decided_by.full_name", default=None, read_only=True)
    paid_by_name = serializers.CharField(source="paid_by.full_name", default=None, read_only=True)
    employee_money = serializers.SerializerMethodField(help_text="Null for a user who may not see salaries.")

    class Meta(AdvanceSerializer.Meta):
        fields = [
            *AdvanceSerializer.Meta.fields, "account_name", "paid_on", "paid_by_name", "created_by_name", "decided_by_name",
            "decided_at", "decision_note", "journal_entry", "cancelled_at", "cancellation_reason", "employee_money",
            "repayments",
        ]  # fmt: skip
        read_only_fields = [
            "number", "status", "paid_on", "decided_at", "decision_note", "journal_entry", "cancelled_at",
            "cancellation_reason",
        ]  # fmt: skip

    def get_employee_money(self, advance) -> _EmployeeMoneySerializer(allow_null=True):
        if not has_erp_action_permission(self.context["request"].user, "payroll.employee.view"):
            return None
        return _EmployeeMoneySerializer(services.with_money(Employee.objects.filter(pk=advance.employee_id)).get()).data


class MoneyOutSerializer(serializers.Serializer):
    account = AccountField(help_text="Cash or bank.")
    date = serializers.DateField()


class CashRepaymentSerializer(MoneyOutSerializer):
    amount = serializers.DecimalField(**MONEY, min_value=CENT)


# ---------- Payroll ----------


class RunRowSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name")
    employees = serializers.IntegerField()
    cost = serializers.DecimalField(**MONEY, help_text="What the month costs the company, before the instalments.")
    net = serializers.DecimalField(**MONEY, help_text="What the employees get.")

    class Meta:
        model = PayrollRun
        fields = ["id", "number", "status", "month", "branch", "branch_name", "employees", "cost", "net"]


class LineSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source="employee.name")
    employee_number = serializers.CharField(source="employee.number")
    job_title = serializers.CharField(source="employee.job_title")
    salary = serializers.DecimalField(**MONEY, help_text="For a whole month.")
    owes = serializers.SerializerMethodField(help_text="Advances that can still be taken back. Drafts only.")
    warnings = serializers.SerializerMethodField(help_text="`loan_over_tenth`, `over_half`: limits of the labour law.")

    class Meta:
        model = PayrollLine
        fields = [
            "id", "employee", "employee_name", "employee_number", "job_title", *PARTS, "salary", "days", "due", "addition",
            "addition_note", "deduction", "deduction_note", "advance", "net", "owes", "warnings",
        ]  # fmt: skip

    def get_owes(self, line) -> serializers.DecimalField(**MONEY, allow_null=True):
        owed = self.context.get("owed")
        return None if owed is None else f"{sum((a.balance for a in owed[line.employee_id]), Decimal('0.00')):.2f}"

    def get_warnings(self, line) -> list[str]:
        return services.warnings(line)


class _TotalsSerializer(serializers.Serializer):
    due = serializers.DecimalField(**MONEY)
    addition = serializers.DecimalField(**MONEY)
    deduction = serializers.DecimalField(**MONEY)
    advance = serializers.DecimalField(**MONEY)
    net = serializers.DecimalField(**MONEY)


class _NameOnlySerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()


class RunSerializer(RunRowSerializer):
    lines = LineSerializer(many=True)
    totals = serializers.SerializerMethodField()
    missing = serializers.SerializerMethodField(help_text="Employees of the branch without a salary. Drafts only.")
    account_name = serializers.CharField(source="account.name", default=None)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    submitted_by_name = serializers.CharField(source="submitted_by.full_name", default=None)
    approved_by_name = serializers.CharField(source="approved_by.full_name", default=None)
    paid_by_name = serializers.CharField(source="paid_by.full_name", default=None)

    class Meta(RunRowSerializer.Meta):
        fields = [
            *RunRowSerializer.Meta.fields, "notes", "returned_note", "created_at", "created_by_name", "submitted_by_name",
            "submitted_at", "approved_by_name", "approved_at", "journal_entry", "account_name", "paid_on", "paid_by_name",
            "payment_entry", "cancelled_at", "cancellation_reason", "totals", "missing", "lines",
        ]  # fmt: skip

    def get_totals(self, run) -> _TotalsSerializer:
        return _TotalsSerializer(services.totals(run.lines)).data

    def get_missing(self, run) -> _NameOnlySerializer(many=True):
        return _NameOnlySerializer(services.missing_salaries(run) if run.status == "draft" else [], many=True).data


class StartRunSerializer(DocumentBranchMixin, serializers.Serializer):
    month = MonthField()
    notes = serializers.CharField(max_length=5000, allow_blank=True, default="")


class _LineChangeSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    days = serializers.IntegerField(min_value=0, max_value=MONTH_DAYS)
    addition = serializers.DecimalField(**MONEY, min_value=ZERO)
    addition_note = serializers.CharField(max_length=255, allow_blank=True)
    deduction = serializers.DecimalField(**MONEY, min_value=ZERO)
    deduction_note = serializers.CharField(max_length=255, allow_blank=True)
    advance = serializers.DecimalField(**MONEY, min_value=ZERO)


class WriteLinesSerializer(serializers.Serializer):
    notes = serializers.CharField(max_length=5000, allow_blank=True, required=False)
    lines = _LineChangeSerializer(many=True, help_text="Only the lines that change.")


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000, allow_blank=True, default="")


# ---------- Summary ----------


class _BranchRunSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    number = serializers.CharField()
    status = serializers.CharField()
    net = serializers.DecimalField(**MONEY)


class _BranchSerializer(serializers.Serializer):
    branch = serializers.UUIDField()
    name = serializers.CharField()
    employees = serializers.IntegerField()
    salaries = serializers.DecimalField(**MONEY)
    run = _BranchRunSerializer(allow_null=True, help_text="Null: nobody started the payroll of this month.")


class _MonthSerializer(serializers.Serializer):
    month = serializers.DateField()
    cost = serializers.DecimalField(**MONEY)
    net = serializers.DecimalField(**MONEY)


class _AdvancesLeftSerializer(serializers.Serializer):
    left = serializers.DecimalField(**MONEY)
    count = serializers.IntegerField()


class WaitingSerializer(serializers.Serializer):
    advances_to_approve = serializers.IntegerField(allow_null=True)
    advances_to_pay = serializers.IntegerField(allow_null=True)
    runs_to_approve = serializers.IntegerField(allow_null=True)
    runs_to_pay = serializers.IntegerField(allow_null=True)


class SummarySerializer(serializers.Serializer):
    as_of = serializers.DateField()
    month = serializers.DateField()
    employees = serializers.IntegerField(help_text="Who works today.")
    without_salary = serializers.IntegerField()
    salaries = serializers.DecimalField(**MONEY, help_text="What they earn in a whole month.")
    branches = _BranchSerializer(many=True)
    months = _MonthSerializer(many=True, help_text="Approved payrolls of the last 12 months.")
    advances = _AdvancesLeftSerializer()
    waiting = WaitingSerializer()
