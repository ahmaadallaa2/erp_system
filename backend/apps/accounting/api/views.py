from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import DecimalField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from drf_spectacular.utils import (
    OpenApiParameter,
    OpenApiTypes,
    extend_schema,
    extend_schema_view,
)

from apps.accounting.models.account import Account
from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.payment import Payment
from apps.accounting.models.payment_allocation import PaymentAllocation
from apps.accounting.services import manual_entries
from apps.accounting.services.payment_allocation_service import PaymentAllocationService
from apps.accounting.services.payment_service import PaymentService
from apps.core.api import lists
from apps.core.api.pagination import DefaultPagination, OptionalPagination
from apps.core.services.locks import lock
from apps.users.api.permissions import (
    CanAllocatePayment,
    CanCancelPayment,
    CanPostPayment,
    HasBranchAccess,
    HasERPResourcePermission,
    IsCompanyMember,
)
from apps.users.roles import has_company_wide_access, scope_queryset_to_user_branch
from .manual_entries import ManualEntrySerializer, ReverseSerializer
from .serializers import (
    AccountEditSerializer,
    AccountLookupSerializer,
    AccountTreeSerializer,
    JournalEntryDetailSerializer,
    JournalEntryFilterSerializer,
    JournalEntryListSerializer,
    PaymentAllocationRequestSerializer,
    PaymentAllocationSerializer,
    PaymentSerializer,
)


@extend_schema_view(
    list=extend_schema(
        summary="List account lookup options",
        description=(
            "Retrieve active postable accounts for the authenticated user's company. "
            "Supports account_type filtering and simple code/name search."
        ),
        tags=["Accounts"],
        parameters=[
            OpenApiParameter(
                name="account_type",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["asset", "liability", "equity", "income", "expense"],
                description="Filter accounts by type.",
            ),
            OpenApiParameter(
                name="search",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Search accounts by code or name.",
            ),
            OpenApiParameter(
                name="all",
                type=OpenApiTypes.BOOL,
                location=OpenApiParameter.QUERY,
                required=False,
                description="`true`: the whole chart, group accounts and inactive ones included. `parent` builds the tree.",
            ),
        ],
    ),
    create=extend_schema(
        summary="Add an account under a group",
        description="The new account can be posted to. Its type and its side are those of the group.",
        tags=["Accounts"],
    ),
    partial_update=extend_schema(
        summary="Change an account",
        description="Only the name of an account of the standard chart can be changed.",
        tags=["Accounts"],
    ),
    retrieve=extend_schema(
        summary="Retrieve account lookup option",
        description="Retrieve one active postable account for the authenticated user's company.",
        tags=["Accounts"],
    ),
)
class AccountLookupViewSet(mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.ReadOnlyModelViewSet):
    permission_classes = [IsAuthenticated]
    erp_resource = "accounting.account"
    http_method_names = ["get", "post", "patch", "head", "options"]

    def whole_chart(self):
        # An account that is closed, or a group, can still be renamed.
        return self.action == "partial_update" or (
            self.action == "list" and self.request.query_params.get("all") == "true"
        )

    def get_serializer_class(self):
        if self.action in ("create", "partial_update"):
            return AccountEditSerializer
        return AccountTreeSerializer if self.whole_chart() else AccountLookupSerializer

    def get_permissions(self):
        return [permission() for permission in [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]]

    def get_queryset(self):
        user = self.request.user

        qs = Account.objects.filter(
            is_deleted=False,
            company=user.company,
        ).order_by("code")
        if not self.whole_chart():
            qs = qs.filter(is_active=True, is_postable=True)

        account_type = self.request.query_params.get("account_type")
        if account_type in ["asset", "liability", "equity", "income", "expense"]:
            qs = qs.filter(account_type=account_type)

        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(Q(code__icontains=search) | Q(name__icontains=search))

        return qs


def _entry_total(column):
    """Sum of a column over the lines of each entry, without joining them to the list query."""
    total = (
        JournalItem.objects.filter(entry=OuterRef("pk"))
        .order_by()
        .values("entry")
        .annotate(total=Sum(column))
        .values("total")
    )
    money = DecimalField(max_digits=20, decimal_places=2)
    return Coalesce(Subquery(total, output_field=money), Value(Decimal("0.00")), output_field=money)


