from django.db import transaction
from rest_framework import serializers

from apps.core.services.pictures import picture_url
from apps.inventory.models.category import Category
from apps.inventory.models.product import Product
from apps.core.models.audit import AuditLog
from apps.core.models.base import log_change
from apps.core.services.activity import DETAIL
from apps.inventory.models.attribute import ProductAttribute, ProductAttributeValue
from apps.inventory.models.product_unit import ProductUnit
from apps.inventory.models.unit import Unit
from apps.inventory.models.warehouse import Warehouse
from apps.inventory.services import lots
from apps.partners.models import Partner
from apps.users.api.cost import CostFieldsMixin
from apps.users.roles import user_can_access_branch_id


class UnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = Unit
        fields = [
            "id",
            "name",
            "short_name",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
        ]


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = [
            "id",
            "name",
            "parent",
            "description",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
        ]

    def get_fields(self):
        fields = super().get_fields()
        # A category of another company is reported like one that does not exist.
        request = self.context.get("request")
        company = getattr(getattr(request, "user", None), "company", None)
        fields["parent"].queryset = Category.objects.filter(is_deleted=False, company=company)
        return fields

    def validate(self, attrs):
        # The database constraint lets a name repeat at the top level, where parent is NULL.
        name = attrs.get("name", getattr(self.instance, "name", None))
        parent = attrs["parent"] if "parent" in attrs else getattr(self.instance, "parent", None)
        same = Category.objects.filter(
            is_deleted=False,
            company=self.context["request"].user.company,
            name=name,
            parent=parent,
        )
        if self.instance:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError({"name": "A category with this name already exists here."})
        return attrs


class ProductUnitSerializer(serializers.ModelSerializer):
    """Another unit of a product. Whoever may change the product may change its units."""

    unit_name = serializers.CharField(source="unit.name", read_only=True)

    class Meta:
        model = ProductUnit
        fields = ["id", "product", "unit", "unit_name", "factor", "barcode", "sale_price", "is_active"]
        validators = []

    def validate_product(self, product):
        if product.company_id != self.context["request"].user.company_id:
            raise serializers.ValidationError("Selected product does not belong to the user's company.")
        if self.instance and product != self.instance.product:
            raise serializers.ValidationError("A unit stays with its product.")
        return product

    def validate(self, attrs):
        def value(name):
            return attrs[name] if name in attrs else getattr(self.instance, name, None)

        product, unit, others = value("product"), value("unit"), ProductUnit.objects.all()
        if self.instance and unit.pk != self.instance.unit_id:
            # It would rename the unit on documents that are printed already.
            raise serializers.ValidationError({"unit": "This does not change. Close the unit and add another one."})
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if unit.pk == product.unit_id:
            raise serializers.ValidationError({"unit": "This is the unit of the product itself."})
        if others.filter(product=product, unit=unit).exists():
            raise serializers.ValidationError({"unit": "The product has this unit already."})
        barcode = value("barcode")
        if barcode and "barcode" in attrs:
            # A scanner has to find one thing.
            products = Product.objects.filter(company=product.company_id, barcode=barcode, is_deleted=False)
            units = others.filter(product__company=product.company_id, product__is_deleted=False, barcode=barcode)
            if products.exists() or units.exists():
                raise serializers.ValidationError({"barcode": "This barcode is on another product or unit."})
        return attrs


class ProductAttributeSerializer(serializers.ModelSerializer):
    product_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = ProductAttribute
        fields = ["id", "name", "is_active", "product_count"]
        validators = []

    def validate_name(self, name):
        others = ProductAttribute.objects.filter(company=self.context["request"].user.company_id, name=name)
        if others.exclude(pk=getattr(self.instance, "pk", None)).exists():
            raise serializers.ValidationError("A detail with this name already exists.")
        return name


class _SupplierField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        company = self.context["request"].user.company_id
        suppliers = Partner.objects.filter(company=company, partner_type__in=("supplier", "both"))
        product = getattr(self.parent, "instance", None)
        if isinstance(product, Product) and product.main_supplier_id:
            # One that was deleted or became a customer since stays, or the product could not be saved any more.
            return suppliers | Partner.all_objects.filter(pk=product.main_supplier_id)
        return suppliers


