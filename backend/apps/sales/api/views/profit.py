from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView

from apps.core.api import lists, rows
from apps.core.api.analytics import DashboardFilterSerializer, read_scope
from apps.core.api.pagination import DefaultPagination
from apps.core.models.pricing import cents
from apps.sales.services import profit
from apps.users.api.permissions import HasERPActionPermission, IsCompanyMember

from ..serializers.profit import (
    ProfitFilterSerializer,
    ProfitLineSerializer,
    ProfitPageSerializer,
    ProfitRowSerializer,
)

TAGS = ["Sales profit"]
ROW_ORDER = ["name", "date", "sales", "cost", "profit", "margin", "sales_without_cost"]
LINE_ORDER = ["number", "date", "sales", "profit"]


class _ReportPagination(DefaultPagination):
    """The whole report is worked out for every page, so a file asks for a few large ones."""

    max_page_size = 5000


class CanViewProfit(HasERPActionPermission):
    action = "sales.profit.view"


class _ProfitView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewProfit]

    def read(self, request):
        """(scope, filters, the lines they leave)."""
        scope = read_scope(request)
        filters = ProfitFilterSerializer(data=request.query_params)
        filters.is_valid(raise_exception=True)
        chosen = filters.validated_data
        lines = profit.sale_lines(
            scope.company, scope.start, scope.end, branch=scope.branch, customer=chosen.get("customer"), rep=chosen.get("sales_rep")
        )
        # After the costs are worked out: they are rounded over the whole invoice.
        for name in ("product", "category"):
            if name in chosen:
                lines = [line for line in lines if getattr(line, name) == chosen[name]]
        return scope, chosen, lines

    def page(self, found, serializer_class, **more):
        paginator = _ReportPagination()
        page = paginator.paginate_queryset(found, self.request, view=self)
        reply = paginator.get_paginated_response(serializer_class(page, many=True).data)
        reply.data.update(more)
        return reply


class ProfitAPIView(_ProfitView):
    @extend_schema(
        summary="Profit by invoice, product, category, customer, rep, branch or month",
        description=(
            "Net sales, cost, profit and margin of posted invoices, after returns. The cost is that of the stock "
            "document of the invoice. `totals` are of all rows, before the search."
        ),
        tags=TAGS,
        parameters=[DashboardFilterSerializer, ProfitFilterSerializer, lists.SEARCH_PARAMETER, lists.ordering_parameter(ROW_ORDER)],
        responses=ProfitPageSerializer,
    )
    def get(self, request):
        scope, chosen, lines = self.read(request)
        by = chosen["by"]
        found = rows.search(profit.profit_by(lines, by), request.query_params.get("search"), "name", "code")
        usual = "-date" if by in ("invoice", "month") else "-profit"
        totals = profit.add_up(lines)
        limited = any(name in chosen for name in ("customer", "sales_rep", "product", "category"))
        ledger = None if limited else profit.compare_with_ledger(scope.company, scope.start, scope.end, scope.branch, totals)
        extra = ProfitPageSerializer(
            {"start_date": scope.start, "end_date": scope.end, "totals": totals, "ledger": ledger}
        ).fields
        return self.page(
            rows.order(found, request.query_params.get("ordering") or usual, ROW_ORDER),
            ProfitRowSerializer,
            start_date=scope.start,
            end_date=scope.end,
            totals=extra["totals"].to_representation(totals),
            ledger=ledger and extra["ledger"].to_representation(ledger),
        )


class ProfitLinesAPIView(_ProfitView):
    @extend_schema(
        summary="Lines sold at or below cost, or without a known cost",
        description="`problem`: `below_cost`, `no_cost` (goods that left at a cost of zero) or `service`.",
        tags=TAGS,
        parameters=[DashboardFilterSerializer, ProfitFilterSerializer, lists.SEARCH_PARAMETER, lists.ordering_parameter(LINE_ORDER)],
        responses=ProfitLineSerializer(many=True),
    )
    def get(self, request):
        scope, chosen, lines = self.read(request)
        problem = chosen["problem"]
        # A line that came back whole is not a sale any more.
        lines = [line for line in lines if line.quantity > 0]
        if problem == "below_cost":
            lines = [line for line in lines if line.at_or_below_cost]
        else:
            lines = [line for line in lines if line.without_cost == problem]
        found = [
            {
                "id": line.item,
                **{name: getattr(line, name) for name in ("invoice", "number", "date", "customer_name", "product", "product_name", "sku", "quantity", "unit_cost", "sales")},
                "unit_price": cents(line.line_total / line.sold),
                "profit": None if line.without_cost else line.sales - line.cost,
            }
            for line in lines
        ]
        found = rows.search(found, request.query_params.get("search"), "number", "customer_name", "product_name", "sku")
        found = rows.order(found, request.query_params.get("ordering") or "-date", LINE_ORDER, tie="number")
        return self.page(found, ProfitLineSerializer, start_date=scope.start, end_date=scope.end)
