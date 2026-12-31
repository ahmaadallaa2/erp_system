from rest_framework import serializers

from apps.core.services.pictures import picture_url
from apps.inventory.models.category import Category
from apps.inventory.models.product import Product
from apps.inventory.models.unit import Unit
from apps.inventory.models.warehouse import Warehouse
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


class ProductSerializer(CostFieldsMixin, serializers.ModelSerializer):
    cost_fields = ("cost_price", "average_cost")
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
