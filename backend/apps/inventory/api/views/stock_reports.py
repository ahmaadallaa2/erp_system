from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.core.api import lists, rows
from apps.core.api.pagination import DefaultPagination
from apps.core.services.clock import dashboard_today
from apps.inventory.models import Warehouse
from apps.inventory.services import stock_reports as reports
from apps.users.api.cost import CostFieldsMixin
from apps.users.api.permissions import CanViewStockBalances, CanViewStockTransactions, IsCompanyMember, report_branch
from apps.users.roles import user_can_access_branch_id

QUANTITY = {"max_digits": 20, "decimal_places": 2}


class _FilterSerializer(serializers.Serializer):
    warehouse = serializers.PrimaryKeyRelatedField(queryset=Warehouse.objects.none(), required=False)

    def __init__(self, *args, **options):
        super().__init__(*args, **options)
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            self.fields["warehouse"].queryset = Warehouse.objects.filter(company=request.user.company)

    def validate_warehouse(self, warehouse):
        if not user_can_access_branch_id(self.context["request"].user, warehouse.branch_id):
            raise serializers.ValidationError("Selected warehouse is outside the user's branch access.")
        return warehouse


class _DayFilterSerializer(_FilterSerializer):
    date = serializers.DateField()

    def validate_date(self, day):
        if day > dashboard_today():
            raise serializers.ValidationError("Choose a day that has passed.")
        return day


class _DaysFilterSerializer(_FilterSerializer):
    days = serializers.IntegerField(min_value=1, max_value=3650, default=90)


class _RowSerializer(CostFieldsMixin, serializers.Serializer):
    product = serializers.UUIDField()
    name = serializers.CharField()
    sku = serializers.CharField()
    unit = serializers.CharField()
    warehouse = serializers.UUIDField()
    warehouse_name = serializers.CharField()
    quantity = serializers.DecimalField(**QUANTITY)


class OverMaximumSerializer(_RowSerializer):
    cost_fields = ("value",)
    maximum = serializers.DecimalField(**QUANTITY)
    excess = serializers.DecimalField(**QUANTITY)
    value = serializers.DecimalField(**QUANTITY, allow_null=True, help_text="Of the excess, at the average cost.")


class DifferenceSerializer(_RowSerializer):
    moved = serializers.DecimalField(**QUANTITY, help_text="The sum of the posted movements.")
    difference = serializers.DecimalField(**QUANTITY)


class AgeSerializer(_RowSerializer):
    cost_fields = ("value", "old_value")
    d30 = serializers.DecimalField(**QUANTITY)
    d60 = serializers.DecimalField(**QUANTITY)
    d90 = serializers.DecimalField(**QUANTITY)
    d180 = serializers.DecimalField(**QUANTITY)
    older = serializers.DecimalField(**QUANTITY)
    oldest = serializers.DateField(allow_null=True, help_text="The day the oldest of them came in.")
    value = serializers.DecimalField(**QUANTITY, allow_null=True)
    old_value = serializers.DecimalField(**QUANTITY, allow_null=True, help_text="Of what is older than 180 days.")


class NotSoldSerializer(_RowSerializer):
    cost_fields = ("value",)
    last_sale = serializers.DateField(allow_null=True, help_text="In the branch of the warehouse. `null`: never.")
    last_receipt = serializers.DateField(allow_null=True)
    idle_days = serializers.IntegerField(allow_null=True)
    value = serializers.DecimalField(**QUANTITY, allow_null=True)


class _LargePages(DefaultPagination):
    max_page_size = 5000


class _StockReport(APIView):
    """Pages, search and order of a report. `rows` gives all of its rows."""

    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewStockBalances]
    filters = _FilterSerializer
    row = _RowSerializer
    usual = "name"
    allowed = ("name", "warehouse_name", "quantity")

    def rows(self, company, branch, chosen):
        raise NotImplementedError

    def get(self, request):
        filters = self.filters(data=request.query_params, context={"request": request})
        filters.is_valid(raise_exception=True)
        found = self.rows(request.user.company, report_branch(request.user), dict(filters.validated_data))
        found = rows.search(found, request.query_params.get("search"), "name", "sku", "warehouse_name")
        serializer = self.row(context={"request": request})
        asked = request.query_params.get("ordering") or self.usual
        # The order would give a hidden value away.
        hidden = asked.removeprefix("-") in getattr(serializer, "cost_fields", ()) and not serializer.may_see_cost()
        found = rows.order(found, "name" if hidden else asked, self.allowed)
        paginator = _LargePages()
        page = paginator.paginate_queryset(found, request, view=self)
        return paginator.get_paginated_response(self.row(page, many=True, context={"request": request}).data)


def _described(summary, serializer, filters=_FilterSerializer, allowed=("name", "warehouse_name", "quantity")):
    return extend_schema(
        summary=summary,
        tags=["Inventory - Reports"],
        parameters=[filters, lists.SEARCH_PARAMETER, lists.ordering_parameter(list(allowed))],
        responses=serializer(many=True),
    )


@_described("Stock over the maximum", OverMaximumSerializer)
class OverMaximumAPIView(_StockReport):
    row, usual, allowed = OverMaximumSerializer, "-excess", ("name", "warehouse_name", "quantity", "excess", "value")

    def rows(self, company, branch, chosen):
        return reports.over_maximum(company, branch, **chosen)


@_described("Stock at the end of a past day", _RowSerializer, _DayFilterSerializer)
class StockAtAPIView(_StockReport):
    filters = _DayFilterSerializer

    def rows(self, company, branch, chosen):
        return reports.stock_at(company, branch, chosen.pop("date"), **chosen)


@_described("Age of the stock by the day it came in", AgeSerializer)
class StockAgeAPIView(_StockReport):
    row, usual = AgeSerializer, "-older"
    allowed = ("name", "warehouse_name", "quantity", "older", "oldest", "value", "old_value")

    def rows(self, company, branch, chosen):
        return reports.stock_age(company, branch, dashboard_today(), **chosen)


@_described("Goods in stock that were not sold for some days", NotSoldSerializer, _DaysFilterSerializer)
class NotSoldAPIView(_StockReport):
    row, filters, usual = NotSoldSerializer, _DaysFilterSerializer, "last_sale"
    allowed = ("name", "warehouse_name", "quantity", "last_sale", "idle_days", "value")

    def rows(self, company, branch, chosen):
        return reports.not_sold(company, branch, dashboard_today(), chosen.pop("days"), **chosen)


@_described("Balances that are not the sum of their movements", DifferenceSerializer)
class DifferencesAPIView(_StockReport):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewStockTransactions]
    row, usual, allowed = DifferenceSerializer, "-difference", ("name", "warehouse_name", "quantity", "difference")

    def rows(self, company, branch, chosen):
        return reports.differences(company, branch, **chosen)
