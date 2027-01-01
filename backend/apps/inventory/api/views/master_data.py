from django.db import transaction
from django.db.models.deletion import ProtectedError, RestrictedError
from django.db.models import CharField, Count, Exists, OuterRef, Q, StringAgg, Subquery, Value
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from drf_spectacular.utils import (
    extend_schema_view,
    extend_schema,
    OpenApiParameter,
    OpenApiTypes,
)

from apps.inventory.services import lots
from apps.inventory.models.category import Category
from apps.inventory.models.product import Product
from apps.inventory.models.attribute import ProductAttribute, ProductAttributeValue
from apps.inventory.models.product_unit import ProductUnit
from apps.inventory.models.unit import Unit
from apps.inventory.models.warehouse import Warehouse
from apps.core.api import lists
from apps.core.models.audit import AuditLog
from apps.core.models.base import log_change
from apps.core.api.pagination import OptionalPagination
from apps.core.api.pictures import PictureSerializer, PictureUrlSerializer, write_picture
from apps.core.services.locks import lock
from apps.partners.models import Partner
from apps.users.api.cost import sees_cost
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember
from apps.users.roles import has_erp_action_permission, user_can_access_branch_id
from ..serializers import CategorySerializer, ProductAttributeSerializer, ProductSerializer, ProductUnitSerializer, UnitSerializer, WarehouseSerializer

MOST_IDS = 100


@extend_schema_view(
    list=extend_schema(
        summary="List units",
        description="Retrieve units.",
        tags=["Inventory - Master Data"],
        parameters=[
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Search by unit name.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve unit",
        description="Retrieve a single unit by ID.",
        tags=["Inventory - Master Data"],
    ),
    create=extend_schema(
        summary="Create unit",
        description="Create a new unit.",
        tags=["Inventory - Master Data"],
    ),
    update=extend_schema(
        summary="Update unit",
        description="Update an existing unit.",
        tags=["Inventory - Master Data"],
    ),
    partial_update=extend_schema(
        summary="Partially update unit",
        description="Partially update an existing unit.",
        tags=["Inventory - Master Data"],
    ),
    destroy=extend_schema(
        summary="Delete unit",
        description="Delete an existing unit.",
        tags=["Inventory - Master Data"],
    ),
)
class UnitViewSet(viewsets.ModelViewSet):
    serializer_class = UnitSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # Every signed-in user reads units, also one without a role.
        if self.request.method in SAFE_METHODS:
            return [IsAuthenticated()]
        return [IsAuthenticated(), HasERPResourcePermission()]
    erp_resource = "inventory.unit"

    def get_queryset(self):
        qs = Unit.objects.filter(is_deleted=False).order_by("name")

        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(name__icontains=search)

        return qs


@extend_schema_view(
    list=extend_schema(
        summary="List product categories",
        description="Categories of the user's company. `parent` builds the tree; it is null at the top level.",
        tags=["Inventory - Master Data"],
        parameters=[
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Search by category name.",
            ),
        ],
    ),
    retrieve=extend_schema(summary="Retrieve product category", tags=["Inventory - Master Data"]),
    create=extend_schema(summary="Create product category", tags=["Inventory - Master Data"]),
    update=extend_schema(summary="Update product category", tags=["Inventory - Master Data"]),
    partial_update=extend_schema(summary="Partially update product category", tags=["Inventory - Master Data"]),
    destroy=extend_schema(
        summary="Delete product category",
        description="Refused while the category still has products or subcategories.",
        tags=["Inventory - Master Data"],
    ),
)
class CategoryViewSet(viewsets.ModelViewSet):
    serializer_class = CategorySerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "inventory.category"

    def get_permissions(self):
        return [permission() for permission in [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]]

    def get_queryset(self):
        qs = Category.objects.filter(is_deleted=False, company=self.request.user.company).order_by("name")

        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(name__icontains=search)

        return qs

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)

    def perform_destroy(self, instance):
        # The delete is a soft one, so the database does not clear these links.
        if Product.objects.filter(category=instance, is_deleted=False).exists():
            raise ValidationError("The category still has products. Move them to another category first.")
        if Category.objects.filter(parent=instance, is_deleted=False).exists():
            raise ValidationError("The category still has subcategories. Move or delete them first.")
        instance.delete()


# All the barcodes of the units of a product in one text, so that a search finds the product once.
UNIT_BARCODES = Subquery(
    ProductUnit.objects.filter(product=OuterRef("pk")).order_by().values("product").annotate(all=StringAgg("barcode", Value(" "))).values("all"),
    output_field=CharField(),
)


@extend_schema(tags=["Inventory - Master Data"])
class ProductAttributeViewSet(viewsets.ModelViewSet):
    """Details of products that the company added. Whoever may change products may change them."""

    serializer_class = ProductAttributeSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "inventory.product"
    erp_lines = True
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        rows = ProductAttribute.objects.filter(company=self.request.user.company)
        return rows.annotate(product_count=Count("values", filter=Q(values__product__is_deleted=False))).order_by("name", "id")

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)

    @transaction.atomic
    def perform_destroy(self, instance):
        log_change(instance, AuditLog.ACTION_DELETE, {"name": {"new": instance.name}})
        instance.delete()


