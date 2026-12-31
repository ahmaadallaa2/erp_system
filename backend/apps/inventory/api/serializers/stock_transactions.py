from rest_framework import serializers

from apps.inventory.api.lot_fields import LineWithLots, LotsField
from apps.inventory.api.unit_lines import UNIT_FIELDS, UnitLineMixin
from apps.inventory.models.stock_movement import StockMovement
from apps.inventory.models.stock_transaction import StockTransaction
from apps.inventory.services.documents import why_not_cancel
from apps.users.api.cost import CostFieldsMixin
from apps.users.roles import user_can_access_branch_id, user_can_access_branch_object


class StockMovementSerializer(LineWithLots, UnitLineMixin, CostFieldsMixin, serializers.ModelSerializer):
    lots = LotsField()
    tracking = serializers.CharField(source="product.tracking", read_only=True)
    tracked_on = serializers.CharField(source="product.tracked_on", read_only=True)
    cost_fields = ("unit_cost",)
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    unit_name = serializers.CharField(source="product.unit.name", read_only=True)

    class Meta:
        model = StockMovement
        fields = [
            "id",
            "transaction",
            "product",
            "product_name",
            "product_sku",
            "unit_name",
            "quantity",
            *UNIT_FIELDS,
            "lots",
            "tracking",
            "tracked_on",
            "unit_cost",
            "note",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "unit_factor",
            "created_at",
            "updated_at",
        ]
        extra_kwargs = {"quantity": {"required": False}}

    def validate_transaction(self, value):
        user = self.context["request"].user

        if value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected stock transaction does not belong to the user's company."
            )

        if not user_can_access_branch_object(user, value):
            raise serializers.ValidationError(
                "Selected stock transaction is outside the user's branch access."
            )

        if value.status != "draft":
            raise serializers.ValidationError("Lines can only be added to draft transactions.")

        return value


class StockTransactionSerializer(serializers.ModelSerializer):
    items = StockMovementSerializer(many=True, read_only=True)
    reversed_by = serializers.SerializerMethodField(help_text="The document that took this one back, or null.")
    can_cancel = serializers.SerializerMethodField(help_text="Null in a list.")

    class Meta:
        model = StockTransaction
        fields = [
            "id",
            "company",
            "code",
            "transaction_type",
            "source_warehouse",
            "destination_warehouse",
            "date",
            "status",
            "reference",
            "notes",
            "reason",
            "journal_entry",
            "reversal_of",
            "reversed_by",
            "can_cancel",
            "posted_by",
            "posted_at",
            "items",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "company",
            "code",
            "status",
            "journal_entry",
            "reversal_of",
            "posted_by",
            "posted_at",
            "created_at",
            "updated_at",
        ]

    def get_reversed_by(self, document) -> str | None:
        reversal = getattr(document, "reversed_by", None)
        return reversal and str(reversal.pk)

    def get_can_cancel(self, document) -> bool | None:
        view = self.context.get("view")
        if view is None or view.action == "list":
            return None
        return why_not_cancel(document) is None

    def validate_source_warehouse(self, value):
        request = self.context["request"]
        user = request.user

        if user.company and value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected warehouse does not belong to the user's company."
            )

        if not user_can_access_branch_id(user, value.branch_id):
            raise serializers.ValidationError(
                "Selected warehouse is outside the user's branch access."
            )

        return value

    def validate_destination_warehouse(self, value):
        if value is None:
            return value

        request = self.context["request"]
        user = request.user

        if user.company and value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected destination warehouse does not belong to the user's company."
            )

        if not user_can_access_branch_id(user, value.branch_id):
            raise serializers.ValidationError(
                "Selected destination warehouse is outside the user's branch access."
            )

        return value
