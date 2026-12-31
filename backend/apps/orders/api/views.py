from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.exceptions import refused
from apps.core.api.pagination import DefaultPagination
from apps.orders import services
from apps.orders.models import Order
from apps.users.api.permissions import IsCompanyMember
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch

from .serializers import (
    KINDS,
    CloseOrderSerializer,
    MakeInvoiceSerializer,
    OrderRowSerializer,
    OrderSerializer,
    WriteOrderSerializer,
)

TAGS = ["Quotations and purchase orders"]
ORDERING = {"number": "number", "date": "date", "until": "until", "total": "total_amount"}
KIND = OpenApiParameter("kind", str, enum=[value for value, _ in KINDS], required=True)
# What each step needs, besides `<kind>.order.view`.
NEEDS = {
    "create": "order.create",
    "update": "order.create",
    "destroy": "order.create",
    "open_order": "order.approve",
    "back_to_draft": "order.approve",
    "close": "order.approve",
    "make_invoice": "invoice.create",
}
STATES = {
    "draft": Q(status="draft"),
    "open": Q(status="open", left__gt=0),
    "done": Q(status="open", left=0),
    "closed": Q(status="closed"),
}


class MayOrder(BasePermission):
    """The kind decides which permission is needed: `sales.order.*` or `purchases.order.*`."""

    message = "User does not have permission to perform this ERP action."

    def has_permission(self, request, view):
        if view.action in ("list", "create"):
            kind = request.query_params.get("kind") if view.action == "list" else request.data.get("kind")
            return self._may(request, view, kind)
        return True  # decided on the record

    def has_object_permission(self, request, view, order):
        return self._may(request, view, order.kind)

    @staticmethod
    def _may(request, view, kind):
        if kind not in dict(KINDS):
            return False
        needed = {"order.view", NEEDS.get(view.action, "order.view")}
        return all(has_erp_action_permission(request.user, f"{kind}.{action}") for action in needed)


class OrderViewSet(mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, MayOrder]
    pagination_class = DefaultPagination

    def get_queryset(self):
        user = self.request.user
        rows = scope_queryset_to_user_branch(Order.objects.filter(company=user.company), user, "branch_id")
        return rows.with_left().select_related("branch", "partner", "sales_rep", "warehouse", "opened_by", "created_by")

    @extend_schema(
        summary="List quotations or purchase orders",
        tags=TAGS,
        parameters=[
            KIND,
            OpenApiParameter("state", str, enum=list(STATES), description="`done`: all of it is on invoices."),
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ORDERING),
        ],
        responses=OrderRowSerializer(many=True),
    )
    def list(self, request):
        params = request.query_params
        rows = self.get_queryset().filter(kind=params["kind"]).prefetch_related("lines")
        if params.get("state"):
            state = serializers.ChoiceField(choices=list(STATES)).run_validation(params["state"])
            rows = rows.filter(STATES[state])
        rows = lists.search(rows, params.get("search"), "number", "partner__name")
        page = self.paginate_queryset(lists.order(rows, params.get("ordering") or "-date", ORDERING))
        return self.get_paginated_response(OrderRowSerializer(page, many=True).data)

    @extend_schema(summary="Write one as a draft", tags=TAGS, request=WriteOrderSerializer, responses={201: OrderSerializer})
    def create(self, request):
        order = services.write(request.user, **self._read(WriteOrderSerializer))
        return self._reply(order.pk, status.HTTP_201_CREATED)

    @extend_schema(summary="Write a draft again", tags=TAGS, request=WriteOrderSerializer, responses=OrderSerializer)
    def update(self, request, pk=None):
        order = self.get_object()
        data = self._read(WriteOrderSerializer, instance=order)
        if data["kind"] != order.kind:
            raise serializers.ValidationError({"kind": "A quotation does not become a purchase order."})
        services.write(request.user, existing=order.pk, **data)
        return self._reply(pk)

    @extend_schema(summary="Delete a draft", tags=TAGS)
    def destroy(self, request, pk=None):
        services.delete(self.get_object().pk)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Send a quotation, or approve a purchase order", tags=TAGS, request=None, responses=OrderSerializer
    )
    @action(detail=True, methods=["post"], url_path="open")
    def open_order(self, request, pk=None):
        services.open_order(self.get_object().pk, request.user)
        return self._reply(pk)

    @extend_schema(
        summary="Back to draft, while nothing of it is on an invoice", tags=TAGS, request=None, responses=OrderSerializer
    )
    @action(detail=True, methods=["post"], url_path="draft")
    def back_to_draft(self, request, pk=None):
        services.back_to_draft(self.get_object().pk)
        return self._reply(pk)

    @extend_schema(
        summary="Close: declined, or the rest is not coming", tags=TAGS, request=CloseOrderSerializer, responses=OrderSerializer
    )
    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        services.close(self.get_object().pk, request.user, self._read(CloseOrderSerializer)["reason"])
        return self._reply(pk)

    @extend_schema(
        summary="Make a draft invoice of what the customer takes, or of what arrived",
        tags=TAGS,
        request=MakeInvoiceSerializer,
        responses={201: inline_serializer("OrderInvoiceMade", {"invoice": serializers.UUIDField(), "number": serializers.CharField()})},
    )
    @action(detail=True, methods=["post"], url_path="invoice")
    def make_invoice(self, request, pk=None):
        order = self.get_object()
        data = self._read(MakeInvoiceSerializer)
        if data.get("warehouse") and data["warehouse"].branch_id != order.branch_id:
            raise serializers.ValidationError({"warehouse": "Selected warehouse belongs to another branch."})
        quantities = {line["line"]: line["quantity"] for line in data["lines"]}
        with refused():
            invoice = services.make_invoice(order.pk, request.user, quantities, data.get("warehouse"))
        return Response({"invoice": str(invoice.pk), "number": invoice.invoice_number}, status=status.HTTP_201_CREATED)

    def _read(self, serializer_class, instance=None):
        serializer = serializer_class(instance, data=self.request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def _reply(self, pk, code=status.HTTP_200_OK):
        return Response(self.get_serializer(self.get_queryset().get(pk=pk)).data, status=code)
