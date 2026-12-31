from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models.company import Branch
from apps.core.services import analytics
from apps.core.services.dashboard import dashboard_today
from apps.users.api.permissions import (
    CanViewAccountingReports,
    CanViewStockBalances,
    HasERPActionPermission,
    IsCompanyMember,
    report_branch,
)
from apps.users.roles import user_can_access_branch_id

MAX_MONTHS = 60
MAX_DAYS = 400
FIRST_YEAR, LAST_YEAR = 2000, 2100


class CanViewSalesInvoices(HasERPActionPermission):
    action = "sales.invoice.view"


class CanViewPurchaseInvoices(HasERPActionPermission):
    action = "purchases.invoice.view"


def amount(**options):
    return serializers.DecimalField(max_digits=20, decimal_places=2, **options)


def percent():
    return serializers.DecimalField(max_digits=20, decimal_places=1, allow_null=True)


# --- Parameters --------------------------------------------------------------


class DashboardFilterSerializer(serializers.Serializer):
    start_date = serializers.DateField(
        required=False, help_text="Default: the first day of the month eleven months before `end_date`."
    )
    end_date = serializers.DateField(required=False, help_text="Default: today.")
    branch = serializers.UUIDField(
        required=False, help_text="One branch the user may see. Default: all of them. Another branch returns 403."
    )

    def validate(self, attrs):
        end = attrs.setdefault("end_date", self.context["today"])
        if not FIRST_YEAR <= end.year < LAST_YEAR:
            raise serializers.ValidationError({"end_date": "The date is out of range."})
        start = attrs.setdefault("start_date", analytics.default_start(end))
        if start > end:
            raise serializers.ValidationError(
                {"end_date": "End date must be greater than or equal to start date."}
            )
        if start.year < FIRST_YEAR or (end.year - start.year) * 12 + end.month - start.month >= MAX_MONTHS:
            raise serializers.ValidationError({"start_date": f"Choose a period of at most {MAX_MONTHS} months."})
        return attrs


def read_scope(request):
    """The period and the branch to report on. A branch only narrows what the user may see."""
    user = request.user
    today = dashboard_today()
    filters = DashboardFilterSerializer(data=request.query_params, context={"today": today})
    filters.is_valid(raise_exception=True)
    chosen = filters.validated_data.get("branch")

    branch = report_branch(user)
    if chosen:
        branch = Branch.objects.filter(pk=chosen, company=user.company).first()
        # The same answer for an unknown branch, so nobody can find out which ones exist.
        if branch is None or not user_can_access_branch_id(user, branch.pk):
            raise PermissionDenied("User does not have access to this branch.")
    return analytics.Scope(
        user=user,
        branch=branch,
        start=filters.validated_data["start_date"],
        end=filters.validated_data["end_date"],
        today=today,
    )


# --- Replies -----------------------------------------------------------------


class FigureSerializer(serializers.Serializer):
    """`previous` is null when the period before has no documents; `change_percent` also when it cannot be a percentage."""

    value = amount(allow_null=True)
    previous = amount(allow_null=True)
    change_percent = percent()


class CountFigureSerializer(serializers.Serializer):
    value = serializers.IntegerField()
    previous = serializers.IntegerField(allow_null=True)
    change_percent = percent()


class SharedFigureSerializer(FigureSerializer):
    share = percent()


class MonthSerializer(serializers.Serializer):
    month = serializers.DateField(help_text="First day of the month.")
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    partial = serializers.BooleanField(help_text="The period does not cover the whole month, or it is not over yet.")


class InvoiceMonthSerializer(MonthSerializer):
    total = amount()
    count = serializers.IntegerField()


class SalesMonthSerializer(InvoiceMonthSerializer):
    year_earlier = amount(
        allow_null=True, help_text="The same days a year earlier. Null before the first posted invoice."
    )


class NetProfitMonthSerializer(MonthSerializer):
    net_profit = amount()


class ProfitMonthSerializer(NetProfitMonthSerializer):
    revenue = amount()
    cost_of_goods = amount()
    expenses = amount()


class CashMonthSerializer(MonthSerializer):
    money_in = amount()
    money_out = amount()
    net = amount()


class StockMonthSerializer(MonthSerializer):
    quantity_in = amount()
    quantity_out = amount()


class ShareRowSerializer(serializers.Serializer):
    id = serializers.UUIDField(allow_null=True)
    name = serializers.CharField(allow_null=True)
    total = amount()
    share = percent()


class PartnerRowSerializer(ShareRowSerializer):
    count = serializers.IntegerField()


class ProductSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    sku = serializers.CharField(allow_blank=True, allow_null=True)
    unit = serializers.CharField(allow_null=True)
    quantity = amount()


class ProductRowSerializer(ProductSerializer):
    total = amount()
    share = percent()


class LowStockRowSerializer(ProductSerializer):
    id = serializers.UUIDField(source="product_id")
    warehouse_id = serializers.UUIDField()
    warehouse_name = serializers.CharField()
    reorder_point = amount()


class NotSoldRowSerializer(ProductSerializer):
    value = amount(allow_null=True, help_text="Null without `inventory.cost.view`.")
    last_sale = serializers.DateField(allow_null=True)


class LowStockSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    products = LowStockRowSerializer(many=True)


class NotSoldSerializer(serializers.Serializer):
    days = serializers.IntegerField()
    since = serializers.DateField()
    count = serializers.IntegerField()
    value = amount(allow_null=True, help_text="Null without `inventory.cost.view`.")
    products = NotSoldRowSerializer(many=True)


class AgeSerializer(serializers.Serializer):
    age = serializers.ChoiceField(choices=[name for name, _, _ in analytics.AGE_BUCKETS])
    total = amount()
    count = serializers.IntegerField()
    share = percent()


class AgesSerializer(serializers.Serializer):
    total = amount()
    unallocated_payments = amount(allow_null=True)
    ages = AgeSerializer(many=True)


class InvoiceTotalsSerializer(serializers.Serializer):
    total = FigureSerializer()
    count = CountFigureSerializer()
    average = FigureSerializer()
    unpaid = amount(help_text="Left to pay on all posted invoices today, not only those of the period.")
    monthly = InvoiceMonthSerializer(many=True)


class CashSerializer(serializers.Serializer):
    money_in = FigureSerializer()
    money_out = FigureSerializer()
    net = FigureSerializer()
    monthly = CashMonthSerializer(many=True)


class ProfitSerializer(serializers.Serializer):
    revenue = FigureSerializer()
    cost_of_goods = FigureSerializer()
    expenses = FigureSerializer()
    net_profit = FigureSerializer()
    monthly = ProfitMonthSerializer(many=True)


class NetProfitSerializer(serializers.Serializer):
    net_profit = FigureSerializer()
    monthly = NetProfitMonthSerializer(many=True)


class InventoryFiguresSerializer(serializers.Serializer):
    value = amount(allow_null=True, help_text="Null without `inventory.cost.view`.")
    items = serializers.IntegerField()
    low_stock_count = serializers.IntegerField()


class DashboardViewSerializer(serializers.Serializer):
    as_of = serializers.DateField()
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    previous_start_date = serializers.DateField()
    previous_end_date = serializers.DateField()
    branch = serializers.UUIDField(allow_null=True)
    notes = serializers.ListField(child=serializers.CharField(), help_text="Codes of limits to show with the figures.")


class OverviewSerializer(DashboardViewSerializer):
    sales = InvoiceTotalsSerializer(allow_null=True)
    purchases = InvoiceTotalsSerializer(allow_null=True)
    profit = NetProfitSerializer(allow_null=True)
    cash = CashSerializer(allow_null=True)
    inventory = InventoryFiguresSerializer(allow_null=True)


class SalesDashboardSerializer(DashboardViewSerializer):
    revenue = FigureSerializer()
    invoice_count = CountFigureSerializer()
    average_invoice = FigureSerializer()
    unpaid = amount()
    monthly = SalesMonthSerializer(many=True)
    top_customers = PartnerRowSerializer(many=True)
    top_products = ProductRowSerializer(many=True)
    categories = ShareRowSerializer(many=True)
    branches = ShareRowSerializer(many=True)


class DaySerializer(serializers.Serializer):
    date = serializers.DateField()
    total = amount()
    count = serializers.IntegerField()


class DaysSerializer(DashboardViewSerializer):
    measure = serializers.ChoiceField(choices=["sales", "purchases"])
    total = amount()
    active_days = serializers.IntegerField(help_text="Days with a posted invoice.")
    average = amount(allow_null=True, help_text="Over the active days.")
    best = DaySerializer(allow_null=True)
    days = DaySerializer(many=True, help_text="Every day of the period, in order.")


class PurchasesDashboardSerializer(DashboardViewSerializer):
    total = FigureSerializer()
    invoice_count = CountFigureSerializer()
    average_invoice = FigureSerializer()
    unpaid = amount()
    monthly = InvoiceMonthSerializer(many=True)
    shipping = SharedFigureSerializer()
    clearance = SharedFigureSerializer()
    top_suppliers = PartnerRowSerializer(many=True)
    top_products = ProductRowSerializer(many=True)


