from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import DecimalField, Exists, OuterRef, Prefetch, Q, Subquery, Sum
from django.db.models.functions import Coalesce
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.exceptions import refused
from apps.core.api.pagination import DefaultPagination
from apps.core.services.clock import dashboard_today
from apps.core.services.locks import lock
from apps.inventory.api.lot_fields import LotsField
from apps.inventory.models import LotBalance, MovementLot, Product, StockLot, Warehouse
from apps.inventory.services import lots
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember, report_branch
from apps.users.roles import has_erp_action_permission, user_can_access_branch_id

QUANTITY = {"max_digits": 14, "decimal_places": 2}
STATES = ["in_stock", "expiring", "expired", "gone"]
ORDERING = {"number": "number", "product": "product__name", "expires_on": "expires_on", "quantity": "held"}
TAGS = ["Inventory - Serial numbers and batches"]


class _PlaceSerializer(serializers.Serializer):
    warehouse = serializers.UUIDField(source="warehouse_id")
    warehouse_name = serializers.CharField(source="warehouse.name")
    quantity = serializers.DecimalField(**QUANTITY)


class LotSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    unit_name = serializers.CharField(source="product.unit.name", read_only=True)
    quantity = serializers.DecimalField(source="held", read_only=True, **QUANTITY, help_text="In the warehouses the user sees.")
    places = _PlaceSerializer(source="seen", many=True, read_only=True)

    class Meta:
        model = StockLot
        fields = [
            "id", "product", "product_name", "product_sku", "unit_name", "number", "is_serial", "made_on", "expires_on",
            "quantity", "places",
        ]  # fmt: skip
        read_only_fields = ["id", "product", "number", "is_serial"]

    def validate(self, attrs):
        made, expires = (attrs.get(name, getattr(self.instance, name)) for name in ("made_on", "expires_on"))
        if made and expires and expires < made:
            raise serializers.ValidationError({"expires_on": "The expiry date is before the production date."})
        return attrs


class _SourceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["sales_invoice", "purchase_invoice", "return", "stock_transaction"])
    id = serializers.UUIDField()
    number = serializers.CharField()
    partner_name = serializers.CharField(allow_null=True)


class LotStepSerializer(serializers.Serializer):
    date = serializers.DateField()
    kind = serializers.ChoiceField(choices=["IN", "OUT", "TRANSFER"])
    quantity = serializers.DecimalField(**QUANTITY)
    warehouse_name = serializers.CharField()
    destination_name = serializers.CharField(allow_null=True)
    source = _SourceSerializer()


class LotHistorySerializer(LotSerializer):
    history = LotStepSerializer(many=True, read_only=True)
    history_cut = serializers.BooleanField(read_only=True, help_text="There are older documents than the 200 shown.")

    class Meta(LotSerializer.Meta):
        fields = [*LotSerializer.Meta.fields, "history", "history_cut"]


class _PlaceField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return Warehouse.objects.filter(company=self.context["request"].user.company_id)


class _ProductField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return Product.objects.filter(company=self.context["request"].user.company_id, is_deleted=False)


class _WhereSerializer(serializers.Serializer):
    product = _ProductField()
    warehouse = _PlaceField()

    def validate_warehouse(self, warehouse):
        if not user_can_access_branch_id(self.context["request"].user, warehouse.branch_id):
            raise serializers.ValidationError("Selected warehouse is outside the user's branch access.")
        return warehouse


class AvailableQuerySerializer(_WhereSerializer):
    def validate_warehouse(self, warehouse):
        # The keeper of a warehouse of another branch decides on its transfer requests.
        return warehouse if warehouse.keeper_id == self.context["request"].user.pk else super().validate_warehouse(warehouse)

    quantity = serializers.DecimalField(**QUANTITY, required=False, min_value=Decimal("0"), help_text="How much is needed, to suggest from what expires first.")
    fresh_on = serializers.DateField(required=False, help_text="Leaves out what has expired before this day.")
    search = serializers.CharField(required=False, allow_blank=True, default="", max_length=100, help_text="A part of the number. The first 2,000 are given.")


class AvailableSerializer(serializers.Serializer):
    lot = serializers.UUIDField(source="lot_id")
    number = serializers.CharField(source="lot.number")
    made_on = serializers.DateField(source="lot.made_on")
    expires_on = serializers.DateField(source="lot.expires_on")
    quantity = serializers.DecimalField(**QUANTITY)
    suggested = serializers.DecimalField(**QUANTITY)


class NameStockSerializer(_WhereSerializer):
    lots = LotsField(required=True, allow_empty=False)


class LotViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Serial numbers and batches: where they are and where they have been. Documents move them, not this list."""

    serializer_class = LotSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "inventory.stock_balance"
    erp_verbs = {"name_stock": "edit"}
    pagination_class = DefaultPagination
    http_method_names = ["get", "patch", "post", "head", "options"]

    def get_queryset(self):
        user = self.request.user
        branch = report_branch(user)
        rows = StockLot.objects.filter(company=user.company_id)
        held = LotBalance.objects.filter(quantity__gt=0)
        if branch is not None:
            held = held.filter(warehouse__branch=branch)
            moved = MovementLot.objects.filter(lot=OuterRef("pk")).filter(
                Q(movement__transaction__source_warehouse__branch=branch)
                | Q(movement__transaction__destination_warehouse__branch=branch)
            )
            rows = rows.filter(Exists(moved) | Exists(held.filter(lot=OuterRef("pk"))))
        total = held.filter(lot=OuterRef("pk")).order_by().values("lot").annotate(q=Sum("quantity")).values("q")
        return (
            rows.annotate(held=Coalesce(Subquery(total), Decimal("0.00"), output_field=DecimalField(**QUANTITY)))
            .select_related("product__unit")
            .prefetch_related(Prefetch("balances", queryset=held.select_related("warehouse").order_by("warehouse__name"), to_attr="seen"))
        )

    @extend_schema(
        summary="List serial numbers and batches",
        tags=TAGS,
        parameters=[
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ORDERING),
            OpenApiParameter("product", OpenApiTypes.UUID),
            OpenApiParameter("warehouse", OpenApiTypes.UUID),
            OpenApiParameter("state", str, enum=STATES, description="`expiring`: in stock, and expired or within the notice of the company."),
        ],
    )
    def list(self, request):
        params, rows = request.query_params, self.get_queryset()
        if params.get("product"):
            rows = rows.filter(product=lists.uuid_parameter("product", params["product"]))
        if params.get("warehouse"):
            place = lists.uuid_parameter("warehouse", params["warehouse"])
            there = LotBalance.objects.filter(lot=OuterRef("pk"), warehouse=place, quantity__gt=0)
            branch = report_branch(request.user)
            rows = rows.filter(Exists(there if branch is None else there.filter(warehouse__branch=branch)))
        today, state = dashboard_today(), params.get("state")
        if state == "gone":
            rows = rows.filter(held=0)
        elif state in STATES:
            rows = rows.filter(held__gt=0)
            if state == "expired":
                rows = rows.filter(expires_on__lt=today)
            if state == "expiring":
                soon = today + timedelta(days=request.user.company.expiry_notice_days)
                rows = rows.filter(expires_on__lte=soon)
        rows = lists.search(rows, params.get("search"), "number", "product__name", "product__sku")
        page = self.paginate_queryset(lists.order(rows, params.get("ordering") or "number", ORDERING))
        return self.get_paginated_response(LotSerializer(page, many=True).data)

    @extend_schema(summary="One number, and every document that moved it", tags=TAGS, responses=LotHistorySerializer)
    def retrieve(self, request, pk=None):
        return self._reply(pk)

    @extend_schema(summary="Correct the dates of a batch", tags=TAGS, responses=LotHistorySerializer)
    @transaction.atomic
    def partial_update(self, request, pk=None):
        lot = lock(self.get_object())
        serializer = LotSerializer(lot, data=request.data, partial=True, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        branch = report_branch(request.user)
        if branch is not None and lot.balances.filter(quantity__gt=0).exclude(warehouse__branch=branch).exists():
            raise ValidationError("Another branch holds this batch too. Ask someone who sees every branch.")
        serializer.save()
        if "expires_on" in serializer.validated_data:
            # Another date may be one to tell about again.
            lot.balances.update(told_on=None)
        return self._reply(pk)

    @extend_schema(
        summary="What a warehouse holds of a product, what expires first at the top",
        tags=TAGS,
        parameters=[AvailableQuerySerializer],
        responses=AvailableSerializer(many=True),
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def available(self, request):
        asked = self._read(AvailableQuerySerializer, request.query_params)
        left, rows = asked.get("quantity", Decimal("0.00")), []
        for row in lots.available(asked["product"], asked["warehouse"], asked.get("fresh_on")).filter(lot__number__icontains=asked["search"])[:2000]:
            row.suggested = min(left, row.quantity)
            left -= row.suggested
            rows.append(row)
        return Response(AvailableSerializer(rows, many=True).data)

    @extend_schema(
        summary="Give numbers to goods that are in stock without one",
        description="For a product that is tracked from now on. Nothing moves.",
        tags=TAGS,
        request=NameStockSerializer,
        responses={204: None},
    )
    @action(detail=False, methods=["post"], url_path="name-stock")
    def name_stock(self, request):
        asked = self._read(NameStockSerializer, request.data)
        with refused():
            lots.name_stock(asked["product"], asked["warehouse"], asked["lots"])
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Goods in stock that have no number yet",
        tags=TAGS,
        parameters=[_WhereSerializer],
        responses={200: {"type": "object", "properties": {"quantity": {"type": "string"}}}},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def unnamed(self, request):
        asked = self._read(_WhereSerializer, request.query_params)
        return Response({"quantity": str(max(lots.unnamed(asked["product"], asked["warehouse"]), Decimal("0.00")))})

    def _read(self, serializer_class, data):
        serializer = serializer_class(data=data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def _reply(self, pk):
        self.kwargs["pk"] = pk
        lot = self.get_object()
        lot.history = list(self._steps(lot))
        lot.history_cut = len(lot.history) == lots.STEPS_SHOWN
        return Response(LotHistorySerializer(lot).data)

    def _steps(self, lot):
        user = self.request.user
        rows = list(lots.history(lot, report_branch(user)))
        for row in rows:
            document = row.movement.transaction
            yield {
                "date": document.date,
                "kind": document.transaction_type,
                "quantity": row.quantity,
                "warehouse_name": document.source_warehouse.name,
                "destination_name": document.destination_warehouse and document.destination_warehouse.name,
                "source": _source(user, document),
            }


def _source(user, document) -> dict:
    """What moved the goods, for a user who may read it. The name of a partner is told only with their document."""
    back, sale, bill = getattr(document, "invoice_return", None), document.sales_invoice, document.purchase_invoice
    for kind, found, needs in (
        ("return", back, back and f"{back.kind}.return.view"),
        ("sales_invoice", sale, "sales.invoice.view"),
        ("purchase_invoice", bill, "purchases.invoice.view"),
    ):
        if found and has_erp_action_permission(user, needs) and user_can_access_branch_id(user, found.branch_id):
            partner = back.partner if back else sale.customer if sale else bill.supplier
            return {"type": kind, "id": found.pk, "number": found.number if back else found.invoice_number, "partner_name": partner.name}
    return {"type": "stock_transaction", "id": document.pk, "number": document.code, "partner_name": None}
