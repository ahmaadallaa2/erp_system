from decimal import Decimal

from rest_framework import serializers

from apps.inventory.api.lot_fields import LotsField
from apps.inventory.models import Warehouse
from apps.returns.models import InvoiceReturn
from apps.returns.services import FIELD, INVOICES, left_to_return
from apps.users.roles import scope_queryset_to_user_branch, user_can_access_branch_id

KINDS = InvoiceReturn.Kind.choices
QUANTITY = {"max_digits": 10, "decimal_places": 2}
MONEY = {"max_digits": 12, "decimal_places": 2}


def invoice_of(user, kind, pk):
    """The invoice, when the user may see it."""
    rows = INVOICES[kind].objects.filter(company=user.company, is_deleted=False)
    invoice = scope_queryset_to_user_branch(rows, user, "branch_id").filter(pk=pk).first()
    if invoice is None:
        raise serializers.ValidationError({"invoice": "Invoice not found."})
    return invoice


class _NewLineSerializer(serializers.Serializer):
    item = serializers.UUIDField(help_text="The line of the invoice.")
    quantity = serializers.DecimalField(**QUANTITY, min_value=Decimal("0.01"))
    lots = LotsField(default=list)


class WriteReturnSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=KINDS)
    invoice = serializers.UUIDField()
    date = serializers.DateField()
    reason = serializers.CharField(max_length=1000)
    warehouse = serializers.UUIDField(
        allow_null=True, default=None, help_text="`null`: the goods did not move, as when they are damaged."
    )
    lines = _NewLineSerializer(many=True, allow_empty=False, max_length=500)

    def validate(self, attrs):
        user = self.context["request"].user
        attrs["invoice"] = invoice = invoice_of(user, attrs["kind"], attrs["invoice"])
        if attrs["warehouse"]:
            warehouse = Warehouse.objects.filter(company=user.company, is_active=True, pk=attrs["warehouse"]).first()
            if warehouse is None or not user_can_access_branch_id(user, warehouse.branch_id):
                raise serializers.ValidationError({"warehouse": "Selected warehouse is outside the user's branch access."})
            attrs["warehouse"] = warehouse
        items = {i.pk: i for i in invoice.items.select_related("product")}
        quantities, named = {}, {}
        for line in attrs.pop("lines"):
            item = items.get(line["item"])
            if item is None or item in quantities:
                raise serializers.ValidationError({"lines": "Each line names one line of the invoice, once."})
            quantities[item], named[item] = line["quantity"], line["lots"]
        attrs["quantities"], attrs["named"] = quantities, named
        return attrs


class ReturnableLineSerializer(serializers.Serializer):
    """A line of the invoice, and what of it can still be returned."""

    item = serializers.UUIDField(source="pk")
    product = serializers.UUIDField(source="product_id")
    product_name = serializers.CharField(source="product.name")
    product_sku = serializers.CharField(source="product.sku")
    unit_name = serializers.CharField(source="product.unit.name", default="")
    tracking = serializers.CharField(source="product.tracking")
    tracked_on = serializers.CharField(source="product.tracked_on")
    lots = serializers.SerializerMethodField(help_text="The numbers of the invoice that can still come back.")
    is_service = serializers.SerializerMethodField()
    quantity = serializers.DecimalField(**QUANTITY)
    left = serializers.SerializerMethodField()
    line_total = serializers.DecimalField(**MONEY)
    tax_rate = serializers.DecimalField(max_digits=5, decimal_places=2)

    def get_lots(self, item) -> list[dict]:
        left = self.context.get("lots", {}).get(item.product_id, {})
        ends = self.context.get("expiry", {}).get(item.product_id, {})
        return [{"number": number, "quantity": str(quantity), "expires_on": ends.get(number)} for number, quantity in left.items()]

    def get_left(self, item) -> str:
        return str(left_to_return(item))

    def get_is_service(self, item) -> bool:
        return item.product.product_type == "service"


class ReturnRowSerializer(serializers.ModelSerializer):
    partner_name = serializers.SerializerMethodField()
    invoice = serializers.SerializerMethodField()
    invoice_number = serializers.SerializerMethodField()
    branch_name = serializers.CharField(source="branch.name")

    class Meta:
        model = InvoiceReturn
        fields = [
            "id", "kind", "number", "status", "date", "partner_name", "invoice", "invoice_number", "branch_name",
            "total_amount",
        ]  # fmt: skip

    def get_partner_name(self, document) -> str:
        return document.partner.name

    def get_invoice(self, document) -> str:
        return str(getattr(document, f"{FIELD[document.kind]}_id"))

    def get_invoice_number(self, document) -> str:
        return document.invoice.invoice_number


class _LineSerializer(serializers.Serializer):
    item = serializers.SerializerMethodField()
    product_name = serializers.CharField(source="product.name")
    product_sku = serializers.CharField(source="product.sku")
    unit_name = serializers.CharField(source="product.unit.name", default="")
    quantity = serializers.DecimalField(**QUANTITY)
    lots = serializers.JSONField()
    tracking = serializers.CharField(source="product.tracking")
    tracked_on = serializers.CharField(source="product.tracked_on")
    net_amount = serializers.DecimalField(**MONEY)
    tax_category = serializers.CharField()
    tax_rate = serializers.DecimalField(max_digits=5, decimal_places=2)

    def get_item(self, line) -> str:
        return str(line.sales_item_id or line.purchase_item_id)


class ReturnSerializer(ReturnRowSerializer):
    partner = serializers.SerializerMethodField()
    sales_rep_name = serializers.CharField(source="sales_rep.name", default=None)
    warehouse_name = serializers.CharField(source="warehouse.name", default=None)
    net_amount = serializers.DecimalField(**MONEY)
    refundable = serializers.SerializerMethodField(help_text="What the partner can be refunded, or can refund, now.")
    posted_by_name = serializers.CharField(source="posted_by.full_name", default=None)
    lines = _LineSerializer(many=True)

    class Meta(ReturnRowSerializer.Meta):
        fields = [
            *ReturnRowSerializer.Meta.fields,
            "partner", "sales_rep", "sales_rep_name", "branch", "warehouse", "warehouse_name", "reason", "net_amount", "tax_amount", "journal_entry",
            "stock_transaction", "refundable", "posted_by_name", "posted_at", "created_at", "lines",
        ]  # fmt: skip

    def get_refundable(self, document) -> str:
        owes = document.partner.owes
        return str(max(Decimal("0.00"), min(document.total_amount, -owes if document.kind == "sales" else owes)))

    def get_partner(self, document) -> str:
        return str(document.partner.pk)
