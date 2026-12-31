from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services.dashboard import dashboard_today
from apps.partners.services.statement import SIDES, ageing
from apps.users.api.permissions import HasERPActionPermission, IsCompanyMember, report_branch
from apps.users.roles import has_erp_action_permission


class CanReadStatements(HasERPActionPermission):
    action = "partners.statement.view"


def sees_supplier_figures(user) -> bool:
    """What the company owes a supplier is the price of what it bought: it is for whoever reads purchase invoices."""
    return has_erp_action_permission(user, "purchases.invoice.view")


def _money(**options):
    return serializers.DecimalField(max_digits=20, decimal_places=2, **options)


class PeriodSerializer(serializers.Serializer):
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)

    def validate(self, attrs):
        if attrs.get("date_from") and attrs.get("date_to") and attrs["date_from"] > attrs["date_to"]:
            raise serializers.ValidationError({"date_to": "The period ends before it starts."})
        return attrs


class _SourceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["sales_invoice", "purchase_invoice", "payment", "invoice_return"])
    id = serializers.UUIDField()


class _RowSerializer(serializers.Serializer):
    date = serializers.DateField()
    entry = serializers.UUIDField()
    reference = serializers.CharField()
    source = _SourceSerializer(allow_null=True)
    description = serializers.CharField()
    debit = _money()
    credit = _money()
    balance = _money()


class StatementSerializer(serializers.Serializer):
    sales_only = serializers.BooleanField(help_text="The user does not read purchases, so what was bought is left out.")
    branch_only = serializers.BooleanField(help_text="The user reads one branch, so this is not the whole balance.")
    opening = _money()
    debit = _money()
    credit = _money()
    closing = _money(help_text="Owed by a customer, or owed to a supplier.")
    rows = _RowSerializer(many=True)


class _AgesSerializer(serializers.Serializer):
    not_due = _money()
    d30 = _money(help_text="Late by 1 to 30 days.")
    d60 = _money()
    d90 = _money()
    older = _money()
    total = _money()
    unallocated = _money(help_text="Payments that no invoice has used yet.")


class _AgeingRowSerializer(_AgesSerializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    code = serializers.CharField()
    phone = serializers.CharField()


class AgeingSerializer(serializers.Serializer):
    as_of = serializers.DateField()
    rows = _AgeingRowSerializer(many=True)
    totals = _AgesSerializer()


class AgeingAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanReadStatements]

    @extend_schema(
        summary="Unpaid invoices by partner and age",
        tags=["Partners"],
        parameters=[OpenApiParameter("side", str, enum=list(SIDES), required=True)],
        responses=AgeingSerializer,
    )
    def get(self, request):
        side = serializers.ChoiceField(choices=list(SIDES)).run_validation(request.query_params.get("side"))
        if side == "supplier" and not sees_supplier_figures(request.user):
            raise PermissionDenied()
        today = dashboard_today()
        report = ageing(request.user.company, side, today, report_branch(request.user))
        return Response(AgeingSerializer({"as_of": today, **report}).data)
