from decimal import Decimal

from rest_framework import serializers

from apps.core.services.clock import dashboard_today
from apps.inventory.api.unit_lines import ProductUnitField, read_line
from apps.inventory.models import Product, Warehouse
from apps.orders.models import Order
from apps.partners.models import Partner
from apps.sales.api.rep_field import SalesRepMixin
from apps.users.api.branch_field import DocumentBranchMixin
from apps.users.roles import user_can_access_branch_id

KINDS = Order.Kind.choices
QUANTITY = {"max_digits": 10, "decimal_places": 2}
MONEY = {"max_digits": 12, "decimal_places": 2}
PARTNERS = {"sales": ("customer", "both"), "purchases": ("supplier", "both")}


class _NewLineSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    quantity = serializers.DecimalField(**QUANTITY, min_value=Decimal("0.01"), required=False)
    unit_price = serializers.DecimalField(**QUANTITY, min_value=Decimal("0"), required=False)
    unit = ProductUnitField(required=False, allow_null=True, default=None, help_text="`null`: the unit of the product.")
    entered_quantity = serializers.DecimalField(**QUANTITY, min_value=Decimal("0.01"), required=False, allow_null=True)
    entered_price = serializers.DecimalField(**QUANTITY, min_value=Decimal("0"), required=False, allow_null=True)
    discount_percent = serializers.DecimalField(
        max_digits=5, decimal_places=2, min_value=Decimal("0"), max_value=Decimal("100"), default=Decimal("0")
    )


def _warehouse(user, pk):
    warehouse = Warehouse.objects.filter(company=user.company, is_active=True, pk=pk).first()
    if warehouse is None or not user_can_access_branch_id(user, warehouse.branch_id):
        raise serializers.ValidationError("Selected warehouse is outside the user's branch access.")
    return warehouse


class WriteOrderSerializer(SalesRepMixin, DocumentBranchMixin, serializers.Serializer):
    kind = serializers.ChoiceField(choices=KINDS, help_text="`sales`: a quotation. `purchases`: a purchase order.")
    partner = serializers.UUIDField(help_text="The customer or the supplier.")
    warehouse = serializers.UUIDField(allow_null=True, default=None, help_text="The warehouse of its invoices.")
    date = serializers.DateField()
    until = serializers.DateField(allow_null=True, default=None, help_text="Valid until, or expected on.")
    has_vat = serializers.BooleanField(default=True)
    discount_amount = serializers.DecimalField(**MONEY, min_value=Decimal("0"), default=Decimal("0"))
    notes = serializers.CharField(max_length=5000, allow_blank=True, default="")
    lines = _NewLineSerializer(many=True, allow_empty=False, max_length=500)

    def validate_warehouse(self, value):
        return value and _warehouse(self.context["request"].user, value)

    def validate_partner(self, value):
        partner = Partner.objects.filter(company=self.context["request"].user.company, pk=value).first()
        if partner is None:
            raise serializers.ValidationError("Choose a customer or a supplier of the company.")
        return partner

    def rep_customer(self, attrs):
        return attrs["partner"] if attrs["kind"] == Order.Kind.SALES else None

    def validate(self, attrs):
        attrs = super().validate(attrs)
        company = self.context["request"].user.company
        if attrs["partner"].partner_type not in PARTNERS[attrs["kind"]]:
            raise serializers.ValidationError({"partner": "Choose a customer or a supplier of the company."})
        if attrs["until"] and attrs["until"] < attrs["date"]:
            raise serializers.ValidationError({"until": "This day is before the date of the document."})
        products = Product.objects.filter(company=company).in_bulk([line["product"] for line in attrs["lines"]])
        if len(products) != len(attrs["lines"]):
            raise serializers.ValidationError({"lines": "Each product appears once, and belongs to the company."})
        written = {line.product_id: line for line in self.instance.lines.all()} if self.instance else {}
        attrs["lines"] = [
            read_line({**line, "product": products[line["product"]]}, price="unit_price", written=written.get(line["product"]))
            for line in attrs["lines"]
        ]
        return attrs


class _InvoicedLineSerializer(serializers.Serializer):
    line = serializers.IntegerField()
    quantity = serializers.DecimalField(**QUANTITY, min_value=Decimal("0.01"))


