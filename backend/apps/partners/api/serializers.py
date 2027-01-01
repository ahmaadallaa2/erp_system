from rest_framework import serializers
from apps.partners.models import Partner
from .details import PartnerCategoryField
from apps.sales.api.price_field import PriceLevelField
from apps.sales.api.rep_field import SalesRepField
from apps.users.roles import has_company_wide_access, has_erp_action_permission


STOP_FIELDS = ("sales_stopped", "sales_stopped_reason")


class PartnerSerializer(serializers.ModelSerializer):
    current_balance = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        read_only=True,
        help_text="Calculated current balance for the partner.",
    )

    sales_rep = SalesRepField(required=False, allow_null=True, help_text="The rep of a customer's new documents.")
    sales_rep_name = serializers.CharField(source="sales_rep.name", read_only=True, default=None)
    price_level = PriceLevelField(required=False, allow_null=True, help_text="The prices new sales of a customer start with.")
    price_level_name = serializers.CharField(source="price_level.name", read_only=True, default=None)

    category = PartnerCategoryField(required=False, allow_null=True)
    category_name = serializers.CharField(source="category.name", read_only=True, default=None)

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
            "sales_rep",
            "sales_rep_name",
            "price_level",
            "price_level_name",
            "category",
            "category_name",
            "sales_stopped",
            "sales_stopped_reason",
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

    def update(self, partner, values):
        # A form or a file sends these back unchanged. They may have a new value by now, which is not theirs to put back.
        if not has_erp_action_permission(self.context["request"].user, "partners.credit.edit"):
            for name in STOP_FIELDS + ("credit_limit",):
                values.pop(name, None)
        if not has_erp_action_permission(self.context["request"].user, "sales.price.edit"):
            values.pop("price_level", None)
        if values.get("partner_type", partner.partner_type) == Partner.PartnerType.SUPPLIER:
            values["price_level"] = None
        return super().update(partner, values)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        rep = attrs.get("sales_rep")
        kind = attrs.get("partner_type") or getattr(self.instance, "partner_type", Partner.PartnerType.CUSTOMER)
        if rep and kind == Partner.PartnerType.SUPPLIER:
            raise serializers.ValidationError({"sales_rep": "Only a customer has a sales rep."})
        if rep and not rep.is_active and rep.pk != getattr(self.instance, "sales_rep_id", None):
            raise serializers.ValidationError({"sales_rep": "This sales rep is closed."})
        if rep and rep.pk != getattr(self.instance, "sales_rep_id", None):
            user = self.context["request"].user
            if not has_company_wide_access(user) and rep.branch_id not in (None, user.branch_id):
                raise serializers.ValidationError({"sales_rep": "This sales rep belongs to another branch."})
        if kind == Partner.PartnerType.SUPPLIER and getattr(self.instance, "sales_rep_id", None):
            attrs["sales_rep"] = None
        if kind == Partner.PartnerType.SUPPLIER and attrs.get("price_level"):
            raise serializers.ValidationError({"price_level": "Only a customer has a price level."})
        return attrs

    def validate_sales_stopped(self, stopped):
        self._may_stop(stopped, "sales_stopped")
        return stopped

    def validate_sales_stopped_reason(self, reason):
        self._may_stop(reason, "sales_stopped_reason")
        return reason

    def _may_stop(self, value, field):
        """Whoever decides on the credit of a customer decides whether the company sells to them."""
        before = getattr(self.instance, field, Partner._meta.get_field(field).default)
        if value != before and not has_erp_action_permission(self.context["request"].user, "partners.credit.edit"):
            raise serializers.ValidationError("User does not have permission to stop or allow sales to a customer.")

    def validate_price_level(self, level):
        if level == getattr(self.instance, "price_level", None):
            return level
        # Another level is another price for everything the customer buys.
        if not has_erp_action_permission(self.context["request"].user, "sales.price.edit"):
            raise serializers.ValidationError("User does not have permission to change the price level.")
        if level and not level.is_active:
            raise serializers.ValidationError("This price level is closed.")
        return level

    def validate_credit_limit(self, value):
        if value < 0:
            raise serializers.ValidationError("Ensure this value is greater than or equal to 0.")
        before = self.instance.credit_limit if self.instance else 0
        # A form may send the field back unchanged; only a real change is refused.
        if value != before and not has_erp_action_permission(self.context["request"].user, "partners.credit.edit"):
            raise serializers.ValidationError("User does not have permission to change the credit limit.")
        return value


class BoughtSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    name = serializers.CharField()
    sku = serializers.CharField()
    last_price = serializers.DecimalField(max_digits=12, decimal_places=2, help_text="For `last_unit`, before the discount.")
    last_unit = serializers.CharField()
    last_discount = serializers.DecimalField(max_digits=5, decimal_places=2)
    last_date = serializers.DateField()
    last_invoice = serializers.UUIDField()
    last_number = serializers.CharField()
    quantity = serializers.DecimalField(max_digits=20, decimal_places=2)
    total = serializers.DecimalField(max_digits=20, decimal_places=2)
