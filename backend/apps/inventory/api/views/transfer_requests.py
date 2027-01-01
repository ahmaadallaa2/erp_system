from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.pagination import DefaultPagination
from apps.inventory.models import TransferRequest
from apps.inventory.services import transfer_requests as service
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember

from ..serializers.transfer_requests import (
    ApproveSerializer,
    NewTransferRequestSerializer,
    RejectSerializer,
    TransferRequestRowSerializer,
    TransferRequestSerializer,
)

ORDERING = {"number": "number", "created_at": "created_at"}
TAGS = ["Inventory - Transfer Requests"]


class TransferRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Requests to move stock between two warehouses. Who may decide one is checked on the request itself."""

    serializer_class = TransferRequestSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    erp_resource = "inventory.transfer_request"
    pagination_class = DefaultPagination

    def get_queryset(self):
        return service.visible_to(self.request.user).select_related(
            "source_warehouse__branch", "source_warehouse__keeper", "destination_warehouse__branch",
            "requested_by", "decided_by", "transfer",
        )  # fmt: skip

    @extend_schema(
        summary="List transfer requests",
        tags=TAGS,
        parameters=[
            OpenApiParameter("search", str, description="Part of the number or of a warehouse's name."),
            OpenApiParameter("status", str, description="One status or more, with commas."),
            OpenApiParameter("waiting", bool, description="`true`: only those that wait for this user's decision."),
            lists.ordering_parameter(ORDERING),
        ],
        responses=TransferRequestRowSerializer(many=True),
    )
    def list(self, request):
        params = request.query_params
        rows = self.get_queryset()
        if params.get("waiting") == "true":
            rows = rows.filter(pk__in=service.waiting_for(request.user).values("pk"))
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"], TransferRequest.Status.values))
        rows = lists.search(
            rows, params.get("search"), "number", "source_warehouse__name", "destination_warehouse__name"
        )
        page = self.paginate_queryset(lists.order(rows, params.get("ordering"), ORDERING))
        return self.get_paginated_response(TransferRequestRowSerializer(page, many=True).data)

    @extend_schema(
        summary="Ask for a transfer",
        description="Whoever may decide for the source warehouse does not wait: the stock moves at once.",
        tags=TAGS,
        request=NewTransferRequestSerializer,
        responses={201: TransferRequestSerializer},
    )
    def create(self, request):
        made = service.create_request(request.user, **self._read(NewTransferRequestSerializer))
        return self._reply(made.pk, status.HTTP_201_CREATED)

    @extend_schema(summary="Approve: the stock moves now", tags=TAGS, request=ApproveSerializer)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        named = {line["line"]: line["lots"] for line in self._read(ApproveSerializer).get("lines", [])}
        service.approve(self.get_object().pk, request.user, named)
        return self._reply(pk)

    @extend_schema(summary="Reject with a reason", tags=TAGS, request=RejectSerializer)
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        service.reject(self.get_object().pk, request.user, self._read(RejectSerializer)["reason"])
        return self._reply(pk)

    @extend_schema(summary="Withdraw an own request", tags=TAGS, request=None)
    @action(detail=True, methods=["post"])
    def withdraw(self, request, pk=None):
        service.withdraw(self.get_object().pk, request.user)
        return self._reply(pk)

    def _read(self, serializer_class):
        serializer = serializer_class(data=self.request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def _reply(self, pk, code=status.HTTP_200_OK):
        request = self.get_queryset().prefetch_related("lines__product__unit").get(pk=pk)
        return Response(self.get_serializer(request).data, status=code)
