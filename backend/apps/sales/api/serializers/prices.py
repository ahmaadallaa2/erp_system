from decimal import Decimal

from rest_framework import serializers

from apps.inventory.api.unit_lines import ProductUnitField
from apps.users.api.cost import CostFieldsMixin
from apps.inventory.models import Category, Product
from apps.partners.models import Partner
from apps.sales.api.price_field import PriceLevelField as LevelField
from apps.sales.models import CustomerPrice, PriceChange, PriceLevel, ProductPrice
from apps.sales.services.prices import PriceBook

PRICE = {"max_digits": 24, "decimal_places": 2}
ROUNDING = ["0.01", "0.05", "0.10", "0.25", "0.50", "1.00", "5.00", "10.00"]


class OfCompanyField(serializers.PrimaryKeyRelatedField):
    """A record of the company of the signed-in user. One of another company does not exist for them."""

    def __init__(self, model=None, **options):
        self.model = model
        super().__init__(**options)

    def get_queryset(self):
        return self.model.objects.filter(company=self.context["request"].user.company_id, is_deleted=False)


class PriceLevelSerializer(serializers.ModelSerializer):
    customer_count = serializers.IntegerField(read_only=True, default=0)
    price_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = PriceLevel
        fields = ["id", "name", "is_active", "customer_count", "price_count"]
        validators = []

    def validate_name(self, name):
        others = PriceLevel.objects.filter(company=self.context["request"].user.company_id, name=name)
        if others.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("A price level with this name already exists.")
        return name


class _PriceSerializer(serializers.ModelSerializer):
    product = OfCompanyField(Product)
    unit = ProductUnitField(required=False, allow_null=True, help_text="`null`: the unit of the product.")
    product_name = serializers.CharField(source="product.name", read_only=True)
    product_sku = serializers.CharField(source="product.sku", read_only=True)
    unit_name = serializers.SerializerMethodField()
    usual_price = serializers.SerializerMethodField(help_text="Without a level or an agreement.")

    fields_of_price = ["id", "product", "product_name", "product_sku", "unit", "unit_name", "price", "usual_price"]
    owner = ""

    def get_unit_name(self, row) -> str:
        return (row.unit.unit if row.unit else row.product.unit).name

    def get_usual_price(self, row) -> str:
        return str(PriceBook([]).of(row.product, row.unit).price)

    def validate(self, attrs):
        def value(name):
            return attrs[name] if name in attrs else getattr(self.instance, name, None)

        product, unit = value("product"), value("unit")
        if unit and unit.product_id != product.pk:
            raise serializers.ValidationError({"unit": "This unit belongs to another product."})
        same = self.Meta.model.objects.filter(product=product, unit=unit, **{self.owner: value(self.owner)})
        if same.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError({"product": "There is a price for this product and this unit already."})
        return attrs


class ProductPriceSerializer(_PriceSerializer):
    level = LevelField()
    level_name = serializers.CharField(source="level.name", read_only=True)
    owner = "level"

    class Meta:
        model = ProductPrice
        fields = [*_PriceSerializer.fields_of_price, "level", "level_name"]
        validators = []


class CustomerPriceSerializer(_PriceSerializer):
    customer = OfCompanyField(Partner)
    customer_name = serializers.CharField(source="customer.name", read_only=True)
    owner = "customer"

    class Meta:
        model = CustomerPrice
        fields = [*_PriceSerializer.fields_of_price, "customer", "customer_name"]
        validators = []

    def validate_customer(self, customer):
        if customer.partner_type not in ("customer", "both"):
            raise serializers.ValidationError("Selected partner is not a customer.")
        return customer


class SuggestedUnitSerializer(serializers.Serializer):
    unit = serializers.UUIDField(allow_null=True)
    factor = serializers.DecimalField(max_digits=10, decimal_places=2, help_text="Of today: a saved line keeps its own.")
    price = serializers.DecimalField(**PRICE)
    source = serializers.ChoiceField(choices=["customer", "level", "product"])
    minimum = serializers.DecimalField(**PRICE, allow_null=True)


class SuggestedSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    units = SuggestedUnitSerializer(many=True)


class SuggestionFilterSerializer(serializers.Serializer):
    customer = OfCompanyField(Partner, required=False)
    products = serializers.ListField(child=serializers.UUIDField(), max_length=500, help_text="Several, with commas.")

    def to_internal_value(self, data):
        chosen = {"products": [pk for pk in data.get("products", "").split(",") if pk]}
        if data.get("customer"):
            chosen["customer"] = data["customer"]
        return super().to_internal_value(chosen)


class ChangeSerializer(serializers.Serializer):
    level = LevelField(allow_null=True, default=None, help_text="`null`: the usual prices of the products.")
    category = OfCompanyField(Category, allow_null=True, default=None, help_text="With the categories inside it.")
    supplier = OfCompanyField(Partner, allow_null=True, default=None, help_text="Products that were bought from them.")
    from_sale_price = serializers.BooleanField(default=False, help_text="Work out the prices of the level from the usual ones.")
    method = serializers.ChoiceField(choices=PriceChange.Method.choices)
    value = serializers.DecimalField(max_digits=10, decimal_places=2, help_text="Percent or amount. Negative: a cut.")
    rounding = serializers.ChoiceField(choices=ROUNDING, default="0.01")

    def validate_rounding(self, value):
        return Decimal(value)

    def validate(self, attrs):
        if attrs["from_sale_price"] and attrs["level"] is None:
            raise serializers.ValidationError({"level": "Choose the price level."})
        if attrs["method"] == PriceChange.Method.PERCENT and attrs["value"] <= -100:
            raise serializers.ValidationError({"value": "The cut must be less than 100%."})
        return attrs


class ApplyChangeSerializer(ChangeSerializer):
    token = serializers.CharField(max_length=64, help_text="From the preview.")


class ChangeRowSerializer(serializers.Serializer):
    product = serializers.UUIDField(source="product.pk")
    product_name = serializers.CharField(source="product.name")
    product_sku = serializers.CharField(source="product.sku")
    unit_name = serializers.CharField()
    old_price = serializers.DecimalField(**PRICE, allow_null=True)
    new_price = serializers.DecimalField(**PRICE)


class PlannedRowSerializer(ChangeRowSerializer):
    old_price = serializers.DecimalField(source="old", **PRICE, allow_null=True)
    new_price = serializers.DecimalField(source="new", **PRICE)
    under_minimum = serializers.BooleanField(help_text="Under the lowest price of the product.")


class PreviewSerializer(serializers.Serializer):
    token = serializers.CharField()
    rows = PlannedRowSerializer(many=True)


class PriceChangeSerializer(CostFieldsMixin, serializers.ModelSerializer):
    # Who supplies the products of a change.
    cost_fields = ("supplier_name",)
    created_by_name = serializers.CharField(source="created_by.full_name", default=None)
    count = serializers.IntegerField()

    class Meta:
        model = PriceChange
        fields = [
            "id", "created_at", "created_by_name", "level_name", "category_name", "supplier_name", "from_sale_price", "method",
            "value", "rounding", "count",
        ]  # fmt: skip


class PriceChangeDetailSerializer(PriceChangeSerializer):
    lines = ChangeRowSerializer(many=True)

    class Meta(PriceChangeSerializer.Meta):
        fields = [*PriceChangeSerializer.Meta.fields, "lines"]
