"""The serial numbers and batches of a line, for the serializers of documents (FEAT-007)."""

from decimal import Decimal

from rest_framework import serializers

MOST = 2000


class _EntrySerializer(serializers.Serializer):
    number = serializers.CharField(max_length=100)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"), default=Decimal("1.00"))
    made_on = serializers.DateField(allow_null=True, default=None)
    expires_on = serializers.DateField(allow_null=True, default=None)

    def validate(self, attrs):
        if attrs["made_on"] and attrs["expires_on"] and attrs["expires_on"] < attrs["made_on"]:
            raise serializers.ValidationError({"expires_on": "The expiry date is before the production date."})
        return attrs


class LotsField(serializers.ListField):
    """
    The numbers of the goods on a line, in the unit of the product. A draft may have too few of them: posting asks for
    all of a product that is tracked.
    """

    child = _EntrySerializer()

    def __init__(self, **options):
        options.setdefault("required", False)
        super().__init__(max_length=MOST, **options)

    def to_internal_value(self, data):
        entries = super().to_internal_value(data)
        if len({entry["number"] for entry in entries}) != len(entries):
            raise serializers.ValidationError("A number is there twice.")
        return [
            {
                "number": entry["number"],
                "quantity": f"{entry['quantity']:.2f}",
                "made_on": entry["made_on"] and entry["made_on"].isoformat(),
                "expires_on": entry["expires_on"] and entry["expires_on"].isoformat(),
            }
            for entry in entries
        ]

    def to_representation(self, value):
        return value
