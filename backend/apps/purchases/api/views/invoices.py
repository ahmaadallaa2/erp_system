from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction

from rest_framework import status, viewsets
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

from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.purchases.services.purchase_service import PurchaseService
from apps.core.api import lists
from apps.core.api.due_dates import OVERDUE_PARAMETER
from apps.core.api.lists import statuses
from apps.core.api.pagination import OptionalPagination
from apps.core.models.pricing import reprice
from apps.core.services.due_dates import overdue
from apps.core.services.locks import lock, lock_line
from apps.users.api.permissions import (
    CanCancelPurchaseInvoice,
    CanPostPurchaseInvoice,
    HasBranchAccess,
    HasERPResourcePermission,
    IsCompanyMember,
)
from apps.users.roles import scope_queryset_to_user_branch
from ..serializers import PurchaseInvoiceSerializer, PurchaseInvoiceItemSerializer


ORDERING = {
    "number": "invoice_number",
    "date": "invoice_date",
    "supplier": "supplier__name",
    "total": "total_amount",
}


@extend_schema_view(
    list=extend_schema(
        summary="List purchase invoices",
        description=(
            "Retrieve purchase invoices for the authenticated user's company. "
            "Results can be filtered by invoice status, supplier, warehouse, and date range."
        ),
        tags=["Purchase Invoices"],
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
                name="supplier",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter purchase invoices by supplier ID.",
            ),
            OpenApiParameter(
                name="warehouse",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter purchase invoices by warehouse ID.",
            ),
            lists.UNPAID_PARAMETER,
            OVERDUE_PARAMETER,
            OpenApiParameter(
                name="date_from",
                type=OpenApiTypes.DATE,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter invoices with invoice date greater than or equal to this value.",
            ),
            OpenApiParameter(
                name="date_to",
                type=OpenApiTypes.DATE,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter invoices with invoice date less than or equal to this value.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve purchase invoice",
        description="Retrieve a single purchase invoice by ID.",
        tags=["Purchase Invoices"],
    ),
    create=extend_schema(
        summary="Create purchase invoice",
        description=(
            "Create a new purchase invoice in draft status for the authenticated "
            "user's company and branch."
        ),
        tags=["Purchase Invoices"],
    ),
    update=extend_schema(
        summary="Update purchase invoice",
        description="Update an existing purchase invoice. Only draft purchase invoices can be updated.",
        tags=["Purchase Invoices"],
    ),
    partial_update=extend_schema(
        summary="Partially update purchase invoice",
        description="Partially update an existing purchase invoice. Only draft purchase invoices can be updated.",
        tags=["Purchase Invoices"],
    ),
    destroy=extend_schema(
        summary="Delete purchase invoice",
        description="Delete a draft purchase invoice only.",
        tags=["Purchase Invoices"],
    ),
)
class PurchaseInvoiceViewSet(viewsets.ModelViewSet):
    serializer_class = PurchaseInvoiceSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "purchases.invoice"
    pagination_class = OptionalPagination

    def get_permissions(self):
        permission_classes = [
            IsAuthenticated,
            IsCompanyMember,
            HasBranchAccess,
            HasERPResourcePermission,
        ]
        if self.action == "post_invoice":
            permission_classes.append(CanPostPurchaseInvoice)
        elif self.action == "cancel_invoice":
            permission_classes.append(CanCancelPurchaseInvoice)
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        user = self.request.user

        qs = PurchaseInvoice.objects.filter(
            is_deleted=False,
            company=user.company,
        ).order_by("-invoice_date", "-id")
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

        qs = lists.search(qs, params.get("search"), "invoice_number", "supplier__name")

        supplier_id = self.request.query_params.get("supplier")
        if supplier_id:
            qs = qs.filter(supplier_id=supplier_id)

        warehouse_id = self.request.query_params.get("warehouse")
        if warehouse_id:
            qs = qs.filter(warehouse_id=warehouse_id)

        date_from = self.request.query_params.get("date_from")
        if date_from:
            qs = qs.filter(invoice_date__gte=date_from)

        date_to = self.request.query_params.get("date_to")
        if date_to:
            qs = qs.filter(invoice_date__lte=date_to)

        if self.action == "list":
            qs = lists.order(qs, params.get("ordering"), ORDERING)
        if self.action != "summary":
            qs = qs.select_related("supplier", "cost_center", "branch", "warehouse")
            # One query for the lines of all invoices, with the names they show.
            qs = qs.prefetch_related("items__product__unit", "items__unit__unit")

        return qs

    @extend_schema(
        summary="Summarize purchase invoices",
        description=(
            "Count and total of the drafts, the posted and the cancelled invoices, and the oldest draft. "
            "Takes the filters of the list, except `status`."
        ),
        tags=["Purchase Invoices"],
        parameters=[lists.SEARCH_PARAMETER],
        responses={200: lists.InvoiceSummarySerializer},
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def summary(self, request):
        return Response(lists.invoice_summary(self.get_queryset(), "invoice_date"))

    def perform_create(self, serializer):
        user = self.request.user

        if not user.company:
            raise ValidationError("Authenticated user is not assigned to a company.")

        serializer.save(company=user.company)

    @transaction.atomic
    def perform_update(self, serializer):
        if lock(serializer.instance).status != "draft":
            raise ValidationError("Only draft purchase invoices can be updated.")

        invoice = serializer.save()
        # Lines keep the total up to date when they are saved; a change of the shipping or clearance cost must too.
        reprice(invoice)

    @transaction.atomic
    def perform_destroy(self, instance):
        if lock(instance).status != "draft":
            raise ValidationError("Only draft purchase invoices can be deleted.")

        instance.delete()

    @extend_schema(
        summary="Post purchase invoice",
        description=(
            "Post a draft purchase invoice using the purchase service. "
            "This may create stock transactions and update stock balances."
        ),
        tags=["Purchase Invoices"],
        responses={200: PurchaseInvoiceSerializer},
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_invoice(self, request, pk=None):
        invoice = self.get_object()

        try:
            PurchaseService.post_invoice(invoice, user=request.user)
        except ValueError as exc:
            raise ValidationError(str(exc))
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        invoice.refresh_from_db()
        serializer = self.get_serializer(invoice)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Cancel purchase invoice",
        description=(
            "Cancel a posted purchase invoice by creating reversing stock and "
            "journal entries. Draft and already cancelled invoices are rejected."
        ),
        tags=["Purchase Invoices"],
        responses={200: PurchaseInvoiceSerializer},
    )
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel_invoice(self, request, pk=None):
        invoice = self.get_object()
        reason = request.data.get("cancellation_reason", "")

        try:
            PurchaseService.cancel_invoice(invoice, user=request.user, reason=reason)
        except ValueError as exc:
            raise ValidationError(str(exc))
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages)

        invoice.refresh_from_db()
        serializer = self.get_serializer(invoice)
        return Response(serializer.data, status=status.HTTP_200_OK)


