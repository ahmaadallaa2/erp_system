"""The serial numbers and batches of a line, for the serializers of documents (FEAT-007)."""

import unicodedata
from decimal import Decimal

from rest_framework import serializers

from apps.inventory.services.lots import MOST_IN_DOCUMENT

# Letters and signs, by their class, that print as nothing.
BLANKS = "\u115f\u1160\u2800\u3164\uffa0"
MOST = 2000


class _EntrySerializer(serializers.Serializer):
    number = serializers.CharField(max_length=100)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"), default=Decimal("1.00"))
    made_on = serializers.DateField(allow_null=True, default=None)
    expires_on = serializers.DateField(allow_null=True, default=None)

    def validate_number(self, number):
        # Characters that nobody sees would make two numbers of one.
        if any(unicodedata.category(letter)[0] in "CMZ" and letter != " " or letter in BLANKS for letter in number):
            raise serializers.ValidationError("A number has only letters, digits and signs that can be seen.")
        # The same digits, also from an Arabic keyboard: a scanner reads 0 to 9.
        number = " ".join(unicodedata.normalize("NFKC", number).split())
        number = "".join(str(unicodedata.decimal(letter, letter)) for letter in number)
        if len(number) > 100:
            raise serializers.ValidationError("A number has at most 100 letters.")
        return number

    def validate(self, attrs):
        # When only a part of the line is sent, the framework leaves the defaults out. An entry is always whole.
        if "number" not in attrs:
            raise serializers.ValidationError({"number": "This field is required."})
        attrs = {"quantity": Decimal("1.00"), "made_on": None, "expires_on": None, **attrs}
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


def check_document(lines):
    """What a document with its lines in one request may name."""
    if sum(len(line.get("lots") or ()) for line in lines) > MOST_IN_DOCUMENT:
        raise serializers.ValidationError(f"One document names at most {MOST_IN_DOCUMENT} numbers.")
