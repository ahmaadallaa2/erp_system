from uuid import UUID

from django.db import transaction
from django.db.models import Count, F, ProtectedError, Sum
from django.db.models.functions import Coalesce
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.exceptions import Conflict
from apps.core.api.pagination import DefaultPagination
from apps.core.services.clock import dashboard_today
from apps.core.services.locks import lock
from apps.notifications.services import forget
from apps.payroll import services
from apps.payroll.models import ZERO, Advance, Employee, PayrollRun
from apps.users.api.permissions import HasBranchAccess, HasERPResourcePermission, IsCompanyMember
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch

from .serializers import (
    AdvanceDetailSerializer,
    AdvanceSerializer,
    CashRepaymentSerializer,
    EmployeeSerializer,
    LineSerializer,
    MoneyOutSerializer,
    NameSerializer,
    ReasonSerializer,
    RunRowSerializer,
    RunSerializer,
    SalaryRowSerializer,
    SalarySerializer,
    StartRunSerializer,
    SummarySerializer,
    WriteLinesSerializer,
)

TAGS = ["Employees and payroll"]
STATUS = OpenApiParameter("status", str, description="One status or more, with commas.")
BRANCH = OpenApiParameter("branch", str)


class _BranchView(viewsets.GenericViewSet):
    """Records of a branch: a user without company-wide access works in their own."""

    permission_classes = [IsAuthenticated, IsCompanyMember, HasBranchAccess, HasERPResourcePermission]
    pagination_class = DefaultPagination
    model = None

    def get_queryset(self):
        rows = self.model.objects.filter(company=self.request.user.company)
        return scope_queryset_to_user_branch(rows, self.request.user, "branch_id")

    def _filtered(self, rows, *fields):
        """Filters by the ids and the statuses of the address."""
        params = self.request.query_params
        for field in fields:
            if params.get(field):
                rows = rows.filter(**{field: _uuid(field, params[field])})
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"], self.model.Status.values))
        return rows

    def _body(self, serializer_class):
        body = serializer_class(data=self.request.data, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        return body.validated_data

    def _pk(self):
        return self.get_object().pk


EMPLOYEE_ORDER = {
    "number": "number", "name": "name", "job_title": "job_title", "branch": "branch__name", "hired_on": "hired_on",
    "monthly_salary": "salary", "owes": "owes",
}  # fmt: skip


@extend_schema_view(
    list=extend_schema(
        summary="List employees",
        tags=TAGS,
        parameters=[
            OpenApiParameter("state", str, description="`working` or `left`."),
            BRANCH,
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(EMPLOYEE_ORDER),
        ],
    ),
    retrieve=extend_schema(summary="Read one employee", tags=TAGS),
    create=extend_schema(summary="Add an employee, with the first salary or without it", tags=TAGS),
    partial_update=extend_schema(summary="Change an employee", tags=TAGS),
)
class EmployeeViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, _BranchView
):
    model = Employee
    serializer_class = EmployeeSerializer
    erp_resource = "payroll.employee"
    erp_verbs = {"salaries": "view", "set_salary": "edit", "delete_salary": "edit", "payslips": "view"}
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_permissions(self):
        # The names are for whoever may ask for an advance; the check is in the action.
        return [p() for p in self.permission_classes[:3]] if self.action == "names" else super().get_permissions()

    def get_queryset(self):
        rows = super().get_queryset().select_related("branch")
        if self.action == "names":
            return rows
        rows = services.with_money(rows)
        if self.action != "list":
            return rows
        params, today = self.request.query_params, dashboard_today()
        if params.get("state") == "working":
            rows = rows.filter(services.still_working(today))
        elif params.get("state") == "left":
            rows = rows.exclude(services.still_working(today))
        rows = lists.search(self._filtered(rows, "branch"), params.get("search"), "number", "name", "job_title", "phone")
        return lists.order(rows, params.get("ordering") or "name", EMPLOYEE_ORDER)

    def perform_create(self, serializer):
        user, salary = self.request.user, serializer.validated_data.pop("salary", None)
        employee = serializer.save(company=user.company, created_by=user)
        if salary:
            services.set_salary(employee, user, **salary)
        serializer.instance = self.get_queryset().get(pk=employee.pk)

    @extend_schema(summary="Delete an employee who has no records", tags=TAGS)
    def destroy(self, request, pk=None):
        try:
            self.get_object().delete()
        except ProtectedError as exc:
            raise ValidationError("This employee has a payroll or an advance. Write the last day of work instead.") from exc
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(summary="Names only, to ask for an advance", tags=TAGS, responses=NameSerializer(many=True))
    @action(detail=False, pagination_class=None)
    def names(self, request):
        if not has_erp_action_permission(request.user, "payroll.advance.create"):
            raise PermissionDenied()
        return Response(NameSerializer(self.get_queryset().filter(services.still_working(dashboard_today())), many=True).data)

    @extend_schema(summary="The salaries of one employee, newest first", tags=TAGS, responses=SalaryRowSerializer(many=True))
    @action(detail=True, pagination_class=None)
    def salaries(self, request, pk=None):
        return self._salaries(self.get_object())

    @extend_schema(summary="Set the salary from a month on", tags=TAGS, request=SalarySerializer, responses=SalaryRowSerializer(many=True))
    @salaries.mapping.post
    def set_salary(self, request, pk=None):
        employee = self.get_object()
        services.set_salary(employee, request.user, **self._body(SalarySerializer))
        return self._salaries(employee)

    @extend_schema(summary="Delete a salary that no payroll used", tags=TAGS, responses=SalaryRowSerializer(many=True))
    @action(detail=True, methods=["delete"], url_path=r"salaries/(?P<salary>[0-9a-f-]{36})")
    def delete_salary(self, request, pk=None, salary=None):
        employee = self.get_object()
        row = employee.salaries.filter(pk=salary).first()
        if row is None:
            raise Conflict("The document has changed. Refresh the page.")
        services.delete_salary(row)
        return self._salaries(employee)

    @extend_schema(summary="The salaries this employee got, newest first", tags=TAGS)
    @action(detail=True, pagination_class=None)
    def payslips(self, request, pk=None):
        lines = self.get_object().payroll_lines.filter(run__status__in=services.DONE_RUNS).select_related("run", "employee")
        rows = [
            {"month": line.run.month, "run": line.run_id, "run_number": line.run.number, "status": line.run.status,
             **LineSerializer(line).data}
            for line in lines.order_by("-run__month")
        ]  # fmt: skip
        return Response(rows)

    def _salaries(self, employee):
        last = services.last_payroll(employee)
        rows = list(employee.salaries.all())
        for row in rows:
            row.is_used = bool(last and row.effective_from <= last)
        return Response(SalaryRowSerializer(rows, many=True).data)


