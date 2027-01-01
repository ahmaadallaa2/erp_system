from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.exceptions import refused
from apps.core.api.pagination import DefaultPagination
from apps.inventory.models import StockCount
from apps.inventory.services import stock_counts as service
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember
from apps.users.roles import scope_queryset_to_user_branch

from ..serializers.stock_counts import (
    CountedLinesSerializer,
    NewStockCountSerializer,
    StockCountRowSerializer,
    StockCountSerializer,
)

ORDERING = {"number": "number", "date": "date"}
TAGS = ["Inventory - Stock Counts"]


class StockCountViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = StockCountSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "inventory.stock_count"
    erp_verbs = {"lines": "edit", "post_count": "post"}
    pagination_class = DefaultPagination

    def get_queryset(self):
        user = self.request.user
        rows = scope_queryset_to_user_branch(
            StockCount.objects.filter(company=user.company), user, "warehouse__branch_id"
        )
        return rows.select_related("warehouse", "category", "created_by", "posted_by")

    @extend_schema(
        summary="List stock counts",
        tags=TAGS,
        parameters=[
            OpenApiParameter("search", str, description="Part of the number or of the warehouse's name."),
            OpenApiParameter("status", str, enum=["draft", "posted"]),
            OpenApiParameter("warehouse", OpenApiTypes.UUID),
            lists.ordering_parameter(ORDERING),
        ],
        responses=StockCountRowSerializer(many=True),
    )
    def list(self, request):
        params = request.query_params
        rows = self.get_queryset()
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"]))
        if params.get("warehouse"):
            rows = rows.filter(warehouse=params["warehouse"])
        rows = lists.search(rows, params.get("search"), "number", "warehouse__name")
        page = self.paginate_queryset(lists.order(rows, params.get("ordering"), ORDERING))
        return self.get_paginated_response(StockCountRowSerializer(page, many=True).data)

    @extend_schema(
        summary="Begin a count",
        description="Its lines are the products the warehouse holds now, of one category when one is given.",
        tags=TAGS,
        request=NewStockCountSerializer,
        responses={201: StockCountSerializer},
    )
    def create(self, request):
        count = service.start(request.user, **self._read(NewStockCountSerializer))
        return self._reply(count.pk, status.HTTP_201_CREATED)

    @extend_schema(
        summary="Save what was counted",
        description="Only the products sent change. A product that is not on the list is added to it.",
        tags=TAGS,
        request=CountedLinesSerializer,
        responses=StockCountSerializer,
    )
    @action(detail=True, methods=["put"])
    def lines(self, request, pk=None):
        lines = self._read(CountedLinesSerializer)["lines"]
        named = {product: lots for product, _, lots in lines if lots is not None}
        service.record(self.get_object().pk, {product: counted for product, counted, _ in lines}, named)
        return self._reply(pk)

    @extend_schema(
        summary="Post: the balances become what was counted",
        tags=TAGS,
        request=None,
        responses=StockCountSerializer,
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_count(self, request, pk=None):
        with refused():
            service.post(self.get_object().pk, request.user)
        return self._reply(pk)

    @extend_schema(summary="Delete a count that is not posted", tags=TAGS)
    def destroy(self, request, pk=None):
        service.delete(self.get_object().pk)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _read(self, serializer_class):
        serializer = serializer_class(data=self.request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def _reply(self, pk, code=status.HTTP_200_OK):
        count = self.get_queryset().prefetch_related("lines__product__unit").get(pk=pk)
        return Response(self.get_serializer(count).data, status=code)
