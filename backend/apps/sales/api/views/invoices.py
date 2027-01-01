from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction

from rest_framework import serializers, status, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import ValidationError
from rest_framework.decorators import action
from rest_framework.response import Response

from drf_spectacular.utils import (
    extend_schema,
    extend_schema_view,
    OpenApiParameter,
    OpenApiTypes,
)

from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.sales.services.prices import PriceGuard, follow_customer
from apps.sales.services.sales_service import SalesService
from apps.core.api import lists
from apps.core.api.due_dates import OVERDUE_PARAMETER
from apps.core.api.lists import statuses
from apps.core.api.pagination import OptionalPagination
from apps.core.models.pricing import reprice
from apps.core.services.due_dates import overdue
from apps.core.services.locks import lock, lock_line
from apps.users.api.permissions import (
    CanCancelSalesInvoice,
    CanPostSalesInvoice,
    HasBranchAccess,
    HasERPResourcePermission,
    IsCompanyMember,
)
from apps.users.roles import scope_queryset_to_user_branch
from ..serializers import SalesInvoiceSerializer, SalesInvoiceItemSerializer


ORDERING = {
    "number": "invoice_number",
    "date": "date",
    "customer": "customer__name",
    "total": "total_amount",
}


@extend_schema_view(
    list=extend_schema(
        summary="List sales invoices",
        description=(
            "Retrieve sales invoices for the authenticated user's company. "
            "Results can be filtered by invoice status, customer, and date range."
        ),
        tags=["Sales Invoices"],
        parameters=[
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ORDERING),
            OpenApiParameter(
                name="status",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="One status or more: `draft`, `posted`, `cancelled`, or `draft,posted`.",
            ),
            OpenApiParameter(
                name="customer",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter invoices by customer ID.",
            ),
            OpenApiParameter("sales_rep", OpenApiTypes.UUID, description="Filter invoices by sales rep."),
            lists.UNPAID_PARAMETER,
            OVERDUE_PARAMETER,
            OpenApiParameter(
                name="date_from",
                type=OpenApiTypes.DATE,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter invoices with date greater than or equal to this value.",
            ),
            OpenApiParameter(
                name="date_to",
                type=OpenApiTypes.DATE,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter invoices with date less than or equal to this value.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve sales invoice",
        description="Retrieve a single sales invoice by ID.",
        tags=["Sales Invoices"],
    ),
    create=extend_schema(
        summary="Create sales invoice",
        description=(
            "Create a new sales invoice in draft status for the authenticated "
            "user's company and branch."
        ),
        tags=["Sales Invoices"],
    ),
    update=extend_schema(
        summary="Update sales invoice",
        description="Update an existing sales invoice. Only draft invoices can be updated.",
        tags=["Sales Invoices"],
    ),
    partial_update=extend_schema(
        summary="Partially update sales invoice",
        description="Partially update an existing sales invoice. Only draft invoices can be updated.",
        tags=["Sales Invoices"],
    ),
    destroy=extend_schema(
        summary="Delete sales invoice",
        description="Delete a draft sales invoice only.",
        tags=["Sales Invoices"],
    ),
)
class SalesInvoiceViewSet(viewsets.ModelViewSet):
    serializer_class = SalesInvoiceSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "sales.invoice"
    pagination_class = OptionalPagination

    def get_permissions(self):
        permission_classes = [
            IsAuthenticated,
            IsCompanyMember,
            HasBranchAccess,
            HasERPResourcePermission,
        ]
        if self.action == "post_invoice":
            permission_classes.append(CanPostSalesInvoice)
        elif self.action == "cancel_invoice":
            permission_classes.append(CanCancelSalesInvoice)
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        user = self.request.user

        qs = SalesInvoice.objects.filter(
            is_deleted=False,
            company=user.company,
        ).order_by("-date", "-created_at")
        qs = scope_queryset_to_user_branch(qs, user, "branch_id")

        params = self.request.query_params
        # The summary reports every status, so it takes the other filters only.
        chosen = statuses(params.get("status"))
        if chosen and self.action != "summary":
            qs = qs.filter(status__in=chosen)

        if params.get("unpaid") == "true":
            qs = lists.unpaid(qs)
        if params.get("overdue") == "true":
            qs = overdue(qs)

        qs = lists.search(qs, params.get("search"), "invoice_number", "customer__name")

        customer_id = self.request.query_params.get("customer")
        if customer_id:
            qs = qs.filter(customer_id=customer_id)

        if params.get("sales_rep"):
            qs = qs.filter(sales_rep=serializers.UUIDField().run_validation(params["sales_rep"]))

        date_from = self.request.query_params.get("date_from")
        if date_from:
            qs = qs.filter(date__gte=date_from)

        date_to = self.request.query_params.get("date_to")
        if date_to:
            qs = qs.filter(date__lte=date_to)

        if self.action == "list":
            qs = lists.order(qs, params.get("ordering"), ORDERING)
        if self.action != "summary":
            qs = qs.select_related("customer", "sales_rep", "cost_center", "branch", "warehouse")
            # One query for the lines of all invoices, with the names they show.
            qs = qs.prefetch_related("items__product__unit", "items__unit__unit")

        return qs

    @extend_schema(
        summary="Summarize sales invoices",
        description=(
            "Count and total of the drafts, the posted and the cancelled invoices, and the oldest draft. "
            "Takes the filters of the list, except `status`."
        ),
        tags=["Sales Invoices"],
        parameters=[lists.SEARCH_PARAMETER],
        responses={200: lists.InvoiceSummarySerializer},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def summary(self, request):
        return Response(lists.invoice_summary(self.get_queryset(), "date"))

    def perform_create(self, serializer):
        user = self.request.user

        if not user.company:
            raise ValidationError("Authenticated user is not assigned to a company.")

        with transaction.atomic():
            invoice = serializer.save(company=user.company)
            PriceGuard(user, invoice).check(invoice.customer)

    @transaction.atomic
    def perform_update(self, serializer):
        if lock(serializer.instance).status != "draft":
            raise ValidationError("Only draft invoices can be updated.")

        invoice = serializer.instance
        guard, customer = PriceGuard(self.request.user, invoice, invoice.customer), invoice.customer_id
        serializer.save()
        if guard.locked and invoice.customer_id != customer:
            follow_customer(invoice, invoice.customer)
        # A discount on the invoice changes every line.
        reprice(invoice)
        guard.check(invoice.customer)

    @transaction.atomic
    def perform_destroy(self, instance):
        if lock(instance).status != "draft":
            raise ValidationError("Only draft invoices can be deleted.")

        instance.delete()

    @extend_schema(
        summary="Post sales invoice",
        description=(
            "Post a draft sales invoice using the sales service. "
            "Stock movements may be created for stock items."
        ),
        tags=["Sales Invoices"],
        responses={200: SalesInvoiceSerializer},
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_invoice(self, request, pk=None):
        invoice = self.get_object()

        try:
            SalesService.post_invoice(invoice, user=request.user)
        except ValueError as exc:
            raise ValidationError(str(exc))
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        invoice.refresh_from_db()
        serializer = self.get_serializer(invoice)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Cancel sales invoice",
        description=(
            "Cancel a posted sales invoice by creating reversing stock and "
            "journal entries. Draft and already cancelled invoices are rejected."
        ),
        tags=["Sales Invoices"],
        responses={200: SalesInvoiceSerializer},
    )
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel_invoice(self, request, pk=None):
        invoice = self.get_object()
        reason = request.data.get("cancellation_reason", "")

        try:
            SalesService.cancel_invoice(invoice, user=request.user, reason=reason)
        except ValueError as exc:
            raise ValidationError(str(exc))
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        invoice.refresh_from_db()
        serializer = self.get_serializer(invoice)
        return Response(serializer.data, status=status.HTTP_200_OK)


@extend_schema_view(
    list=extend_schema(
        summary="List sales invoice items",
        description=(
            "Retrieve sales invoice items for the authenticated user's company. "
            "Results can be filtered by invoice ID."
        ),
        tags=["Sales Invoice Items"],
        parameters=[
            OpenApiParameter(
                name="invoice",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter items by sales invoice ID.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve sales invoice item",
        description="Retrieve a single sales invoice item by ID.",
        tags=["Sales Invoice Items"],
    ),
    create=extend_schema(
        summary="Create sales invoice item",
        description="Create a new item for a draft sales invoice.",
        tags=["Sales Invoice Items"],
    ),
    update=extend_schema(
        summary="Update sales invoice item",
        description="Update an item belonging to a draft sales invoice.",
        tags=["Sales Invoice Items"],
    ),
    partial_update=extend_schema(
        summary="Partially update sales invoice item",
        description="Partially update an item belonging to a draft sales invoice.",
        tags=["Sales Invoice Items"],
    ),
    destroy=extend_schema(
        summary="Delete sales invoice item",
        description="Delete an item belonging to a draft sales invoice.",
        tags=["Sales Invoice Items"],
    ),
)
class SalesInvoiceItemViewSet(viewsets.ModelViewSet):
    serializer_class = SalesInvoiceItemSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "sales.invoice"
    erp_lines = True

    def get_permissions(self):
        return [
            permission()
            for permission in [
                IsAuthenticated,
                IsCompanyMember,
                HasBranchAccess,
                HasERPResourcePermission,
            ]
        ]

    def get_queryset(self):
        user = self.request.user

        qs = SalesInvoiceItem.objects.filter(
            invoice__company=user.company
        ).select_related("invoice", "product__unit", "unit__unit").order_by("id")
        qs = scope_queryset_to_user_branch(qs, user, "invoice__branch_id")

        invoice_id = self.request.query_params.get("invoice")
        if invoice_id:
            qs = qs.filter(invoice_id=invoice_id)

        return qs

    @transaction.atomic
    def perform_create(self, serializer):
        user = self.request.user
        invoice = lock(serializer.validated_data["invoice"])

        if invoice.company_id != user.company_id:
            raise ValidationError(
                "You cannot add items to an invoice outside your company."
            )

        if invoice.status != "draft":
            raise ValidationError("Items can only be added to draft invoices.")

        guard = PriceGuard(user, invoice, invoice.customer)
        serializer.save()
        guard.check(invoice.customer)

    @transaction.atomic
    def perform_update(self, serializer):
        item = serializer.instance
        invoices = lock_line(item, "invoice", serializer.validated_data.get("invoice"))
        if any(invoice.status != "draft" for invoice in invoices.values()):
            raise ValidationError("Only items of draft invoices can be updated.")

        left = item.invoice_id
        guards = [PriceGuard(self.request.user, invoice, invoice.customer) for invoice in invoices.values()]
        serializer.save()
        if item.invoice_id != left:
            # A line that moves takes its value out of the invoice it leaves.
            invoices[left].recalculate()
        for guard in guards:
            guard.check(guard.document.customer)

    @transaction.atomic
    def perform_destroy(self, instance):
        if any(invoice.status != "draft" for invoice in lock_line(instance, "invoice").values()):
            raise ValidationError("Only items of draft invoices can be deleted.")

        guard = PriceGuard(self.request.user, instance.invoice, instance.invoice.customer)
        instance.delete()
        guard.check(instance.invoice.customer)
