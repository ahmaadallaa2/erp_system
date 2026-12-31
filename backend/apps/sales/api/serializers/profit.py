from rest_framework import serializers

from apps.sales.services.profit import GROUPS

MONEY = {"max_digits": 20, "decimal_places": 2}
PROBLEMS = ("below_cost", "no_cost", "service")


class ProfitFiguresSerializer(serializers.Serializer):
    sales = serializers.DecimalField(**MONEY, help_text="Without VAT, after discounts and returns.")
    sales_with_cost = serializers.DecimalField(**MONEY)
    cost = serializers.DecimalField(**MONEY)
    profit = serializers.DecimalField(**MONEY, help_text="Of the sales with a known cost.")
    margin = serializers.DecimalField(max_digits=20, decimal_places=1, allow_null=True, help_text="Percent of those sales.")
    sales_without_cost = serializers.DecimalField(**MONEY, help_text="Services, and goods that left at no cost.")
    quantity = serializers.DecimalField(**MONEY)
    invoice_count = serializers.IntegerField()


class ProfitRowSerializer(ProfitFiguresSerializer):
    id = serializers.CharField(allow_null=True, help_text="Of the invoice, product, ...; the first day of a month.")
    name = serializers.CharField(allow_blank=True)
    code = serializers.CharField(allow_blank=True, help_text="SKU of a product, customer of an invoice.")
    date = serializers.DateField()


class _LedgerFigureSerializer(serializers.Serializer):
    report = serializers.DecimalField(**MONEY)
    ledger = serializers.DecimalField(**MONEY)
    other_days = serializers.DecimalField(**MONEY, help_text="Returns and cancellations, which the ledger counts on their own day.")
    other_entries = serializers.DecimalField(**MONEY, help_text="Entries that were not made by an invoice or a return.")
    difference = serializers.DecimalField(**MONEY, help_text="What is left. Zero, unless something is wrong.")


class LedgerComparisonSerializer(serializers.Serializer):
    sales = _LedgerFigureSerializer()
    cost = _LedgerFigureSerializer()


class ProfitPageSerializer(serializers.Serializer):
    """A page of rows, with the totals of all of them."""

    count = serializers.IntegerField()
    next = serializers.CharField(allow_null=True)
    previous = serializers.CharField(allow_null=True)
    results = ProfitRowSerializer(many=True)
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    totals = ProfitFiguresSerializer()
    ledger = LedgerComparisonSerializer(allow_null=True, help_text="`null` when the report is limited to a part of the sales.")


class ProfitLineSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    invoice = serializers.UUIDField()
    number = serializers.CharField()
    date = serializers.DateField()
    customer_name = serializers.CharField()
    product = serializers.UUIDField()
    product_name = serializers.CharField()
    sku = serializers.CharField()
    quantity = serializers.DecimalField(**MONEY)
    unit_price = serializers.DecimalField(**MONEY, help_text="After every discount, without VAT.")
    unit_cost = serializers.DecimalField(**MONEY, allow_null=True)
    sales = serializers.DecimalField(**MONEY)
    profit = serializers.DecimalField(**MONEY, allow_null=True)


class ProfitFilterSerializer(serializers.Serializer):
    by = serializers.ChoiceField(choices=list(GROUPS), default="product")
    problem = serializers.ChoiceField(choices=PROBLEMS, default="below_cost")
    customer = serializers.UUIDField(required=False)
    sales_rep = serializers.UUIDField(required=False)
    product = serializers.UUIDField(required=False)
    category = serializers.UUIDField(required=False)