@extend_schema_view(
    list=extend_schema(
        summary="List purchase invoice items",
        description=(
            "Retrieve purchase invoice items for the authenticated user's company. "
            "Results can be filtered by invoice ID."
        ),
        tags=["Purchase Invoice Items"],
        parameters=[
            OpenApiParameter(
                name="invoice",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter items by purchase invoice ID.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve purchase invoice item",
        description="Retrieve a single purchase invoice item by ID.",
        tags=["Purchase Invoice Items"],
    ),
    create=extend_schema(
        summary="Create purchase invoice item",
        description="Create a new item for a draft purchase invoice.",
        tags=["Purchase Invoice Items"],
    ),
    update=extend_schema(
        summary="Update purchase invoice item",
        description="Update an item belonging to a draft purchase invoice.",
        tags=["Purchase Invoice Items"],
    ),
    partial_update=extend_schema(
        summary="Partially update purchase invoice item",
        description="Partially update an item belonging to a draft purchase invoice.",
        tags=["Purchase Invoice Items"],
    ),
    destroy=extend_schema(
        summary="Delete purchase invoice item",
        description="Delete an item belonging to a draft purchase invoice.",
        tags=["Purchase Invoice Items"],
    ),
)
class PurchaseInvoiceItemViewSet(viewsets.ModelViewSet):
    serializer_class = PurchaseInvoiceItemSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "purchases.invoice"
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

        qs = PurchaseInvoiceItem.objects.filter(
            invoice__company=user.company
        ).select_related("invoice", "product").order_by("id")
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
            raise ValidationError(
                "Items can only be added to draft purchase invoices."
            )

        serializer.save()

    @transaction.atomic
    def perform_update(self, serializer):
        item = serializer.instance
        invoices = lock_line(item, "invoice", serializer.validated_data.get("invoice"))
        if any(invoice.status != "draft" for invoice in invoices.values()):
            raise ValidationError(
                "Only items of draft purchase invoices can be updated."
            )

        left = item.invoice_id
        serializer.save()
        if item.invoice_id != left:
            # A line that moves takes its value out of the invoice it leaves.
            invoices[left].recalculate()

    @transaction.atomic
    def perform_destroy(self, instance):
        if any(invoice.status != "draft" for invoice in lock_line(instance, "invoice").values()):
            raise ValidationError(
                "Only items of draft purchase invoices can be deleted."
            )

        instance.delete()