@extend_schema_view(
    list=extend_schema(
        summary="List journal entries",
        description=(
            "Journal entries of the user's company and branch scope, newest first, in pages "
            "(`page`, `page_size` up to 100). The lines are in the detail endpoint."
        ),
        tags=["Journal Entries"],
        parameters=[JournalEntryFilterSerializer],
        responses={200: JournalEntryListSerializer(many=True)},
    ),
    retrieve=extend_schema(
        summary="Retrieve journal entry details",
        description=(
            "Retrieve a company-scoped journal entry with its journal metadata "
            "and debit/credit line items."
        ),
        tags=["Journal Entries"],
        responses={200: JournalEntryDetailSerializer},
    ),
)
class JournalEntryViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    pagination_class = DefaultPagination
    permission_classes = [IsAuthenticated]
    erp_resource = "accounting.journal_entry"
    erp_verbs = {"post_entry": "post", "reverse": "reverse"}

    def get_serializer_class(self):
        return JournalEntryListSerializer if self.action == "list" else JournalEntryDetailSerializer

    def filter_list(self, qs):
        params = JournalEntryFilterSerializer(data=self.request.query_params)
        params.is_valid(raise_exception=True)
        f = params.validated_data

        for name, lookup in {
            "date_from": "date__gte",
            "date_to": "date__lte",
            "status": "status",
            "journal_type": "journal__type",
            "branch": "branch",
        }.items():
            if name in f:
                qs = qs.filter(**{lookup: f[name]})
        qs = lists.search(qs, f.get("search"), "entry_number", "reference")
        return qs.order_by("-date", "-entry_number", "-id")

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

        qs = (
            JournalEntry.objects.filter(
                is_deleted=False,
                company=user.company,
            )
            .select_related("journal")
        )
        if self.action == "list":
            qs = self.filter_list(qs).annotate(debit_sum=_entry_total("debit"), credit_sum=_entry_total("credit"))
        else:
            qs = qs.select_related("sales_invoice", "purchase_invoice", "linked_payment", "expense", "stock_transaction", "invoice_return", "reversed_by")
            qs = qs.prefetch_related("items__account", "items__partner", "items__cost_center")
        # Entries carry their branch (F-02), reversal entries included; the
        # source-document paths still cover entries without one.
        return scope_queryset_to_user_branch(
            qs,
            user,
            "branch_id",
            "linked_payment__branch_id",
            "sales_invoice__branch_id",
            "purchase_invoice__branch_id",
            "stock_transaction__source_warehouse__branch_id",
            "stock_transaction__destination_warehouse__branch_id",
        )

    @extend_schema(
        summary="Write a manual journal entry",
        description="A draft. It may stay unbalanced until it is posted.",
        tags=["Journal Entries"],
        request=ManualEntrySerializer,
        responses={201: JournalEntryDetailSerializer},
    )
    def create(self, request):
        entry = manual_entries.write(request.user.company, **self._read(ManualEntrySerializer).for_service())
        return self._reply(entry.pk, status.HTTP_201_CREATED)

    @extend_schema(
        summary="Write the draft of a manual entry again",
        tags=["Journal Entries"],
        request=ManualEntrySerializer,
        responses={200: JournalEntryDetailSerializer},
    )
    def update(self, request, pk=None):
        manual_entries.rewrite(self.get_object().pk, **self._read(ManualEntrySerializer).for_service())
        return self._reply(pk)

    @extend_schema(summary="Delete the draft of a manual entry", tags=["Journal Entries"])
    def destroy(self, request, pk=None):
        manual_entries.delete(self.get_object().pk)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Post a manual entry",
        tags=["Journal Entries"],
        request=None,
        responses={200: JournalEntryDetailSerializer},
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_entry(self, request, pk=None):
        manual_entries.post(self.get_object().pk)
        return self._reply(pk)

    @extend_schema(
        summary="Reverse a posted manual entry",
        description="Posts the opposite entry, dated today, and returns it.",
        tags=["Journal Entries"],
        request=ReverseSerializer,
        responses={201: JournalEntryDetailSerializer},
    )
    @action(detail=True, methods=["post"])
    def reverse(self, request, pk=None):
        reason = self._read(ReverseSerializer).validated_data["reason"]
        reversal = manual_entries.reverse(self.get_object().pk, reason)
        return self._reply(reversal.pk, status.HTTP_201_CREATED)

    def _read(self, serializer_class):
        serializer = serializer_class(data=self.request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer

    def _reply(self, pk, code=status.HTTP_200_OK):
        entry = self.get_queryset().get(pk=pk)
        return Response(JournalEntryDetailSerializer(entry, context=self.get_serializer_context()).data, status=code)


PAYMENT_ORDERING = {
    "number": "voucher_number",
    "date": "date",
    "partner": "partner__name",
    "amount": "amount",
}


@extend_schema_view(
    list=extend_schema(
        summary="List payments",
        description=(
            "Retrieve payments for the authenticated user's company. "
            "Results can be filtered by status, payment type, payment method, partner, date and invoice."
        ),
        tags=["Payments"],
        parameters=[
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(PAYMENT_ORDERING),
            OpenApiParameter("date_from", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter("date_to", OpenApiTypes.DATE, OpenApiParameter.QUERY),
            OpenApiParameter(
                "invoice", OpenApiTypes.UUID, OpenApiParameter.QUERY, description="Payments allocated to this invoice."
            ),
            OpenApiParameter(
                name="status",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                description="One status or more: `draft`, `posted`, `cancelled`, or `draft,posted`.",
            ),
            OpenApiParameter(
                name="payment_type",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["inbound", "outbound"],
                description="Filter by payment type.",
            ),
            OpenApiParameter(
                name="payment_method",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["cash", "bank"],
                description="Filter by payment method.",
            ),
            OpenApiParameter(
                name="partner",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter by partner ID.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve payment",
        description="Retrieve a single payment by ID.",
        tags=["Payments"],
    ),
    create=extend_schema(
        summary="Create payment",
        description=(
            "Create a draft payment for the authenticated user's company and branch."
        ),
        tags=["Payments"],
    ),
    update=extend_schema(
        summary="Update payment",
        description="Update an existing draft payment only.",
        tags=["Payments"],
    ),
    partial_update=extend_schema(
        summary="Partially update payment",
        description="Partially update an existing draft payment only.",
        tags=["Payments"],
    ),
    destroy=extend_schema(
        summary="Delete payment",
        description="Delete a draft payment only.",
        tags=["Payments"],
    ),
)
class PaymentViewSet(viewsets.ModelViewSet):
    serializer_class = PaymentSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "accounting.payment"
    pagination_class = OptionalPagination

    def get_permissions(self):
        permission_classes = [
            IsAuthenticated,
            IsCompanyMember,
            HasBranchAccess,
            HasERPResourcePermission,
        ]
        if self.action == "post_payment":
            permission_classes.append(CanPostPayment)
        elif self.action == "cancel_payment":
            permission_classes.append(CanCancelPayment)
        elif self.action == "allocate":
            permission_classes.append(CanAllocatePayment)
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        user = self.request.user

        qs = Payment.objects.filter(
            is_deleted=False,
            company=user.company,
        ).select_related("partner", "sales_rep", "cost_center", "branch", "account").order_by("-date", "-created_at")
        qs = scope_queryset_to_user_branch(qs, user, "branch_id")
        qs = qs.annotate(
            allocated_total=Coalesce(
                Sum("allocations__amount", filter=Q(allocations__is_deleted=False)),
                Value(Decimal("0.00")),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            )
        )

        params = self.request.query_params
        chosen = lists.statuses(params.get("status"))
        if chosen:
            qs = qs.filter(status__in=chosen)

        payment_type = self.request.query_params.get("payment_type")
        if payment_type in ["inbound", "outbound"]:
            qs = qs.filter(payment_type=payment_type)

        payment_method = self.request.query_params.get("payment_method")
        if payment_method in ["cash", "bank"]:
            qs = qs.filter(payment_method=payment_method)

        partner_id = self.request.query_params.get("partner")
        if partner_id:
            qs = qs.filter(partner_id=partner_id)

        if params.get("date_from"):
            qs = qs.filter(date__gte=params["date_from"])
        if params.get("date_to"):
            qs = qs.filter(date__lte=params["date_to"])
        if params.get("invoice"):
            allocations = PaymentAllocation.objects.filter(invoice_object_id=params["invoice"])
            qs = qs.filter(pk__in=allocations.values("payment"))

        qs = lists.search(qs, params.get("search"), "voucher_number", "partner__name", "reference")
        if self.action == "list":
            qs = lists.order(qs, params.get("ordering"), PAYMENT_ORDERING)

        return qs

    @transaction.atomic
    def perform_update(self, serializer):
        if lock(serializer.instance).status != "draft":
            raise ValidationError("Only draft payments can be updated.")

        serializer.save()

    @transaction.atomic
    def perform_destroy(self, instance):
        if lock(instance).status != "draft":
            raise ValidationError("Only draft payments can be deleted.")

        instance.delete()

    @extend_schema(
        summary="Post payment",
        description=(
            "Post a draft payment using the payment service. "
            "This creates and links the related journal entry."
        ),
        tags=["Payments"],
        responses={200: PaymentSerializer},
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_payment(self, request, pk=None):
        payment = self.get_object()

        if payment.status != "draft":
            raise ValidationError("Only draft payments can be posted.")

        try:
            PaymentService.post_payment(payment, user=request.user)
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages) from exc

        payment.refresh_from_db()
        serializer = self.get_serializer(payment)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Cancel payment",
        description=(
            "Cancel a posted payment by creating a reversing journal entry. "
            "Draft and already cancelled payments are rejected."
        ),
        tags=["Payments"],
        responses={200: PaymentSerializer},
    )
    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel_payment(self, request, pk=None):
        payment = self.get_object()
        reason = request.data.get("cancellation_reason", "")

        try:
            PaymentService.cancel_payment(payment, user=request.user, reason=reason)
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages) from exc

        payment = self.get_queryset().get(pk=payment.pk)
        serializer = self.get_serializer(payment)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="List the allocations of a payment",
        description="The invoices the payment settles, newest first, with what is still due on each.",
        tags=["Payments"],
        responses={200: PaymentAllocationSerializer(many=True)},
    )
    @action(detail=True, methods=["get"], url_path="allocations", pagination_class=None)
    def allocations(self, request, pk=None):
        rows = self.get_object().allocations.select_related("payment", "invoice_content_type")
        rows = rows.prefetch_related("invoice")
        return Response(PaymentAllocationSerializer(rows, many=True).data)

    @extend_schema(
        summary="Allocate payment to invoice",
        description=(
            "Allocate part of a posted payment to a posted invoice of the same "
            "partner: inbound payments to sales invoices, outbound payments to "
            "purchase invoices. The amount cannot exceed the payment's "
            "unallocated balance or the invoice's outstanding balance."
        ),
        tags=["Payments"],
        request=PaymentAllocationRequestSerializer,
        responses={201: PaymentAllocationSerializer},
    )
    @action(detail=True, methods=["post"], url_path="allocate")
    def allocate(self, request, pk=None):
        payment = self.get_object()
        request_serializer = PaymentAllocationRequestSerializer(data=request.data)
        request_serializer.is_valid(raise_exception=True)

        user = request.user
        try:
            allocation = PaymentAllocationService.allocate_payment(
                payment.pk,
                company=user.company,
                branch=None if has_company_wide_access(user) else user.branch,
                **request_serializer.validated_data,
            )
        except DjangoValidationError as exc:
            raise ValidationError(serializers.as_serializer_error(exc)) from exc

        return Response(
            PaymentAllocationSerializer(allocation).data,
            status=status.HTTP_201_CREATED,
        )
