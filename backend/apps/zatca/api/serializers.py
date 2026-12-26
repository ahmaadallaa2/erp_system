from rest_framework import serializers

from apps.zatca.models import EInvoice, ZatcaUnit
from apps.zatca.services import missing_for_unit


class UnitSerializer(serializers.ModelSerializer):
    """The unit without its keys: that they exist is all that is said about them."""

    missing = serializers.SerializerMethodField(help_text="What has to be filled in before linking.")
    waiting = serializers.SerializerMethodField(help_text="Documents that were issued and not sent yet.")
    rejected = serializers.SerializerMethodField()

    class Meta:
        model = ZatcaUnit
        fields = [
            "environment", "unit_name", "branch_name", "industry", "street", "building_number", "district", "city",
            "postal_code", "linked_at", "certificate_expires", "counter", "missing", "waiting", "rejected",
        ]  # fmt: skip
        read_only_fields = ["linked_at", "certificate_expires", "counter"]

    def validate(self, attrs):
        if self.instance and self.instance.is_linked:
            changed = attrs.get("environment", self.instance.environment) != self.instance.environment
            if changed:
                raise serializers.ValidationError({"environment": "Unlink the company before changing the environment."})
        return attrs

    def get_missing(self, unit) -> list[str]:
        return missing_for_unit(unit)

    def _count(self, unit, status) -> int:
        return EInvoice.objects.filter(company=unit.company, status=status).count()

    def get_waiting(self, unit) -> int:
        return self._count(unit, "waiting")

    def get_rejected(self, unit) -> int:
        return self._count(unit, "rejected")


class LinkSerializer(serializers.Serializer):
    otp = serializers.RegexField(r"^\d{6}$", help_text="The six digits of the Fatoora portal. They are not kept.")


class EInvoiceSerializer(serializers.ModelSerializer):
    number = serializers.CharField()
    kind = serializers.SerializerMethodField()
    document = serializers.SerializerMethodField()
    customer_name = serializers.SerializerMethodField()
    total_amount = serializers.SerializerMethodField()

    class Meta:
        model = EInvoice
        fields = [
            "id", "number", "kind", "document", "customer_name", "total_amount", "subtype", "counter", "issued_at",
            "status", "sent_at", "tries", "messages",
        ]  # fmt: skip

    def get_kind(self, issued) -> str:
        return "invoice" if issued.sales_invoice_id else "return"

    def get_document(self, issued) -> str:
        return str(issued.sales_invoice_id or issued.invoice_return_id)

    def get_customer_name(self, issued) -> str:
        document = issued.document
        return document.customer.name if issued.sales_invoice_id else document.partner.name

    def get_total_amount(self, issued) -> str:
        return str(issued.document.total_amount)


class QrSerializer(serializers.Serializer):
    qr = serializers.CharField(help_text="The content of the code, in base64. Empty: the invoice needs none.")
    image = serializers.CharField(help_text="The code as an SVG data URI.")
    document = EInvoiceSerializer(allow_null=True)
