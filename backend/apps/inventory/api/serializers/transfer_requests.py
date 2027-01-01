from decimal import Decimal

from rest_framework import serializers

from apps.inventory.api.lot_fields import LotsField, check_document
from apps.inventory.models import StockBalance, TransferRequest, Warehouse
from apps.inventory.services import transfer_requests as service

MAX_LINES = 100


class CompanyWarehouseField(serializers.PrimaryKeyRelatedField):
    """Any active warehouse of the company: a request usually reaches into another branch."""

    def get_queryset(self):
        return Warehouse.objects.filter(company=self.context["request"].user.company, is_active=True)


class NewTransferLineSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    lots = LotsField(default=list)


class NewTransferRequestSerializer(serializers.Serializer):
    source_warehouse = CompanyWarehouseField(queryset=Warehouse.objects.none())
    destination_warehouse = CompanyWarehouseField(queryset=Warehouse.objects.none())
    notes = serializers.CharField(required=False, allow_blank=True, default="", max_length=2000)
    lines = NewTransferLineSerializer(many=True, allow_empty=False, max_length=MAX_LINES)

    def validate_lines(self, lines):
        check_document(lines)
        return lines


class _NamedLineSerializer(serializers.Serializer):
    line = serializers.IntegerField()
    lots = LotsField(required=True)


class ApproveSerializer(serializers.Serializer):
    lines = _NamedLineSerializer(many=True, required=False, max_length=MAX_LINES, help_text="Serial numbers and batches that go.")


class RejectSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=2000)


class _WarehouseNameSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    branch_name = serializers.CharField(source="branch.name")


class _LineSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    product = serializers.UUIDField(source="product_id")
    product_name = serializers.CharField(source="product.name")
    product_sku = serializers.CharField(source="product.sku")
    unit_name = serializers.CharField(source="product.unit.name", default="")
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2)
    tracking = serializers.CharField(source="product.tracking")
    tracked_on = serializers.CharField(source="product.tracked_on")
    lots = serializers.JSONField()
    available = serializers.SerializerMethodField(
        help_text="What the source warehouse can give now. Only for whoever decides the request."
    )

    def get_available(self, line) -> str | None:
        held = self.context.get("available")
        return None if held is None else str(held.get(line.product_id, Decimal("0.00")))


class TransferRequestRowSerializer(serializers.ModelSerializer):
    source_name = serializers.CharField(source="source_warehouse.name")
    destination_name = serializers.CharField(source="destination_warehouse.name")
    requested_by_name = serializers.CharField(source="requested_by.full_name", default="")

    class Meta:
        model = TransferRequest
        fields = ["id", "number", "status", "source_name", "destination_name", "requested_by_name", "created_at"]


class TransferRequestSerializer(serializers.ModelSerializer):
    source_warehouse = _WarehouseNameSerializer()
    destination_warehouse = _WarehouseNameSerializer()
    keeper_name = serializers.CharField(source="source_warehouse.keeper.full_name", default=None, allow_null=True)
    requested_by_name = serializers.CharField(source="requested_by.full_name", default="")
    decided_by_name = serializers.CharField(source="decided_by.full_name", default=None, allow_null=True)
    transfer = serializers.UUIDField(source="transfer_id", allow_null=True)
    transfer_code = serializers.CharField(source="transfer.code", default=None, allow_null=True)
    can_decide = serializers.SerializerMethodField()
    can_withdraw = serializers.SerializerMethodField()
    lines = serializers.SerializerMethodField()

    class Meta:
        model = TransferRequest
        fields = [
            "id", "number", "status", "source_warehouse", "destination_warehouse", "keeper_name", "notes",
            "requested_by_name", "created_at", "decided_by_name", "decided_at", "reason", "transfer", "transfer_code",
            "can_decide", "can_withdraw", "lines",
        ]  # fmt: skip

    def get_can_decide(self, request) -> bool:
        return service.can_decide(self.context["request"].user, request)

    def get_can_withdraw(self, request) -> bool:
        return service.can_withdraw(self.context["request"].user, request)

    def get_lines(self, request) -> list[dict]:
        lines = list(request.lines.all())
        available = None
        if self.get_can_decide(request):
            balances = StockBalance.objects.filter(
                warehouse=request.source_warehouse_id, product__in=[line.product_id for line in lines]
            )
            available = {b.product_id: b.quantity - b.reserved_quantity for b in balances}
        return _LineSerializer(lines, many=True, context={"available": available}).data