class InventoryDashboardSerializer(DashboardViewSerializer):
    value = amount(allow_null=True, help_text="Null without `inventory.cost.view`.")
    items = serializers.IntegerField()
    warehouses = ShareRowSerializer(many=True, allow_null=True)
    categories = ShareRowSerializer(many=True, allow_null=True)
    low_stock = LowStockSerializer()
    monthly = StockMonthSerializer(many=True, allow_null=True)
    not_sold = NotSoldSerializer(allow_null=True)


class FinanceDashboardSerializer(DashboardViewSerializer):
    profit = ProfitSerializer()
    cash = CashSerializer(allow_null=True)
    receivables = AgesSerializer(allow_null=True)
    payables = AgesSerializer(allow_null=True)


# --- Views -------------------------------------------------------------------


class DashboardView(APIView):
    """One view of the dashboard: read the scope, build the figures, print them."""

    permission_classes = [IsAuthenticated, IsCompanyMember]
    response_class = None
    build = None

    def get(self, request):
        scope = read_scope(request)
        previous_start, previous_end = scope.previous
        data = {
            "as_of": scope.today,
            "start_date": scope.start,
            "end_date": scope.end,
            "previous_start_date": previous_start,
            "previous_end_date": previous_end,
            "branch": scope.branch and scope.branch.pk,
            **self.build(scope),
        }
        return Response(self.response_class(data).data)


def _schema(summary, response, description=None):
    return extend_schema(
        summary=summary, description=description, tags=["Core"], parameters=[DashboardFilterSerializer], responses={200: response}
    )


class OverviewDashboardAPIView(DashboardView):
    response_class = OverviewSerializer
    build = staticmethod(analytics.overview_dashboard)

    @_schema("Dashboard: overview", OverviewSerializer, "A part the user's roles may not read is null.")
    def get(self, request):
        return super().get(request)


class SalesDashboardAPIView(DashboardView):
    permission_classes = [*DashboardView.permission_classes, CanViewSalesInvoices]
    response_class = SalesDashboardSerializer
    build = staticmethod(analytics.sales_dashboard)

    @_schema("Dashboard: sales", SalesDashboardSerializer)
    def get(self, request):
        return super().get(request)


class DaysAPIView(DashboardView):
    """Each kind of invoice day by day. `measure` decides which permission is needed."""

    response_class = DaysSerializer
    measures = {"sales": CanViewSalesInvoices, "purchases": CanViewPurchaseInvoices}

    def get_permissions(self):
        self.measure = self.request.query_params.get("measure", "sales")
        extra = self.measures.get(self.measure)
        return [*super().get_permissions(), *([extra()] if extra else [])]

    def build(self, scope):
        if (scope.end - scope.start).days >= MAX_DAYS:
            raise serializers.ValidationError({"start_date": f"Choose a period of at most {MAX_DAYS} days."})
        return analytics.invoice_days(scope, self.measure)

    @extend_schema(
        summary="Dashboard: sales or purchases, day by day",
        description=f"At most {MAX_DAYS} days.",
        tags=["Core"],
        parameters=[OpenApiParameter("measure", str, enum=["sales", "purchases"], default="sales"), DashboardFilterSerializer],
        responses={200: DaysSerializer},
    )
    def get(self, request):
        if self.measure not in self.measures:
            raise serializers.ValidationError({"measure": "Choose sales or purchases."})
        return super().get(request)


class PurchasesDashboardAPIView(DashboardView):
    permission_classes = [*DashboardView.permission_classes, CanViewPurchaseInvoices]
    response_class = PurchasesDashboardSerializer
    build = staticmethod(analytics.purchases_dashboard)

    @_schema("Dashboard: purchases", PurchasesDashboardSerializer)
    def get(self, request):
        return super().get(request)


class InventoryDashboardAPIView(DashboardView):
    permission_classes = [*DashboardView.permission_classes, CanViewStockBalances]
    response_class = InventoryDashboardSerializer
    build = staticmethod(analytics.inventory_dashboard)

    @_schema("Dashboard: inventory", InventoryDashboardSerializer)
    def get(self, request):
        return super().get(request)


class FinanceDashboardAPIView(DashboardView):
    permission_classes = [*DashboardView.permission_classes, CanViewAccountingReports]
    response_class = FinanceDashboardSerializer
    build = staticmethod(analytics.finance_dashboard)

    @_schema("Dashboard: finance", FinanceDashboardSerializer)
    def get(self, request):
        return super().get(request)
