from rest_framework import serializers
from apps.partners.models import Partner
from .statement import sees_supplier_figures
from apps.users.roles import has_erp_action_permission


class PartnerSerializer(serializers.ModelSerializer):
    current_balance = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True,
        help_text="Calculated current balance for the partner. `null` for a supplier, or one who is both, without `purchases.invoice.view`.",
    )

    class Meta:
        model = Partner
        fields = [
            "id",
            "company",
            "code",
            "partner_type",
            "name",
            "phone",
            "mobile",
            "email",
            "website",
            "address",
            "city",
            "street",
            "building_number",
            "district",
            "postal_code",
            "tax_number",
            "commercial_record",
            "credit_limit",
            "payment_days",
            "initial_balance",
            "current_balance",
            "is_active",
            "notes",
            "responsible",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "company",
            "code",
            "current_balance",
            "created_at",
            "updated_at",
        ]
        extra_kwargs = {
            "partner_type": {
                "help_text": "Type of partner: customer, supplier, or both.",
            },
            "name": {
                "help_text": "Partner display name.",
            },
            "phone": {
                "help_text": "Primary phone number.",
            },
            "mobile": {
                "help_text": "Mobile number.",
            },
            "email": {
                "help_text": "Email address.",
            },
            "website": {
                "help_text": "Website URL.",
            },
            "address": {
                "help_text": "Street address.",
            },
            "city": {
                "help_text": "City name.",
            },
            "tax_number": {
                "help_text": "Tax registration number.",
            },
            "commercial_record": {
                "help_text": "Commercial registration number.",
            },
            "credit_limit": {
                "help_text": (
                    "The most a customer may owe; 0 is no limit. Checked when the company enforces it. "
                    "Changing it needs `partners.credit.edit`."
                ),
            },
            "initial_balance": {
                "help_text": "Opening balance for the partner.",
            },
            "is_active": {
                "help_text": "Indicates whether the partner is active.",
            },
            "notes": {
                "help_text": "Internal notes about the partner.",
            },
            "responsible": {
                "help_text": "Responsible employee/user for this partner.",
            },
        }

    def validate_partner_type(self, kind):
        """As a customer, a supplier would open what was bought from them to whoever sells."""
        before = getattr(self.instance, "partner_type", kind)
        if before not in (kind, Partner.PartnerType.CUSTOMER) and not self._sees_suppliers():
            raise serializers.ValidationError("Only a user who reads purchases can change the type of a supplier.")
        return kind

    def to_representation(self, partner):
        data = super().to_representation(partner)
        if partner.partner_type != Partner.PartnerType.CUSTOMER and not self._sees_suppliers():
            data["current_balance"] = None
        return data

    def _sees_suppliers(self):
        """Asked once for a whole list."""
        if "sees_suppliers" not in self.context:
            request = self.context.get("request")
            self.context["sees_suppliers"] = request is None or sees_supplier_figures(request.user)
        return self.context["sees_suppliers"]

    def validate_credit_limit(self, value):
        if value < 0:
            raise serializers.ValidationError("Ensure this value is greater than or equal to 0.")
        before = self.instance.credit_limit if self.instance else 0
        # A form may send the field back unchanged; only a real change is refused.
        if value != before and not has_erp_action_permission(self.context["request"].user, "partners.credit.edit"):
            raise serializers.ValidationError("User does not have permission to change the credit limit.")
        return value