ADVANCE_ORDER = {
    "number": "number", "date": "date", "employee": "employee__name", "amount": "amount", "balance": "balance",
    "instalment": "instalment",
}  # fmt: skip


@extend_schema_view(
    list=extend_schema(
        summary="List advances",
        tags=TAGS,
        parameters=[
            STATUS,
            OpenApiParameter("open", bool, description="Only paid advances with something left."),
            OpenApiParameter("employee", str),
            BRANCH,
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ADVANCE_ORDER),
        ],
    ),
    retrieve=extend_schema(summary="Read one advance with its repayments", tags=TAGS),
    create=extend_schema(summary="Ask for an advance. It waits for approval", tags=TAGS),
    partial_update=extend_schema(summary="Change an advance that waits", tags=TAGS),
    destroy=extend_schema(summary="Delete an advance that waits", tags=TAGS),
)
class AdvanceViewSet(viewsets.ModelViewSet, _BranchView):
    model = Advance
    pagination_class = DefaultPagination
    erp_resource = "payroll.advance"
    erp_verbs = {
        "approve": "approve", "reject": "approve", "cancel": "approve", "pay": "pay", "repay": "pay",
        "cancel_repayment": "approve",
    }  # fmt: skip
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_serializer_class(self):
        return AdvanceSerializer if self.action == "list" else AdvanceDetailSerializer

    def get_queryset(self):
        rows = services.with_balance(super().get_queryset().select_related("employee", "branch"))
        if self.action != "list":
            people = ("account", "created_by", "decided_by", "paid_by")
            return rows.select_related(*people).prefetch_related("repayments__line__run", "repayments__account")
        params = self.request.query_params
        rows = self._filtered(rows, "branch", "employee")
        if params.get("open") == "true":
            rows = rows.filter(status="paid", balance__gt=0)
        rows = lists.search(rows, params.get("search"), "number", "employee__name", "reason")
        return lists.order(rows, params.get("ordering") or "-date", ADVANCE_ORDER)

    def perform_create(self, serializer):
        advance = serializer.save()
        services.advance_asked(advance, self.request.user)
        serializer.instance = self.get_queryset().get(pk=advance.pk)

    @transaction.atomic
    def perform_update(self, serializer):
        _only(serializer.instance, "requested")
        serializer.save()

    @transaction.atomic
    def perform_destroy(self, instance):
        _only(instance, "requested")
        forget(instance)
        instance.delete()

    def _answer(self):
        return Response(self.get_serializer(self.get_object()).data)

    @extend_schema(summary="Approve. The money waits to be paid", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        services.decide_advance(self._pk(), request.user, approve=True, note=self._body(ReasonSerializer)["reason"])
        return self._answer()

    @extend_schema(summary="Reject, with the reason", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        services.decide_advance(self._pk(), request.user, approve=False, note=self._body(ReasonSerializer)["reason"])
        return self._answer()

    @extend_schema(summary="Pay an approved advance", tags=TAGS, request=MoneyOutSerializer)
    @action(detail=True, methods=["post"])
    def pay(self, request, pk=None):
        services.pay_advance(self._pk(), request.user, **self._body(MoneyOutSerializer))
        return self._answer()

    @extend_schema(summary="Record cash that the employee paid back", tags=TAGS, request=CashRepaymentSerializer)
    @action(detail=True, methods=["post"])
    def repay(self, request, pk=None):
        services.repay_in_cash(self._pk(), request.user, **self._body(CashRepaymentSerializer))
        return self._answer()

    @extend_schema(summary="Take back a cash repayment that was a mistake", tags=TAGS, request=None)
    @action(detail=True, methods=["post"], url_path=r"repayments/(?P<repayment>[0-9a-f-]{36})/cancel")
    def cancel_repayment(self, request, pk=None, repayment=None):
        services.cancel_repayment(self._pk(), repayment)
        return self._answer()

    @extend_schema(summary="Cancel an advance that nothing was paid back of", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        services.cancel_advance(self._pk(), request.user, self._body(ReasonSerializer)["reason"])
        return self._answer()


RUN_ORDER = {"number": "number", "month": "month", "branch": "branch__name", "cost": "cost", "net": "net", "employees": "employees"}


class PayrollRunViewSet(_BranchView):
    model = PayrollRun
    serializer_class = RunSerializer
    erp_resource = "payroll.run"
    erp_verbs = {
        "lines": "edit", "refresh": "edit", "submit": "edit", "send_back": "approve", "approve": "approve", "pay": "pay",
        "cancel_payment": "approve", "cancel": "approve", "summary": "view",
    }  # fmt: skip

    def get_queryset(self):
        return (
            super()
            .get_queryset()
            .select_related("branch", "account", "created_by", "submitted_by", "approved_by", "paid_by")
            .annotate(
                employees=Count("lines"),
                cost=Coalesce(Sum(F("lines__due") + F("lines__addition") - F("lines__deduction")), ZERO),
                net=Coalesce(Sum("lines__net"), ZERO),
            )
        )

    @extend_schema(
        summary="List payrolls",
        tags=TAGS,
        parameters=[STATUS, BRANCH, lists.ordering_parameter(RUN_ORDER)],
        responses=RunRowSerializer(many=True),
    )
    def list(self, request):
        rows = self._filtered(self.get_queryset(), "branch")
        page = self.paginate_queryset(lists.order(rows, request.query_params.get("ordering") or "-month", RUN_ORDER))
        return self.get_paginated_response(RunRowSerializer(page, many=True).data)

    @extend_schema(summary="This month and the last 12, with what waits", tags=TAGS, responses=SummarySerializer)
    @action(detail=False)
    def summary(self, request):
        return Response(SummarySerializer(services.summary(request.user)).data)

    @extend_schema(summary="Read one payroll with its employees", tags=TAGS)
    def retrieve(self, request, pk=None):
        return self._answer()

    @extend_schema(summary="Start the payroll of a branch and a month", tags=TAGS, request=StartRunSerializer, responses={201: RunSerializer})
    def create(self, request):
        self.kwargs["pk"] = services.start_run(request.user, **self._body(StartRunSerializer)).pk
        return self._answer(status.HTTP_201_CREATED)

    @extend_schema(summary="Delete a draft", tags=TAGS)
    @transaction.atomic
    def destroy(self, request, pk=None):
        run = self.get_object()
        _only(run, "draft")
        forget(run)
        PayrollRun.objects.get(pk=run.pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(summary="Change days, additions, deductions and instalments", tags=TAGS, request=WriteLinesSerializer)
    @action(detail=True, methods=["patch"])
    def lines(self, request, pk=None):
        body = self._body(WriteLinesSerializer)
        services.write_lines(self._pk(), body["lines"], body.get("notes"))
        return self._answer()

    @extend_schema(summary="Read employees, salaries and advances again", tags=TAGS, request=None)
    @action(detail=True, methods=["post"])
    def refresh(self, request, pk=None):
        services.refresh_run(self._pk())
        return self._answer()

    @extend_schema(summary="Send for approval", tags=TAGS, request=None)
    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        services.submit_run(self._pk(), request.user)
        return self._answer()

    @extend_schema(summary="Send back to be changed", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"], url_path="return")
    def send_back(self, request, pk=None):
        services.return_run(self._pk(), request.user, self._body(ReasonSerializer)["reason"])
        return self._answer()

    @extend_schema(summary="Approve: the month is an expense and the instalments are taken", tags=TAGS, request=None)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        services.approve_run(self._pk(), request.user)
        return self._answer()

    @extend_schema(summary="Pay the salaries", tags=TAGS, request=MoneyOutSerializer)
    @action(detail=True, methods=["post"])
    def pay(self, request, pk=None):
        services.pay_run(self._pk(), request.user, **self._body(MoneyOutSerializer))
        return self._answer()

    @extend_schema(summary="Take back the payment: the payroll waits to be paid again", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"], url_path="cancel-payment")
    def cancel_payment(self, request, pk=None):
        services.cancel_payment(self._pk(), self._body(ReasonSerializer)["reason"])
        return self._answer()

    @extend_schema(summary="Cancel an approved payroll that is not paid", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        services.cancel_run(self._pk(), request.user, self._body(ReasonSerializer)["reason"])
        return self._answer()

    def _answer(self, code=status.HTTP_200_OK):
        run = self.get_object()
        context = self.get_serializer_context()
        if run.status == "draft":
            context["owed"] = services.open_advances(list(run.lines.values_list("employee", flat=True)), run.month)
        return Response(RunSerializer(run, context=context).data, status=code)


def _only(document, wanted):
    if lock(document).status != wanted:
        raise Conflict("The document has changed. Refresh the page.")


def _uuid(field, value):
    try:
        return UUID(value)
    except ValueError as exc:
        raise ValidationError({field: "Not a valid id."}) from exc
