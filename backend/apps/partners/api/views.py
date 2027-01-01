from decimal import Decimal

from django.db import transaction
from django.db.models import DecimalField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from rest_framework import viewsets
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.exceptions import ValidationError
from rest_framework.decorators import action
from rest_framework.response import Response

from drf_spectacular.utils import (
    extend_schema,
    extend_schema_view,
    OpenApiParameter,
    OpenApiTypes,
)

from apps.core.api import lists, rows
from apps.core.api.pagination import DefaultPagination, OptionalPagination
from apps.core.services.locks import lock
from apps.partners.models import Partner
from apps.accounting.models.entry import JournalItem
from apps.partners.services.statement import statement
from apps.sales.services.customers import bought
from apps.users.api.permissions import HasERPActionPermission, HasERPResourcePermission, IsCompanyMember, report_branch
from .serializers import BoughtSerializer, PartnerSerializer
from .statement import CanReadStatements, PeriodSerializer, StatementSerializer


BOUGHT_ORDER = ["name", "last_date", "last_price", "quantity", "total"]


class CanReadSales(HasERPActionPermission):
    action = "sales.invoice.view"


def with_balance_totals(queryset):
    """Load what Partner.current_balance adds up together with the partners."""

    def total(column):
        lines = (
            JournalItem.objects.filter(partner=OuterRef("pk"), entry__status="posted")
            .order_by()
            .values("partner")
            .annotate(total=Sum(column))
            .values("total")
        )
        money = DecimalField(max_digits=20, decimal_places=2)
        return Coalesce(Subquery(lines, output_field=money), Value(Decimal("0.00")), output_field=money)

    return queryset.annotate(posted_debit=total("debit"), posted_credit=total("credit"))


@extend_schema_view(
    list=extend_schema(
        summary="List partners",
        description=(
            "Retrieve a list of partners for the authenticated user's company. "
            "Results can be filtered by partner type and searched by name."
        ),
        tags=["Partners"],
        parameters=[
            OpenApiParameter(
                name="partner_type",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["customer", "supplier", "both"],
                description="Filter partners by type.",
            ),
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Search by name, code, phone or mobile.",
            ),
            lists.ACTIVE_PARAMETER,
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve partner",
        description="Retrieve a single partner by ID for the authenticated user's company.",
        tags=["Partners"],
    ),
    create=extend_schema(
        summary="Create partner",
        description="Create a new partner under the authenticated user's company.",
        tags=["Partners"],
    ),
    update=extend_schema(
        summary="Update partner",
        description="Update an existing partner.",
        tags=["Partners"],
    ),
    partial_update=extend_schema(
        summary="Partially update partner",
        description="Partially update an existing partner.",
        tags=["Partners"],
    ),
    destroy=extend_schema(
        summary="Delete partner",
        description=(
            "Delete a partner record. "
            "Actual behavior depends on model/view logic implemented in the project."
        ),
        tags=["Partners"],
    ),
)
class PartnerViewSet(viewsets.ModelViewSet):
    serializer_class = PartnerSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "partners.partner"
    pagination_class = OptionalPagination

    def get_permissions(self):
        if self.action == "bought":
            return [IsAuthenticated(), IsCompanyMember(), CanReadSales()]
        if self.action == "statement":
            return [IsAuthenticated(), IsCompanyMember(), CanReadStatements()]
        return [permission() for permission in [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]]

    def get_queryset(self):
        user = self.request.user

        qs = Partner.objects.filter(
            is_deleted=False,
            company=user.company,
        ).select_related("sales_rep", "price_level", "category").order_by("name", "id")

        if self.detail:
            # The filters are for lists: what is searched for among the products of a customer is not their name.
            return with_balance_totals(qs) if self.request.method in SAFE_METHODS else qs

        partner_type = self.request.query_params.get("partner_type")
        if partner_type in ["customer", "supplier", "both"]:
            qs = qs.filter(partner_type=partner_type)

        category = self.request.query_params.get("category")
        if category:
            qs = qs.filter(category=lists.uuid_parameter("category", category))
        if self.request.query_params.get("sales_stopped") in ("true", "false"):
            qs = qs.filter(sales_stopped=self.request.query_params["sales_stopped"] == "true")

        qs = lists.active(qs, self.request.query_params.get("is_active"))
        qs = lists.search(qs, self.request.query_params.get("search"), "name", "code", "phone", "mobile")

        if self.request.method in SAFE_METHODS:
            qs = with_balance_totals(qs)  # one query for all balances, not one per partner

        return qs

    def perform_create(self, serializer):
        user = self.request.user

        if not user.company:
            raise ValidationError("Authenticated user is not assigned to a company.")

        serializer.save(company=user.company)

    def perform_update(self, serializer):
        with transaction.atomic():
            lock(serializer.instance)
            serializer.save()

    @extend_schema(
        summary="List customers",
        description=(
            "Retrieve partners that can act as customers "
            "(partner_type = customer or both)."
        ),
        tags=["Partners"],
        responses=PartnerSerializer(many=True),
    )
    @action(detail=False, methods=["get"], url_path="customers")
    def customers(self, request):
        queryset = self.get_queryset().filter(
            partner_type__in=["customer", "both"]
        )
        page = self.paginate_queryset(queryset)
        if page is not None:
            return self.get_paginated_response(self.get_serializer(page, many=True).data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @extend_schema(
        summary="List suppliers",
        description=(
            "Retrieve partners that can act as suppliers "
            "(partner_type = supplier or both)."
        ),
        tags=["Partners"],
        responses=PartnerSerializer(many=True),
    )
    @action(detail=False, methods=["get"], url_path="suppliers")
    def suppliers(self, request):
        queryset = self.get_queryset().filter(
            partner_type__in=["supplier", "both"]
        )
        page = self.paginate_queryset(queryset)
        if page is not None:
            return self.get_paginated_response(self.get_serializer(page, many=True).data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    @extend_schema(
        summary="Products a customer bought, with the last price and day",
        tags=["Partners"],
        parameters=[lists.SEARCH_PARAMETER, lists.ordering_parameter(BOUGHT_ORDER)],
        responses=BoughtSerializer(many=True),
    )
    @action(detail=True, methods=["get"], pagination_class=DefaultPagination)
    def bought(self, request, pk=None):
        params = request.query_params
        found = bought(request.user.company, self.get_object(), report_branch(request.user))
        found = rows.search(found, params.get("search"), "name", "sku", "barcode")
        page = self.paginate_queryset(rows.order(found, params.get("ordering") or "-last_date", BOUGHT_ORDER))
        return self.get_paginated_response(BoughtSerializer(page, many=True).data)

    @extend_schema(
        summary="Statement of a customer or a supplier",
        description="The posted entries of the period, oldest first, with the balance before it and after each one.",
        tags=["Partners"],
        parameters=[PeriodSerializer],
        responses=StatementSerializer,
    )
    @action(detail=True, methods=["get"])
    def statement(self, request, pk=None):
        period = PeriodSerializer(data=request.query_params)
        period.is_valid(raise_exception=True)
        branch = report_branch(request.user)
        dates = period.validated_data
        body = statement(self.get_object(), dates.get("date_from"), dates.get("date_to"), branch)
        return Response(StatementSerializer({"branch_only": branch is not None, **body}).data)