class MakeInvoiceSerializer(serializers.Serializer):
    warehouse = serializers.UUIDField(required=False, allow_null=True, help_text="Default: the warehouse of the order.")
    lines = _InvoicedLineSerializer(many=True, allow_empty=False, max_length=500)

    def validate_warehouse(self, value):
        return value and _warehouse(self.context["request"].user, value)


class CloseOrderSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000, allow_blank=True, default="")


class OrderRowSerializer(serializers.ModelSerializer):
    partner_name = serializers.CharField(source="partner.name")
    branch_name = serializers.CharField(source="branch.name")
    progress = serializers.SerializerMethodField(help_text="How much of it is on invoices.")
    is_past = serializers.SerializerMethodField(help_text="Open, not finished, and `until` has passed.")

    class Meta:
        model = Order
        fields = [
            "id", "kind", "number", "status", "progress", "is_past", "date", "until", "partner", "partner_name", "branch",
            "branch_name", "total_amount",
        ]  # fmt: skip

    def get_progress(self, order) -> str:
        if order.status != Order.Status.DRAFT:
            if order.left <= 0:
                return "all"
            if order.left < sum(line.quantity for line in order.lines.all()):
                return "some"
        return "none"

    def get_is_past(self, order) -> bool:
        return bool(order.status == "open" and order.until and order.until < dashboard_today() and order.left > 0)


class _LineSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    product = serializers.UUIDField(source="product_id")
    product_name = serializers.CharField(source="product.name")
    product_sku = serializers.CharField(source="product.sku")
    product_type = serializers.CharField(source="product.product_type")
    unit_name = serializers.CharField(source="product.unit.name", default="")
    quantity = serializers.DecimalField(**QUANTITY)
    unit = serializers.UUIDField(source="unit_id")
    entered_unit_name = serializers.CharField(source="unit.unit.name", default=None)
    unit_factor = serializers.DecimalField(**QUANTITY)
    entered_quantity = serializers.DecimalField(**QUANTITY)
    entered_price = serializers.DecimalField(**QUANTITY)
    invoiced = serializers.DecimalField(**MONEY)
    left = serializers.DecimalField(**MONEY)
    unit_price = serializers.DecimalField(**QUANTITY)
    discount_percent = serializers.DecimalField(max_digits=5, decimal_places=2)
    discount_share = serializers.DecimalField(**MONEY)
    tax_category = serializers.CharField()
    tax_rate = serializers.DecimalField(max_digits=5, decimal_places=2)
    line_total = serializers.DecimalField(**MONEY)


class _InvoiceSerializer(serializers.Serializer):
    id = serializers.UUIDField(source="invoice.id")
    number = serializers.CharField(source="invoice.invoice_number")
    status = serializers.CharField(source="invoice.status")
    total_amount = serializers.DecimalField(source="invoice.total_amount", **MONEY)
    date = serializers.SerializerMethodField()

    def get_date(self, link) -> str:
        invoice = link.invoice
        return str(getattr(invoice, "date", None) or invoice.invoice_date)


class OrderSerializer(OrderRowSerializer):
    sales_rep_name = serializers.CharField(source="sales_rep.name", default=None)
    warehouse_name = serializers.CharField(source="warehouse.name", default=None)
    net_amount = serializers.DecimalField(**MONEY)
    opened_by_name = serializers.CharField(source="opened_by.full_name", default=None)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    lines = serializers.SerializerMethodField()
    invoices = serializers.SerializerMethodField()

    class Meta(OrderRowSerializer.Meta):
        fields = [
            *OrderRowSerializer.Meta.fields,
            "sales_rep", "sales_rep_name", "warehouse", "warehouse_name", "has_vat", "discount_amount", "net_amount", "tax_amount", "notes",
            "created_by_name", "opened_by_name", "opened_at", "closed_at", "closing_reason", "lines", "invoices",
        ]  # fmt: skip

    def get_lines(self, order) -> _LineSerializer(many=True):
        lines = order.lines.with_invoiced().select_related("product__unit", "unit__unit")
        return _LineSerializer(lines, many=True).data

    def get_invoices(self, order) -> _InvoiceSerializer(many=True):
        links = order.invoices.select_related("sales_invoice", "purchase_invoice")
        return _InvoiceSerializer([link for link in links if not link.invoice.is_deleted], many=True).data
