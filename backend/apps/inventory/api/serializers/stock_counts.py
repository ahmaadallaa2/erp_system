from decimal import Decimal

from rest_framework import serializers

from apps.inventory.api.lot_fields import LotsField, check_document
from apps.inventory.models import Category, StockCount, Warehouse
from apps.inventory.services import stock_counts as service
from apps.users.roles import has_erp_action_permission, user_can_access_branch_id

QUANTITY = {"max_digits": 12, "decimal_places": 2}


class NewStockCountSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockCount
        fields = ["warehouse", "category", "date", "notes"]

    def get_fields(self):
        fields = super().get_fields()
        company = self.context["request"].user.company
        fields["warehouse"].queryset = Warehouse.objects.filter(company=company, is_active=True)
        fields["category"].queryset = Category.objects.filter(company=company, is_deleted=False)
        fields["date"].required = True
        return fields

    def validate_warehouse(self, value):
        if not user_can_access_branch_id(self.context["request"].user, value.branch_id):
            raise serializers.ValidationError("Selected warehouse is outside the user's branch access.")
        return value


class CountedSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    counted = serializers.DecimalField(**QUANTITY, min_value=Decimal("0"), allow_null=True)
    lots = LotsField(help_text="The numbers that were found and are not in the books, or that are missing.")


class CountedLinesSerializer(serializers.Serializer):
    lines = CountedSerializer(many=True, allow_empty=False, max_length=2000)

    def validate_lines(self, value):
        check_document(value)
        company = self.context["request"].user.company
        products = {p.pk: p for p in service.products_of(company).filter(pk__in=[line["product"] for line in value])}
        try:
            return [(products[line["product"]], line["counted"], line.get("lots")) for line in value]
        except KeyError:
            raise serializers.ValidationError("A product was not found, or is a service.") from None


class StockCountRowSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.CharField(source="warehouse.name")
    category_name = serializers.CharField(source="category.name", default=None)
    created_by_name = serializers.CharField(source="created_by.full_name", default="")

    class Meta:
        model = StockCount
        fields = ["id", "number", "status", "date", "warehouse_name", "category_name", "created_by_name"]


class _LineSerializer(serializers.Serializer):
    product = serializers.UUIDField(source="product_id")
    product_name = serializers.CharField(source="product.name")
    product_sku = serializers.CharField(source="product.sku")
    unit_name = serializers.CharField(source="product.unit.name", default="")
    tracking = serializers.CharField(source="product.tracking")
    tracked_on = serializers.CharField(source="product.tracked_on")
    lots = serializers.JSONField()
    counted = serializers.DecimalField(**QUANTITY, allow_null=True)
    expected = serializers.SerializerMethodField(help_text="Only for whoever posts the count.")
    difference = serializers.SerializerMethodField(help_text="Counted minus expected, for whoever posts the count.")

    def get_expected(self, line) -> str | None:
        return str(line.expected) if self.context["sees_balances"] else None

    def get_difference(self, line) -> str | None:
        if line.counted is None or not self.context["sees_balances"]:
            return None
        return str(line.counted - line.expected)


class _SummarySerializer(serializers.Serializer):
    over = serializers.IntegerField()
    under = serializers.IntegerField()
    uncounted = serializers.IntegerField()
    over_value = serializers.DecimalField(max_digits=20, decimal_places=2)
    under_value = serializers.DecimalField(max_digits=20, decimal_places=2)


class StockCountSerializer(StockCountRowSerializer):
    lines = serializers.SerializerMethodField()
    summary = serializers.SerializerMethodField(help_text="Only for whoever posts the count.")
    posted_by_name = serializers.CharField(source="posted_by.full_name", default=None)

    class Meta(StockCountRowSerializer.Meta):
        fields = [
            *StockCountRowSerializer.Meta.fields,
            "warehouse", "notes", "receipt", "issue", "posted_by_name", "posted_at", "lines", "summary",
        ]  # fmt: skip

    def _sees_balances(self, count):
        """Whoever counts writes what is there, and is not shown what should be there."""
        return count.status != "draft" or has_erp_action_permission(
            self.context["request"].user, "inventory.stock_count.post"
        )

    def get_lines(self, count) -> _LineSerializer(many=True):
        lines = sorted(count.lines.all(), key=lambda line: line.product.sku)
        context = {**self.context, "sees_balances": self._sees_balances(count)}
        return _LineSerializer(lines, many=True, context=context).data

    def get_summary(self, count) -> _SummarySerializer(allow_null=True):
        return _SummarySerializer(service.summary(count)).data if self._sees_balances(count) else None
