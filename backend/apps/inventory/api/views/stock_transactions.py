from django.db import transaction
from django.db.models import Q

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

from apps.inventory.models import StockTransaction, StockMovement
from apps.inventory.services import documents
from apps.core.api import lists
from apps.core.api.exceptions import refused
from apps.core.api.pagination import OptionalPagination
from apps.core.services.locks import lock, lock_line
from apps.users.api.permissions import (
    CanPostStockTransaction,
    HasBranchAccess,
    HasERPResourcePermission,
    IsCompanyMember,
)
from apps.users.roles import scope_queryset_to_user_branch
from apps.users.roles import user_can_access_branch_object
from ..serializers import StockTransactionSerializer, StockMovementSerializer


ORDERING = {"number": "code", "date": "date"}


class CancelSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, default="", max_length=1000)


@extend_schema_view(
    list=extend_schema(
        summary="List stock transactions",
        description="Retrieve stock transactions for the authenticated user's company.",
        tags=["Inventory - Transactions"],
        parameters=[
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ORDERING),
            OpenApiParameter(
                name="warehouse",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Transactions from or to this warehouse.",
            ),
            OpenApiParameter(
                name="type",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["IN", "OUT", "TRANSFER"],
                description="Filter by transaction type.",
            ),
            OpenApiParameter(
                name="status",
                type=OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                required=False,
                enum=["draft", "posted", "cancelled"],
                description="Filter by transaction status.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve stock transaction",
        description="Retrieve a single stock transaction by ID.",
        tags=["Inventory - Transactions"],
    ),
    create=extend_schema(
        summary="Create stock transaction",
        description="Create a new stock transaction in draft status.",
        tags=["Inventory - Transactions"],
    ),
    update=extend_schema(
        summary="Update stock transaction",
        description="Update a draft stock transaction only.",
        tags=["Inventory - Transactions"],
    ),
    partial_update=extend_schema(
        summary="Partially update stock transaction",
        description="Partially update a draft stock transaction only.",
        tags=["Inventory - Transactions"],
    ),
    destroy=extend_schema(
        summary="Delete stock transaction",
        description="Delete a draft stock transaction only.",
        tags=["Inventory - Transactions"],
    ),
)
class StockTransactionViewSet(viewsets.ModelViewSet):
    serializer_class = StockTransactionSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "inventory.stock_transaction"
    erp_verbs = {"cancel": "cancel"}
    pagination_class = OptionalPagination

    def get_permissions(self):
        permission_classes = [
            IsAuthenticated,
            IsCompanyMember,
            HasBranchAccess,
            HasERPResourcePermission,
        ]
        if self.action == "post_transaction":
            permission_classes.append(CanPostStockTransaction)
        return [permission() for permission in permission_classes]

    def get_queryset(self):
        user = self.request.user

        qs = StockTransaction.objects.filter(
            company=user.company,
        ).order_by("-date", "-created_at")
        qs = scope_queryset_to_user_branch(
            qs,
            user,
            "source_warehouse__branch_id",
            "destination_warehouse__branch_id",
        )

        tx_type = self.request.query_params.get("type")
        if tx_type:
            qs = qs.filter(transaction_type=tx_type)

        status_param = self.request.query_params.get("status")
        if status_param:
            qs = qs.filter(status=status_param)

        warehouse_id = self.request.query_params.get("warehouse")
        if warehouse_id:
            qs = qs.filter(Q(source_warehouse=warehouse_id) | Q(destination_warehouse=warehouse_id))

        qs = lists.search(qs, self.request.query_params.get("search"), "code", "reference")

        if self.action == "list":
            qs = lists.order(qs, self.request.query_params.get("ordering"), ORDERING)

        # One query for the lines of all transactions, with the names they show.
        return qs.select_related("reversed_by").prefetch_related("items__product__unit", "items__unit__unit")

    def perform_create(self, serializer):
        user = self.request.user

        if not user.company:
            raise ValidationError("User has no company.")

        serializer.save(company=user.company)

    @transaction.atomic
    def perform_update(self, serializer):
        if lock(serializer.instance).status != "draft":
            raise ValidationError("Only draft transactions can be updated.")

        serializer.save()

    @transaction.atomic
    def perform_destroy(self, instance):
        if lock(instance).status != "draft":
            raise ValidationError("Only draft transactions can be deleted.")

        instance.delete()

    @extend_schema(
        summary="Post stock transaction",
        description="Post a draft stock transaction using the stock service and update stock balances.",
        tags=["Inventory - Transactions"],
        responses={200: StockTransactionSerializer},
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_transaction(self, request, pk=None):
        tx = self.get_object()

        with refused():
            documents.post(tx.pk, request.user)
        return Response(self.get_serializer(self.get_object()).data, status=status.HTTP_200_OK)

    @extend_schema(
        summary="Cancel a posted stock transaction",
        description=(
            "Posts the opposite transaction, dated today, and returns it. The stock of an invoice or of a stock count "
            "is not cancelled here."
        ),
        tags=["Inventory - Transactions"],
        request=CancelSerializer,
        responses={201: StockTransactionSerializer},
    )
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        reason = CancelSerializer(data=request.data)
        reason.is_valid(raise_exception=True)
        with refused():
            reversal = documents.cancel(self.get_object().pk, request.user, reason.validated_data["reason"])
        return Response(self.get_serializer(self.get_queryset().get(pk=reversal.pk)).data, status=status.HTTP_201_CREATED)


@extend_schema_view(
    list=extend_schema(
        summary="List stock movements",
        description="Retrieve stock movement lines for the authenticated user's company.",
        tags=["Inventory - Transactions"],
        parameters=[
            OpenApiParameter(
                name="transaction",
                type=OpenApiTypes.UUID,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Filter by stock transaction ID.",
            ),
        ],
    ),
    retrieve=extend_schema(
        summary="Retrieve stock movement",
        description="Retrieve a single stock movement by ID.",
        tags=["Inventory - Transactions"],
    ),
    create=extend_schema(
        summary="Create stock movement",
        description="Create a stock movement line for a draft stock transaction.",
        tags=["Inventory - Transactions"],
    ),
    update=extend_schema(
        summary="Update stock movement",
        description="Update a stock movement line belonging to a draft stock transaction.",
        tags=["Inventory - Transactions"],
    ),
    partial_update=extend_schema(
        summary="Partially update stock movement",
        description="Partially update a stock movement line belonging to a draft stock transaction.",
        tags=["Inventory - Transactions"],
    ),
    destroy=extend_schema(
        summary="Delete stock movement",
        description="Delete a stock movement line belonging to a draft stock transaction.",
        tags=["Inventory - Transactions"],
    ),
)
class StockMovementViewSet(viewsets.ModelViewSet):
    serializer_class = StockMovementSerializer
    permission_classes = [IsAuthenticated]
    erp_resource = "inventory.stock_transaction"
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

        qs = StockMovement.objects.filter(
            transaction__company=user.company
        ).select_related("transaction", "product")
        qs = scope_queryset_to_user_branch(
            qs,
            user,
            "transaction__source_warehouse__branch_id",
            "transaction__destination_warehouse__branch_id",
        )

        tx_id = self.request.query_params.get("transaction")
        if tx_id:
            qs = qs.filter(transaction_id=tx_id)

        return qs

    @transaction.atomic
    def perform_create(self, serializer):
        user = self.request.user
        tx = lock(serializer.validated_data["transaction"])
        product = serializer.validated_data["product"]

        if tx.company_id != user.company_id:
            raise ValidationError(
                "Cannot add items to a stock transaction outside your company."
            )

        if not user_can_access_branch_object(user, tx):
            raise ValidationError(
                "Cannot add items to a stock transaction outside your branch access."
            )

        if product.company_id != user.company_id:
            raise ValidationError(
                "Cannot add a product outside your company."
            )

        if tx.status != "draft":
            raise ValidationError("Cannot add items to a non-draft transaction.")

        serializer.save()

    @transaction.atomic
    def perform_update(self, serializer):
        documents = lock_line(serializer.instance, "transaction", serializer.validated_data.get("transaction"))
        if any(document.status != "draft" for document in documents.values()):
            raise ValidationError("Cannot update items after posting.")

        serializer.save()

    @transaction.atomic
    def perform_destroy(self, instance):
        if any(document.status != "draft" for document in lock_line(instance, "transaction").values()):
            raise ValidationError("Cannot delete items after posting.")

        instance.delete()
