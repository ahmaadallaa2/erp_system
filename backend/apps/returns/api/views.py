from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from apps.inventory.services.lots import expiry_of
from apps.core.api import lists
from apps.core.api.exceptions import refused
from apps.core.api.pagination import DefaultPagination
from apps.returns import services
from apps.returns.models import InvoiceReturn
from apps.users.api.permissions import IsCompanyMember
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch

from .serializers import (
    KINDS,
    ReturnableLineSerializer,
    ReturnRowSerializer,
    ReturnSerializer,
    WriteReturnSerializer,
    invoice_of,
)

TAGS = ["Returns"]
ORDERING = {"number": "number", "date": "date", "total": "total_amount"}
KIND = OpenApiParameter("kind", str, enum=[value for value, _ in KINDS], required=True)
VERBS = {"create": "create", "update": "create", "destroy": "create", "post_return": "post", "returnable": "create"}


class MayReturn(BasePermission):
    """The kind of the return decides which permission it needs: `sales.return.*` or `purchases.return.*`."""

    message = "User does not have permission to perform this ERP action."

    def has_permission(self, request, view):
        kind = request.query_params.get("kind") or (request.data.get("kind") if request.method == "POST" else None)
        if view.action in ("list", "create", "returnable"):
            return self._may(request, view, kind)
        return True  # decided on the record

    def has_object_permission(self, request, view, document):
        return self._may(request, view, document.kind)

    @staticmethod
    def _may(request, view, kind):
        verb = VERBS.get(view.action, "view")
        return kind in dict(KINDS) and has_erp_action_permission(request.user, f"{kind}.return.{verb}")


class ReturnViewSet(mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = ReturnSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, MayReturn]
    pagination_class = DefaultPagination

    def get_queryset(self):
        user = self.request.user
        rows = scope_queryset_to_user_branch(InvoiceReturn.objects.filter(company=user.company), user, "branch_id")
        return rows.select_related(
            "branch", "warehouse", "posted_by", "sales_rep", "sales_invoice__customer", "purchase_invoice__supplier"
        ).prefetch_related("lines__product__unit")

    @extend_schema(
        summary="List returns",
        tags=TAGS,
        parameters=[
            KIND,
            OpenApiParameter("invoice", OpenApiTypes.UUID, description="The returns of one invoice."),
            OpenApiParameter("status", str, enum=["draft", "posted"]),
            lists.SEARCH_PARAMETER,
            lists.ordering_parameter(ORDERING),
        ],
        responses=ReturnRowSerializer(many=True),
    )
    def list(self, request):
        params = request.query_params
        kind = params["kind"]
        invoice = services.FIELD[kind]
        rows = self.get_queryset().filter(kind=kind)
        if params.get("invoice"):
            rows = rows.filter(**{invoice: serializers.UUIDField().run_validation(params["invoice"])})
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"]))
        partner = "customer" if kind == "sales" else "supplier"
        rows = lists.search(
            rows, params.get("search"), "number", f"{invoice}__invoice_number", f"{invoice}__{partner}__name"
        )
        page = self.paginate_queryset(lists.order(rows, params.get("ordering") or "-date", ORDERING))
        return self.get_paginated_response(ReturnRowSerializer(page, many=True).data)

    @extend_schema(
        summary="What of an invoice can still be returned",
        tags=TAGS,
        parameters=[KIND, OpenApiParameter("invoice", OpenApiTypes.UUID, required=True)],
        responses=ReturnableLineSerializer(many=True),
    )
    @action(detail=False, methods=["get"], pagination_class=None)
    def returnable(self, request):
        pk = serializers.UUIDField().run_validation(request.query_params.get("invoice"))
        invoice = invoice_of(request.user, request.query_params["kind"], pk)
        items = invoice.items.select_related("product__unit").order_by("created_at")
        left = services.lots_left(invoice, request.query_params["kind"] == "sales")
        return Response(ReturnableLineSerializer(items, many=True, context={"lots": left, "expiry": expiry_of(left)}).data)

    @extend_schema(summary="Write a return as a draft", tags=TAGS, request=WriteReturnSerializer, responses={201: ReturnSerializer})
    def create(self, request):
        document = services.write(request.user, **self._read())
        return self._reply(document.pk, status.HTTP_201_CREATED)

    @extend_schema(summary="Write a draft again", tags=TAGS, request=WriteReturnSerializer, responses=ReturnSerializer)
    def update(self, request, pk=None):
        document = self.get_object()
        data = self._read()
        if data["kind"] != document.kind or data["invoice"].pk != document.invoice.pk:
            raise serializers.ValidationError({"invoice": "The invoice of a return cannot be changed."})
        services.write(request.user, existing=document.pk, **data)
        return self._reply(pk)

    @extend_schema(summary="Delete a draft", tags=TAGS)
    def destroy(self, request, pk=None):
        services.delete(self.get_object().pk)
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        summary="Post: the goods move, and the invoice is worth less",
        tags=TAGS,
        request=None,
        responses=ReturnSerializer,
    )
    @action(detail=True, methods=["post"], url_path="post")
    def post_return(self, request, pk=None):
        with refused():
            services.post(self.get_object().pk, request.user)
        return self._reply(pk)

    def _read(self):
        serializer = WriteReturnSerializer(data=self.request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def _reply(self, pk, code=status.HTTP_200_OK):
        return Response(self.get_serializer(self.get_queryset().get(pk=pk)).data, status=code)
