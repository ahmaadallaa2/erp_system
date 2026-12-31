"""The serial numbers and batches of a line, for the serializers of documents (FEAT-007)."""

import unicodedata
from decimal import Decimal

from rest_framework import serializers

MOST = 2000


class _EntrySerializer(serializers.Serializer):
    number = serializers.CharField(max_length=100)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"), default=Decimal("1.00"))
    made_on = serializers.DateField(allow_null=True, default=None)
    expires_on = serializers.DateField(allow_null=True, default=None)

    def validate_number(self, number):
        # Characters that nobody sees would make two numbers of one.
        if any(unicodedata.category(letter) in ("Cc", "Cf", "Zl", "Zp") for letter in number):
            raise serializers.ValidationError("A number has only letters, digits and signs that can be seen.")
        # The same digits, also from an Arabic keyboard: a scanner reads 0 to 9.
        number = unicodedata.normalize("NFKC", number)
        return "".join(str(unicodedata.decimal(letter, letter)) for letter in number)[:100]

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
        if isinstance(data, list) and len(data) > MOST:  # before each of them is read
            raise serializers.ValidationError(f"A line names at most {MOST} numbers.")
        entries = super().to_internal_value(data)
        if len({entry["number"].upper() for entry in entries}) != len(entries):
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


class LineWithLots:
    """For the serializer of a line: a list of documents does not carry the numbers of each of them."""

    def to_representation(self, line):
        data = super().to_representation(line)
        view = self.context.get("view")
        if getattr(view, "action", None) == "list" and getattr(self.root, "child", None) is not self:
            data.pop("lots", None)
        return data