@extend_schema(tags=["Inventory - Master Data"])
class ProductUnitViewSet(viewsets.ModelViewSet):
    serializer_class = ProductUnitSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "inventory.product"
    erp_lines = True
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        rows = ProductUnit.objects.filter(product__company=self.request.user.company, product__is_deleted=False)
        product = self.request.query_params.get("product")
        if product:
            rows = rows.filter(product=lists.uuid_parameter("product", product))
        return rows.select_related("product__unit", "unit").order_by("product__name", "factor", "id")

    @transaction.atomic
    def perform_update(self, serializer):
        # Read again: a change of many prices may have been applied meanwhile.
        lock(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        try:
            with transaction.atomic():
                log_change(instance, AuditLog.ACTION_DELETE, {"label": {"new": instance.label}})
                instance.delete()
        except (ProtectedError, RestrictedError) as error:
            raise ValidationError("This unit is on documents or price lists. Close the unit instead.") from error


@extend_schema_view(
    list=extend_schema(
        summary="List products",
        description="Retrieve products for the authenticated user's company.",
        tags=["Inventory - Master Data"],
        parameters=[
            OpenApiParameter(
                name="product_type",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["storable", "service", "consumable"],
                description="Filter by product type.",
            ),
            OpenApiParameter(
                name="category",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter by category ID.",
            ),
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Search by product name, SKU or barcode.",
            ),
            lists.ACTIVE_PARAMETER,
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve product",
        description="Retrieve a single product by ID.",
        tags=["Inventory - Master Data"],
    ),
    create=extend_schema(
        summary="Create product",
        description="Create a new product for the authenticated user's company.",
        tags=["Inventory - Master Data"],
    ),
    update=extend_schema(
        summary="Update product",
        description="Update an existing product.",
        tags=["Inventory - Master Data"],
    ),
    partial_update=extend_schema(
        summary="Partially update product",
        description="Partially update an existing product.",
        tags=["Inventory - Master Data"],
    ),
    destroy=extend_schema(
        summary="Delete product",
        description="Delete an existing product.",
        tags=["Inventory - Master Data"],
    ),
)
class ProductViewSet(viewsets.ModelViewSet):
    serializer_class = ProductSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "inventory.product"
    erp_verbs = {"picture": "edit"}
    pagination_class = OptionalPagination

    def get_permissions(self):
        return [permission() for permission in [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]]

    def get_queryset(self):
        user = self.request.user

        qs = Product.objects.filter(
            is_deleted=False,
            company=user.company,
        ).order_by("name", "id")

        product_type = self.request.query_params.get("product_type")
        if product_type in ["storable", "service", "consumable"]:
            qs = qs.filter(product_type=product_type)

        # PostgreSQL holds no NUL in a text, so nothing has one.
        params = {name: value.replace("\0", "") for name, value in self.request.query_params.items()}
        for name in ("brand", "size", "color", "origin_country"):
            if params.get(name):
                qs = qs.filter(**{name: params[name]})
        if params.get("main_supplier") and sees_cost({"request": self.request}):
            qs = qs.filter(main_supplier=lists.uuid_parameter("main_supplier", params["main_supplier"]))
        if params.get("attribute"):
            pk, _, value = params["attribute"].partition(":")
            pk = lists.uuid_parameter("attribute", pk)
            qs = qs.filter(Exists(ProductAttributeValue.objects.filter(product=OuterRef("pk"), attribute=pk, value=value)))

        category_id = self.request.query_params.get("category")
        if category_id:
            qs = qs.filter(category_id=category_id)

        ids = self.request.query_params.get("ids")
        if ids:
            ids = [lists.uuid_parameter("ids", pk) for pk in ids.split(",")]
            if len(ids) > MOST_IDS:
                raise ValidationError({"ids": f"Ask for at most {MOST_IDS} products at once."})
            qs = qs.filter(pk__in=ids)

        qs = lists.active(qs, self.request.query_params.get("is_active"))
        qs = lists.search(qs.alias(unit_barcodes=UNIT_BARCODES), self.request.query_params.get("search"), "name", "sku", "barcode", "part_number", "brand", "unit_barcodes")
        return qs.select_related("unit", "main_supplier").prefetch_related("units__unit", "attribute_values")

    def perform_create(self, serializer):
        user = self.request.user

        if not user.company:
            raise ValidationError("Authenticated user is not assigned to a company.")

        serializer.save(company=user.company)

    @transaction.atomic
    def perform_update(self, serializer):
        # Read again: a purchase that was posted meanwhile has changed the average cost.
        # A posting locks the balances before the product, so a change of the tracking does too.
        if {"tracking", "tracked_on"} & serializer.validated_data.keys():
            lots.lock_for_tracking(serializer.instance)
        lock(serializer.instance)
        serializer.save()

    @extend_schema(
        summary="The values products have, to choose a filter from",
        tags=["Inventory - Master Data"],
        responses={200: {"type": "object", "additionalProperties": {"type": "array", "items": {"type": "object"}}}},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def values(self, request):
        products = Product.objects.filter(company=request.user.company, is_deleted=False).order_by()
        found = {
            name: [{"value": value, "label": value} for value in sorted(products.exclude(**{name: ""}).values_list(name, flat=True).distinct())]
            for name in ("brand", "size", "color", "origin_country")
        }
        suppliers = products.filter(main_supplier__is_deleted=False).values_list("main_supplier", "main_supplier__name").distinct()
        if sees_cost({"request": request}):
            found["main_supplier"] = [{"value": str(pk), "label": name} for pk, name in sorted(suppliers, key=lambda row: row[1])]
        details = ProductAttributeValue.objects.filter(product__in=products).order_by()
        for attribute, value in sorted(details.values_list("attribute_id", "value").distinct(), key=lambda row: row[1]):
            found.setdefault(str(attribute), []).append({"value": value, "label": value})
        return Response(found)

    @extend_schema(
        summary="Suppliers to choose the main one from",
        description="Names only, for whoever may change products: they need not read the partners.",
        tags=["Inventory - Master Data"],
        parameters=[lists.SEARCH_PARAMETER],
        responses={200: {"type": "array", "items": {"type": "object", "properties": {"id": {"type": "string"}, "name": {"type": "string"}, "code": {"type": "string"}}}}},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def suppliers(self, request):
        if not has_erp_action_permission(request.user, "inventory.product.edit"):
            raise PermissionDenied()
        rows = Partner.objects.filter(company=request.user.company, partner_type__in=("supplier", "both"), is_active=True)
        rows = lists.search(rows, request.query_params.get("search"), "name", "code").order_by("name", "id")
        return Response(list(rows.values("id", "name", "code")[:25]))

    @extend_schema(
        summary="Set or remove the picture of a product",
        tags=["Inventory - Master Data"],
        request={"multipart/form-data": PictureSerializer},
        responses=PictureUrlSerializer,
    )
    @action(detail=True, methods=["put", "delete"], parser_classes=[MultiPartParser])
    def picture(self, request, pk=None):
        return write_picture(request, self.get_object(), "image", 800)


@extend_schema_view(
    list=extend_schema(
        summary="List warehouses",
        description="Retrieve warehouses for the authenticated user's company.",
        tags=["Inventory - Master Data"],
        parameters=[
            OpenApiParameter(
                name="branch",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter by branch ID.",
            ),
            OpenApiParameter(
                name="warehouse_type",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["main", "sub"],
                description="Filter by warehouse type.",
            ),
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Search by warehouse name.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve warehouse",
        description="Retrieve a single warehouse by ID.",
        tags=["Inventory - Master Data"],
    ),
    create=extend_schema(
        summary="Create warehouse",
        description="Create a new warehouse for the authenticated user's company.",
        tags=["Inventory - Master Data"],
    ),
    update=extend_schema(
        summary="Update warehouse",
        description="Update an existing warehouse.",
        tags=["Inventory - Master Data"],
    ),
    partial_update=extend_schema(
        summary="Partially update warehouse",
        description="Partially update an existing warehouse.",
        tags=["Inventory - Master Data"],
    ),
    destroy=extend_schema(
        summary="Delete warehouse",
        description="Delete an existing warehouse.",
        tags=["Inventory - Master Data"],
    ),
)
class WarehouseViewSet(viewsets.ModelViewSet):
    serializer_class = WarehouseSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "inventory.warehouse"

    def get_permissions(self):
        return [permission() for permission in [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]]

    def get_queryset(self):
        user = self.request.user

        qs = Warehouse.objects.filter(
            is_deleted=False,
            company=user.company,
        ).select_related("branch").order_by("branch__name", "name")

        branch_id = self.request.query_params.get("branch")
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        warehouse_type = self.request.query_params.get("warehouse_type")
        if warehouse_type in ["main", "sub"]:
            qs = qs.filter(warehouse_type=warehouse_type)

        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(name__icontains=search)

        return qs

    def check_object_permissions(self, request, obj):
        super().check_object_permissions(request, obj)

        # Everyone in the company can read a warehouse; writing needs access to its branch.
        if request.method not in SAFE_METHODS and not user_can_access_branch_id(request.user, obj.branch_id):
            self.permission_denied(request, message="User does not have access to this branch.")

    def perform_create(self, serializer):
        user = self.request.user

        if not user.company:
            raise ValidationError("Authenticated user is not assigned to a company.")

        branch = serializer.validated_data.get("branch") or user.branch

        if not branch:
            raise ValidationError({"branch": "Branch is required."})

        if branch.company_id != user.company_id:
            raise ValidationError(
                {"branch": "Selected branch does not belong to the user's company."}
            )

        serializer.save(
            company=user.company,
            branch=branch,
        )
