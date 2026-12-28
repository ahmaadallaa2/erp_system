from rest_framework import serializers

from apps.inventory.models.stock_balance import StockBalance


class StockBalanceSerializer(serializers.ModelSerializer):
    available_quantity = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True,
    )

    def update(self, instance, validated_data):
        """These fields alone: a document that is posted meanwhile changes the quantity of the same row."""
        for name, value in validated_data.items():
            setattr(instance, name, value)
        instance.save(update_fields=[*validated_data, "updated_at", "updated_by"])
        return instance

    class Meta:
        model = StockBalance
        fields = [
            "id",
            "company",
            "product",
            "warehouse",
            "quantity",
            "reserved_quantity",
            "available_quantity",
            "location",
            "reorder_point",
            "created_at",
            "updated_at",
        ]
        extra_kwargs = {"reorder_point": {"min_value": 0}}
        read_only_fields = [
            "id",
            "company",
            "product",
            "warehouse",
            "quantity",
            "reserved_quantity",
            "available_quantity",
            "created_at",
            "updated_at",
        ]
