from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.inventory.api.lot_fields import LineWithLots, LotsField
from apps.accounting.api.cost_center_field import CostCenterMixin
from apps.inventory.api.unit_lines import UNIT_FIELDS, UnitLineMixin
from apps.core.api.due_dates import DueDateMixin
from apps.sales.api.rep_field import SalesRepMixin
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.api.branch_field import DocumentBranchMixin
from apps.sales.services.customers import check_may_buy
from apps.users.roles import user_can_access_branch_id


def refuse_stopped(customer):
    try:
        check_may_buy(customer)
    except DjangoValidationError as error:
        raise serializers.ValidationError(error.messages) from error


class SalesInvoiceItemSerializer(LineWithLots, UnitLineMixin, serializers.ModelSerializer):
    lots = LotsField()
    tracking = serializers.CharField(source="product.tracking", read_only=True)
    tracked_on = serializers.CharField(source="product.tracked_on", read_only=True)
    price_field = "unit_price"
    # The names belong to the document: a role that reads invoices but not products (accounting) needs them.
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    product_type = serializers.CharField(source="product.product_type", read_only=True)
    unit_name = serializers.CharField(source="product.unit.name", read_only=True)

    class Meta:
        model = SalesInvoiceItem
        fields = [
            "id",
            "invoice",
            "product",
            "product_name",
            "product_sku",
            "product_type",
            "unit_name",
            "quantity",
            "unit_price",
            *UNIT_FIELDS,
            "lots",
            "tracking",
            "tracked_on",
            "entered_price",
            "discount_percent",
            "discount_share",
            "tax_category",
            "tax_rate",
            "tax_amount",
            "returned_quantity",
            "line_total",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "unit_factor",
            "discount_share",
            "tax_category",
            "tax_rate",
            "tax_amount",
            "returned_quantity",
            "line_total",
            "created_at",
            "updated_at",
        ]
        extra_kwargs = {"quantity": {"required": False}, "unit_price": {"required": False}}

    def validate_invoice(self, value):
        request = self.context["request"]
        user = request.user

        if user.company and value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected invoice does not belong to the user's company."
            )

        if not user_can_access_branch_id(user, value.branch_id):
            raise serializers.ValidationError(
                "Selected invoice is outside the user's branch access."
            )

        if value.status != "draft":
            raise serializers.ValidationError(
                "Items can only be added to draft invoices."
            )

        return value

    def validate_product(self, value):
        request = self.context["request"]
        user = request.user

        if user.company and value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected product does not belong to the user's company."
            )

        return value


class SalesInvoiceSerializer(SalesRepMixin, CostCenterMixin, DueDateMixin, DocumentBranchMixin, serializers.ModelSerializer):
    items = SalesInvoiceItemSerializer(many=True, read_only=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    branch_name = serializers.CharField(source="branch.name", read_only=True)
    warehouse_name = serializers.CharField(source="warehouse.name", read_only=True, default=None)
    journal_entry_id = serializers.UUIDField(read_only=True)
    net_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    amount_due = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    payment_status = serializers.CharField(read_only=True)

    class Meta:
        model = SalesInvoice
        fields = [
            "id",
            "company",
            "branch",
            "branch_name",
            "invoice_number",
            "customer",
            "customer_name",
            "sales_rep",
            "sales_rep_name",
            "cost_center",
            "cost_center_name",
            "warehouse",
            "warehouse_name",
            "date",
            "due_date",
            "is_overdue",
            "status",
            "discount_amount",
            "net_amount",
            "tax_amount",
            "total_amount",
            "returned_amount",
            "amount_paid",
            "amount_due",
            "payment_status",
            "journal_entry",
            "journal_entry_id",
            "posted_by",
            "posted_at",
            "cancelled_by",
            "cancelled_at",
            "cancellation_reason",
            "notes",
            "items",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "company",
            "invoice_number",
            "status",
            "tax_amount",
            "total_amount",
            "returned_amount",
            "amount_paid",
            "journal_entry",
            "journal_entry_id",
            "posted_by",
            "posted_at",
            "cancelled_by",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
            "updated_at",
        ]

    def validate_customer(self, value):
        request = self.context["request"]
        user = request.user

        if user.company and value.company_id != user.company_id:
            raise serializers.ValidationError(
                "Selected customer does not belong to the user's company."
            )

        if value.partner_type not in ["customer", "both"]:
            raise serializers.ValidationError(
                "Selected partner is not a customer."
            )

        if self.instance is None or value != self.instance.customer:
            refuse_stopped(value)

        return value

    def validate_warehouse(self, value):
        if value is None:
            return value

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
