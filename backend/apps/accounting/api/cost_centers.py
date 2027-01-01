from django.db import transaction
from django.db.models.deletion import ProtectedError
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import serializers, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounting.api.cost_center_field import CostCenterField
from apps.accounting.models import CostCenter
from apps.accounting.services import cost_centers as service
from apps.core.api import lists
from apps.core.api.pagination import OptionalPagination
from apps.core.models import Company
from apps.core.models.audit import AuditLog
from apps.core.models.base import log_change
from apps.core.services.locks import lock
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember, report_branch

from .report_serializers import ReportDateRangeFilterSerializer, report_amount
from .report_views import AccountingReportAPIView

TAGS = ["Cost centers"]
ORDERING = {"code": "code", "name": "name"}


class CostCenterSerializer(serializers.ModelSerializer):
    parent = CostCenterField(required=False, allow_null=True)
    parent_name = serializers.CharField(source="parent.name", read_only=True, default=None)

    class Meta:
        model = CostCenter
        fields = ["id", "code", "name", "parent", "parent_name", "is_active"]
        validators = []

    def validate_code(self, code):
        others = CostCenter.objects.filter(company=self.context["request"].user.company_id, code=code)
        if others.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("A cost center with this code already exists.")
        return code

    def validate_parent(self, parent):
        if parent and self.instance and parent.pk in service.with_children(self.instance):
            raise serializers.ValidationError("A cost center cannot be under itself.")
        if parent and service.depth_under(parent, self.instance) > service.MOST_LEVELS:
            raise serializers.ValidationError(f"Cost centers have at most {service.MOST_LEVELS} levels.")
        return parent

    def validate_is_active(self, active):
        if not active and self.instance:
            keep_one_open(self.instance)
        return active


def keep_one_open(center):
    """While an account asks for a center there is one to choose, or its documents could not be posted at all."""
    if service.is_asked_for(center.company) and not service.has_open(center.company, without=center.pk):
        raise ValidationError("An account asks for a cost center, and this is the last open one. Change the account first.")


@extend_schema_view(
    list=extend_schema(summary="List cost centers", tags=TAGS, parameters=[lists.SEARCH_PARAMETER, lists.ordering_parameter(ORDERING)]),
    retrieve=extend_schema(summary="Read one cost center", tags=TAGS),
    create=extend_schema(summary="Add a cost center", tags=TAGS),
    partial_update=extend_schema(summary="Change a cost center", tags=TAGS),
    destroy=extend_schema(summary="Delete a cost center that nothing is charged to", tags=TAGS),
)
class CostCenterViewSet(viewsets.ModelViewSet):
    serializer_class = CostCenterSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "accounting.cost_center"
    pagination_class = OptionalPagination
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        params = self.request.query_params
        rows = CostCenter.objects.filter(company=self.request.user.company).select_related("parent")
        rows = lists.search(rows, params.get("search"), "code", "name", "parent__name")
        return lists.order(rows, params.get("ordering") or "code", ORDERING)

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)

    @transaction.atomic
    def perform_update(self, serializer):
        # One change of the tree at a time: two of them together could put two centers under each other, or close the
        # last two open ones.
        Company.objects.select_for_update(no_key=True).get(pk=self.request.user.company_id)
        # Read again, or an older copy would take back what somebody else saved while this waited.
        lock(serializer.instance)
        serializer.validate_parent(serializer.validated_data.get("parent"))
        serializer.validate_is_active(serializer.validated_data.get("is_active", True))
        serializer.save()

    @transaction.atomic
    def perform_destroy(self, center):
        Company.objects.select_for_update(no_key=True).get(pk=center.company_id)
        keep_one_open(center)
        try:
            with transaction.atomic():
                log_change(center, AuditLog.ACTION_DELETE, {"name": {"new": center.name}})
                center.delete()
        except ProtectedError as error:
            raise ValidationError("This cost center is used. Close it instead.") from error


class _SumsSerializer(serializers.Serializer):
    income = report_amount()
    expenses = report_amount()
    net = report_amount()


class _RowSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    code = serializers.CharField()
    name = serializers.CharField()
    level = serializers.IntegerField(help_text="0 for the top of the tree.")
    is_active = serializers.BooleanField()
    own = _SumsSerializer(help_text="Charged to the center itself.")
    total = _SumsSerializer(help_text="With the centers under it.")


class CostCenterReportSerializer(serializers.Serializer):
    start_date = serializers.DateField(allow_null=True)
    end_date = serializers.DateField(allow_null=True)
    rows = _RowSerializer(many=True)
    without_center = _SumsSerializer()
    total = _SumsSerializer(help_text="The same as the income statement of these days.")


class CostCenterReportAPIView(AccountingReportAPIView):
    @extend_schema(
        summary="Income and expenses by cost center", tags=["Accounting Reports"],
        parameters=[ReportDateRangeFilterSerializer], responses=CostCenterReportSerializer,
    )  # fmt: skip
    def get(self, request):
        asked = ReportDateRangeFilterSerializer(data=request.query_params)
        asked.is_valid(raise_exception=True)
        report = service.report(request.user.company, branch=report_branch(request.user), **asked.validated_data)
        return Response(CostCenterReportSerializer(report).data)
