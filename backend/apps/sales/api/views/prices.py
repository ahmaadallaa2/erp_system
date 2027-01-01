from django.db import transaction
from django.db.models import Count, Q
from django.db.models.deletion import ProtectedError
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.api import lists
from apps.core.api.pagination import DefaultPagination, OptionalPagination
from apps.core.models.audit import AuditLog
from apps.core.models.base import log_change
from apps.core.services.locks import lock
from apps.inventory.models import Product
from apps.sales.models import CustomerPrice, PriceChange, PriceLevel, ProductPrice
from apps.sales.services import prices
from apps.users.api.cost import sees_cost
from apps.users.api.permissions import HasERPActionPermission, HasERPResourcePermission, IsCompanyMember

from ..serializers.prices import (
    ApplyChangeSerializer,
    ChangeRowSerializer,
    ChangeSerializer,
    CustomerPriceSerializer,
    PreviewSerializer,
    PriceChangeDetailSerializer,
    PriceChangeSerializer,
    PriceLevelSerializer,
    ProductPriceSerializer,
    SuggestedSerializer,
    SuggestionFilterSerializer,
)

TAGS = ["Prices"]


class _PriceRecords(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "sales.price_list"
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_destroy(self, instance):
        try:
            with transaction.atomic():
                log_change(instance, AuditLog.ACTION_DELETE, {self.named: {"new": str(getattr(instance, self.named))}})
                instance.delete()
        except ProtectedError as error:
            raise ValidationError("Customers have this price level. Close the level instead.") from error


@extend_schema(tags=TAGS)
class PriceLevelViewSet(_PriceRecords):
    named = "name"
    serializer_class = PriceLevelSerializer
    pagination_class = OptionalPagination

    def get_queryset(self):
        params = self.request.query_params
        levels = PriceLevel.objects.filter(company=self.request.user.company).annotate(
            customer_count=Count("customers", filter=Q(customers__is_deleted=False), distinct=True),
            price_count=Count("prices", distinct=True),
        )
        levels = lists.active(lists.search(levels, params.get("search"), "name"), params.get("is_active"))
        return lists.order(levels, params.get("ordering") or "name", {"name": "name"})

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)


class _Prices(_PriceRecords):
    pagination_class = DefaultPagination
    model, owner = None, ""
    # What the activity log calls a record.
    named = "label"

    @transaction.atomic
    def perform_update(self, serializer):
        # A change of many prices that runs now ends first, so its history stays true.
        lock(serializer.instance)
        serializer.save()

    def get_queryset(self):
        params, owner = self.request.query_params, self.owner
        rows = self.model.objects.filter(**{f"{owner}__company": self.request.user.company}, product__is_deleted=False)
        rows = rows.select_related("product__unit", "unit__unit", owner)
        for name in (owner, "product"):
            if params.get(name):
                rows = rows.filter(**{name: lists.uuid_parameter(name, params[name])})
        rows = lists.search(rows, params.get("search"), "product__name", "product__sku", f"{owner}__name")
        allowed = {"product": "product__name", "price": "price", owner: f"{owner}__name"}
        return lists.order(rows, params.get("ordering") or "product", allowed)


@extend_schema(tags=TAGS)
class ProductPriceViewSet(_Prices):
    serializer_class, model, owner = ProductPriceSerializer, ProductPrice, "level"


@extend_schema(tags=TAGS)
class CustomerPriceViewSet(_Prices):
    serializer_class, model, owner = CustomerPriceSerializer, CustomerPrice, "customer"


class CanReadPrices(HasERPActionPermission):
    # It tells what was agreed with a customer.
    action = "sales.price_list.view"


class SuggestedPricesAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanReadPrices]

    @extend_schema(
        summary="The price each product starts with on a sale",
        description=(
            "For every unit of the product, the price agreed with the customer, or that of their level, or the usual one. "
            "`minimum` is the lowest price a user without `sales.price.below_minimum` may give."
        ),
        tags=TAGS,
        parameters=[OpenApiParameter("customer", str), OpenApiParameter("products", str, required=True)],
        responses=SuggestedSerializer(many=True),
    )
    def get(self, request):
        chosen = SuggestionFilterSerializer(data=request.query_params, context={"request": request})
        chosen.is_valid(raise_exception=True)
        chosen = chosen.validated_data
        products = Product.objects.filter(company=request.user.company, is_deleted=False, pk__in=chosen["products"])
        products = list(products.prefetch_related("units"))
        book = prices.PriceBook(products, chosen.get("customer"))
        rows = [
            {
                "product": product.pk,
                "units": [
                    {"unit": unit and unit.pk, "factor": unit.factor if unit else 1, **vars(book.of(product, unit))}
                    for unit in (None, *(unit for unit in product.units.all() if unit.is_active))
                ],
            }
            for product in products
        ]
        return Response(SuggestedSerializer(rows, many=True).data)


@extend_schema_view(
    list=extend_schema(summary="Changes of many prices, the newest first", tags=TAGS),
    retrieve=extend_schema(summary="One change with its prices", tags=TAGS, responses=PriceChangeDetailSerializer),
)
class PriceChangeViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = PriceChangeSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "sales.price_list"
    erp_verbs = {"preview": "create"}
    pagination_class = DefaultPagination

    def get_queryset(self):
        rows = PriceChange.objects.filter(company=self.request.user.company).select_related("created_by")
        rows = rows.annotate(count=Count("lines"))
        params = self.request.query_params
        by_supplier = ("supplier_name",) if sees_cost({"request": self.request}) else ()
        rows = lists.search(rows, params.get("search"), "level_name", "category_name", "created_by__full_name", *by_supplier)
        return lists.order(rows, params.get("ordering") or "-date", {"date": "created_at"})

    def retrieve(self, request, pk=None):
        change = self.get_object()
        lines = change.lines.select_related("product__unit", "unit__unit")
        return Response({**PriceChangeSerializer(change, context=self.get_serializer_context()).data, "lines": ChangeRowSerializer(lines, many=True).data})

    def _chosen(self, serializer_class):
        serializer = serializer_class(data=self.request.data, context={"request": self.request})
        serializer.is_valid(raise_exception=True)
        return dict(serializer.validated_data)

    @extend_schema(summary="The prices a change would give, without saving them", tags=TAGS, request=ChangeSerializer, responses=PreviewSerializer)
    @action(detail=False, methods=["post"], pagination_class=None)
    def preview(self, request):
        rows = prices.plan(request.user.company, **self._chosen(ChangeSerializer))
        return Response(PreviewSerializer({"token": prices.token(rows), "rows": rows}).data)

    @extend_schema(
        summary="Change the prices of a preview",
        description="`409` when a price has changed since the preview.",
        tags=TAGS,
        request=ApplyChangeSerializer,
        responses={201: PriceChangeSerializer},
    )
    def create(self, request):
        chosen = self._chosen(ApplyChangeSerializer)
        change = prices.apply(request.user, chosen.pop("token"), **chosen)
        return Response(PriceChangeSerializer(self.get_queryset().get(pk=change.pk), context=self.get_serializer_context()).data, status=201)
