from django.db import transaction
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounting.api.cost_center_field import CostCenterMixin
from apps.accounting.models import Expense
from apps.accounting.services import expenses as service
from apps.core.api import lists
from apps.core.api.pagination import DefaultPagination
from apps.core.services.locks import lock
from apps.users.api.branch_field import DocumentBranchMixin
from apps.users.api.permissions import HasBranchAccess, HasERPResourcePermission, IsCompanyMember
from apps.users.roles import scope_queryset_to_user_branch

TAGS = ["Expenses"]
ORDERING = {"number": "number", "date": "date", "amount": "amount", "account": "account__name"}


class ExpenseSerializer(CostCenterMixin, DocumentBranchMixin, serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    account_name = serializers.CharField(source="account.name", read_only=True)
    paid_from_name = serializers.CharField(source="paid_from.name", read_only=True)

    class Meta:
        model = Expense
        fields = [
            "id", "number", "date", "status", "branch", "branch_name", "account", "account_name", "paid_from",
            "paid_from_name", "amount", "has_vat", "tax_amount", "payee", "reference", "notes", "cost_center", "cost_center_name", "journal_entry", "posted_at", "cancelled_at",
            "cancellation_reason",
        ]  # fmt: skip
        read_only_fields = ["number", "status", "tax_amount", "journal_entry", "posted_at", "cancelled_at", "cancellation_reason"]

    def create(self, validated_data):
        return super().create({**validated_data, "company": self.context["request"].user.company})


class CancelSerializer(serializers.Serializer):
    cancellation_reason = serializers.CharField(required=False, allow_blank=True, default="", max_length=1000)


@extend_schema_view(
    list=extend_schema(
        summary="List expenses",
        tags=TAGS,
        parameters=[
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ORDERING),
            OpenApiParameter("status", str, description="One status or more, with commas."),
            OpenApiParameter("account", OpenApiTypes.UUID),
            OpenApiParameter("branch", OpenApiTypes.UUID),
            OpenApiParameter("date_from", OpenApiTypes.DATE),
            OpenApiParameter("date_to", OpenApiTypes.DATE),
        ],
    ),
    retrieve=extend_schema(summary="Read one expense", tags=TAGS),
    create=extend_schema(summary="Create a draft expense", tags=TAGS),
    partial_update=extend_schema(summary="Change a draft expense", tags=TAGS),
    destroy=extend_schema(summary="Delete a draft expense", tags=TAGS),
)
class ExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = ExpenseSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasBranchAccess, HasERPResourcePermission]
    pagination_class = DefaultPagination
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    erp_resource = "accounting.expense"
    erp_verbs = {"post_expense": "post", "cancel": "cancel"}

    def get_queryset(self):
        user, params = self.request.user, self.request.query_params
        rows = Expense.objects.filter(company=user.company, is_deleted=False)
        rows = scope_queryset_to_user_branch(rows, user, "branch_id").select_related("branch", "account", "paid_from", "cost_center")
        if self.action != "list":
            return rows
        filters = _FilterSerializer(data=params)
        filters.is_valid(raise_exception=True)
        for name, lookup in (("date_from", "date__gte"), ("date_to", "date__lte"), ("account",) * 2, ("branch",) * 2):
            if name in filters.validated_data:
                rows = rows.filter(**{lookup: filters.validated_data[name]})
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"]))
        rows = lists.search(rows, params.get("search"), "number", "payee", "reference", "account__name")
        return lists.order(rows, params.get("ordering") or "-date", ORDERING)

    @transaction.atomic
    def perform_update(self, serializer):
        self._only_draft(serializer.instance)
        serializer.save()

    @transaction.atomic
    def perform_destroy(self, instance):
        self._only_draft(instance)
        instance.delete()

    @extend_schema(summary="Post: the money leaves the account", tags=TAGS, request=None)
    @action(detail=True, methods=["post"], url_path="post")
    def post_expense(self, request, pk=None):
        service.post(self.get_object().pk, request.user)
        return Response(self.get_serializer(self.get_object()).data)

    @extend_schema(summary="Cancel a posted expense", tags=TAGS, request=CancelSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        reason = CancelSerializer(data=request.data)
        reason.is_valid(raise_exception=True)
        service.cancel(self.get_object().pk, request.user, reason.validated_data["cancellation_reason"])
        return Response(self.get_serializer(self.get_object()).data)

    @staticmethod
    def _only_draft(expense):
        if lock(expense).status != "draft":
            raise ValidationError("Only draft expenses can be changed or deleted.")


class _FilterSerializer(serializers.Serializer):
    account = serializers.UUIDField(required=False)
    branch = serializers.UUIDField(required=False)
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)