class ProductSerializer(CostFieldsMixin, serializers.ModelSerializer):
    # Who supplies a product is told to the same people as its cost.
    cost_fields = ("cost_price", "average_cost", "main_supplier", "main_supplier_name")
    unit_name = serializers.CharField(source="unit.name", read_only=True)
    main_supplier = _SupplierField(required=False, allow_null=True)
    main_supplier_name = serializers.CharField(source="main_supplier.name", read_only=True, default=None)
    attributes = serializers.DictField(
        child=serializers.CharField(max_length=200, allow_blank=True), required=False, write_only=True,
        help_text="{id of a detail: value}. An empty value takes it away; one that is not sent stays.",
    )  # fmt: skip
    units = ProductUnitSerializer(many=True, read_only=True, help_text="Other units: `/api/inventory/product-units/`.")
    image = serializers.SerializerMethodField(help_text="Address for an <img>. Set it with `PUT …/{id}/picture/`.")

    class Meta:
        model = Product
        fields = [
            "id",
            "company",
            "category",
            "unit",
            "name",
            "sku",
            "barcode",
            "product_type",
            "image",
            "description",
            "cost_price",
            "average_cost",
            "sale_price",
            "minimum_price",
            "maximum_stock",
            "tracking",
            "tracked_on",
            "part_number",
            "brand",
            "origin_country",
            "size",
            "color",
            "main_supplier",
            "main_supplier_name",
            "attributes",
            "unit_name",
            "units",
            "tax_category",
            "tax_reason",
            "reorder_point",
            "income_account",
            "expense_account",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "company",
            "sku",
            "created_at",
            "updated_at",
        ]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        sale, least = (attrs.get(name, getattr(self.instance, name, None)) for name in ("sale_price", "minimum_price"))
        if {"sale_price", "minimum_price"} & set(attrs) and sale and least and least > sale:
            before = self.instance and (self.instance.sale_price, self.instance.minimum_price)
            if (sale, least) != before:
                raise serializers.ValidationError({"minimum_price": "The lowest price is more than the sale price."})

        def value(name):
            return attrs[name] if name in attrs else getattr(self.instance, name, Product._meta.get_field(name).default)

        if value("tracking") != Product.Tracking.NONE and value("product_type") == "service":
            raise serializers.ValidationError({"tracking": "A service has no stock, so it has no numbers."})
        if value("tracking") == Product.Tracking.SERIAL and value("tracked_on") == Product.TrackedOn.IN:
            # A piece that leaves without its number would stay in stock on paper, and could be sold again.
            raise serializers.ValidationError({"tracked_on": "A serial number is written when the goods leave, too."})
        if self.instance:
            self._check_tracking(self.instance, attrs)
        return attrs

    @staticmethod
    def _check_tracking(product, values):
        way = [values.get(name, getattr(product, name)) for name in ("tracking", "tracked_on")]
        refusal = way != [product.tracking, product.tracked_on] and lots.refuse_tracking(product, *way)
        if refusal:
            raise serializers.ValidationError({"tracking": refusal})

    def validate_attributes(self, values):
        known = {str(pk) for pk in ProductAttribute.objects.filter(company=self.context["request"].user.company_id).values_list("pk", flat=True)}
        if not set(values) <= known:
            raise serializers.ValidationError("Choose details of the company.")
        return values

    @transaction.atomic
    def create(self, values):
        details = values.pop("attributes", {})
        return self._with_details(super().create(values), details)

    @transaction.atomic
    def update(self, product, values):
        details = values.pop("attributes", {})
        if any(name in values and values[name] != getattr(product, name) for name in ("tracking", "tracked_on")):
            self._check_tracking(lots.lock_for_tracking(product), values)
        return self._with_details(super().update(product, values), details)

    @staticmethod
    def _with_details(product, details):
        before = {str(row.attribute_id): row.value for row in ProductAttributeValue.objects.filter(product=product)}
        changes = {pk: value.strip() for pk, value in details.items() if value.strip() != before.get(pk, "")}
        # Locked, so that none of them is deleted meanwhile.
        kept = ProductAttribute.objects.select_for_update(no_key=True).filter(pk__in=changes)
        names = {str(pk): name for pk, name in kept.values_list("pk", "name")}
        if len(names) < len(changes):
            raise serializers.ValidationError({"attributes": "This detail was deleted."})
        for attribute, value in changes.items():
            if value:
                ProductAttributeValue.objects.update_or_create(
                    product=product, attribute_id=attribute, defaults={"value": value}
                )
            else:
                ProductAttributeValue.objects.filter(product=product, attribute=attribute).delete()
        if changes:
            # The company chose these names, so they are kept apart from those of fields.
            told = {f"{DETAIL}{names[pk]}": {"old": before.get(pk, ""), "new": value} for pk, value in changes.items()}
            log_change(product, AuditLog.ACTION_UPDATE, told)
        if details:
            getattr(product, "_prefetched_objects_cache", {}).pop("attribute_values", None)
        return product

    def to_representation(self, product):
        data = super().to_representation(product)
        data["attributes"] = {str(row.attribute_id): row.value for row in product.attribute_values.all()}
        return data

    def validate_barcode(self, barcode):
        others = ProductUnit.objects.filter(product__company=self.context["request"].user.company_id, product__is_deleted=False)
        # Products that share one from before keep it: only a new one is refused.
        if barcode and barcode != getattr(self.instance, "barcode", None):
            others_too = Product.objects.filter(company=self.context["request"].user.company_id, barcode=barcode, is_deleted=False)
            if others_too.exclude(pk=getattr(self.instance, "pk", None)).exists():
                raise serializers.ValidationError("This barcode is on another product or unit.")
        if barcode and others.filter(barcode=barcode).exists():
            raise serializers.ValidationError("This barcode is on another product or unit.")
        return barcode

    def validate_unit(self, unit):
        # The factors of the other units, and the stock, are counted in this one.
        if self.instance and unit.pk != self.instance.unit_id and self.instance.units.exists():
            raise serializers.ValidationError("The product has other units, so its own unit cannot change.")
        return unit

    def get_image(self, product) -> str | None:
        return picture_url(product.image)


class WarehouseSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source="branch.name", read_only=True)

    class Meta:
        model = Warehouse
        fields = [
            "id",
            "company",
            "name",
            "code",
            "warehouse_type",
            "branch",
            "branch_name",
            "keeper",
            "address",
            "is_active",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "company",
            "code",
            "created_at",
            "updated_at",
        ]

    def validate_branch(self, value):
        user = self.context["request"].user

        if value.company_id != user.company_id:
            raise serializers.ValidationError("Selected branch does not belong to the user's company.")

        if not user_can_access_branch_id(user, value.id):
            raise serializers.ValidationError("Selected branch is outside the user's branch access.")

        return value
