from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services.dashboard import dashboard_summary, role_dashboard
from apps.users.api.permissions import CanViewDashboardSummary, IsCompanyMember


def amount():
    return serializers.DecimalField(max_digits=20, decimal_places=2)


class DashboardSummarySerializer(serializers.Serializer):
    total_sales = amount()
    total_purchases = amount()
    inventory_items = serializers.IntegerField()
    inventory_quantity = amount()
    customers_receivable = amount()
    suppliers_payable = amount()
    low_stock_products = serializers.IntegerField()


class DashboardInvoiceSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    number = serializers.CharField()
    date = serializers.DateField()
    partner_name = serializers.CharField()
    status = serializers.CharField()
    total_amount = amount()


class DashboardInvoicesSectionSerializer(serializers.Serializer):
    posted_total = amount()
    month_total = amount()
    unpaid_count = serializers.IntegerField()
    unpaid_total = amount()
    overdue_count = serializers.IntegerField(help_text="Posted invoices past their due date with something to pay.")
    draft_count = serializers.IntegerField()
    latest_drafts = DashboardInvoiceSerializer(many=True)
    latest = DashboardInvoiceSerializer(many=True)


class DashboardInventorySectionSerializer(serializers.Serializer):
    items = serializers.IntegerField()
    low_stock_count = serializers.IntegerField()
    out_of_stock_count = serializers.IntegerField()


class DashboardStockTransactionsSectionSerializer(serializers.Serializer):
    draft_count = serializers.IntegerField()


class DashboardTransferRequestsSectionSerializer(serializers.Serializer):
    waiting_count = serializers.IntegerField(help_text="Requests that wait for this user's decision.")


class DashboardOwnersSectionSerializer(serializers.Serializer):
    waiting_count = serializers.IntegerField(help_text="Owners' movements and distributions that wait for approval.")


class DashboardPayrollSectionSerializer(serializers.Serializer):
    """What waits for this user. Null for a step that is not theirs."""

    advances_to_approve = serializers.IntegerField(allow_null=True)
    advances_to_pay = serializers.IntegerField(allow_null=True)
    runs_to_approve = serializers.IntegerField(allow_null=True)
    runs_to_pay = serializers.IntegerField(allow_null=True)


class DashboardPaymentsSectionSerializer(serializers.Serializer):
    draft_count = serializers.IntegerField()
    month_inbound = amount()
    month_outbound = amount()
    customers_receivable = amount()
    suppliers_payable = amount()


class DashboardSerializer(serializers.Serializer):
    as_of = serializers.DateField()
    sales = DashboardInvoicesSectionSerializer(allow_null=True)
    purchases = DashboardInvoicesSectionSerializer(allow_null=True)
    inventory = DashboardInventorySectionSerializer(allow_null=True)
    stock_transactions = DashboardStockTransactionsSectionSerializer(allow_null=True)
    transfer_requests = DashboardTransferRequestsSectionSerializer(allow_null=True)
    payments = DashboardPaymentsSectionSerializer(allow_null=True)
    owners = DashboardOwnersSectionSerializer(allow_null=True, help_text="For whoever approves them.")
    payroll = DashboardPayrollSectionSerializer(allow_null=True)


class DashboardAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember]

    @extend_schema(
        summary="Dashboard of the user",
        description=(
            "One section per area the user's roles can read; the others are null. "
            "Month figures run from the first day of the month to as_of."
        ),
        tags=["Core"],
        responses={200: DashboardSerializer},
    )
    def get(self, request):
        return Response(DashboardSerializer(role_dashboard(request.user)).data)


class DashboardSummaryAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewDashboardSummary]

    @extend_schema(
        summary="Company totals",
        description="All-time totals of posted documents, for roles that can read all of them.",
        tags=["Core"],
        responses={200: DashboardSummarySerializer},
    )
    def get(self, request):
        return Response(dashboard_summary(request.user))
