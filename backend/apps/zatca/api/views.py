from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.db import transaction
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.api import lists
from apps.core.api.exceptions import refused
from apps.core.services.locks import lock
from apps.core.api.pagination import DefaultPagination
from apps.users.api.permissions import HasERPActionPermission, IsCompanyMember
from apps.users.roles import has_erp_action_permission, scope_queryset_to_user_branch
from apps.zatca import qr as qr_code
from apps.zatca import services
from apps.zatca.client import Refused, Unreachable
from apps.zatca.models import EInvoice, ZatcaUnit

from .serializers import EInvoiceSerializer, LinkSerializer, QrSerializer, UnitSerializer

TAGS = ["ZATCA"]


class CanManage(HasERPActionPermission):
    action = "zatca.unit.manage"


class CanView(HasERPActionPermission):
    action = "zatca.document.view"


class CanSend(HasERPActionPermission):
    action = "zatca.document.send"


def _unit(company):
    return ZatcaUnit.objects.get_or_create(company=company)[0]


class UnitAPIView(APIView):
    """How the company is linked to ZATCA."""

    permission_classes = [IsAuthenticated, IsCompanyMember, CanManage]

    @extend_schema(summary="The e-invoicing unit of the company", tags=TAGS, responses=UnitSerializer)
    def get(self, request):
        return Response(UnitSerializer(_unit(request.user.company)).data)

    @extend_schema(summary="Change its details", tags=TAGS, request=UnitSerializer, responses=UnitSerializer)
    def patch(self, request):
        serializer = UnitSerializer(_unit(request.user.company), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            # Read again: a posting takes the next place in the chain on the same record.
            lock(serializer.instance)
            serializer.save()
        return Response(serializer.data)


class LinkAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanManage]

    @extend_schema(
        summary="Link the company with a one-time code",
        description="From then on every posted sales invoice and credit note is signed and has to be sent.",
        tags=TAGS,
        request=LinkSerializer,
        responses=UnitSerializer,
    )
    def post(self, request):
        serializer = LinkSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        unit = _unit(request.user.company)
        try:
            with refused():
                services.link(unit, serializer.validated_data["otp"])
        except (Refused, Unreachable) as exc:
            raise ValidationError({"zatca": getattr(exc, "messages", None) or [str(exc)]}) from exc
        return Response(UnitSerializer(unit).data)

    @extend_schema(summary="Stop issuing e-invoices", tags=TAGS, responses=UnitSerializer)
    def delete(self, request):
        unit = _unit(request.user.company)
        services.unlink(unit)
        return Response(UnitSerializer(unit).data)


class EInvoiceViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = EInvoiceSerializer
    pagination_class = DefaultPagination

    def get_permissions(self):
        allowed = CanSend if self.action in ("send", "send_waiting") else CanView
        return [IsAuthenticated(), IsCompanyMember(), allowed()]

    def get_queryset(self):
        user = self.request.user
        rows = scope_queryset_to_user_branch(
            EInvoice.objects.filter(company=user.company), user, "sales_invoice__branch_id", "invoice_return__branch_id"
        )
        return rows.select_related("sales_invoice__customer", "invoice_return__sales_invoice__customer").defer(
            "xml", "cleared_xml"
        )

    @extend_schema(
        summary="List e-invoices",
        tags=TAGS,
        parameters=[
            OpenApiParameter("status", str, description="One status or more, with commas."),
            lists.SEARCH_PARAMETER,
        ],
        responses=EInvoiceSerializer(many=True),
    )
    def list(self, request):
        rows = self.get_queryset()
        if request.query_params.get("status"):
            rows = rows.filter(status__in=lists.statuses(request.query_params["status"], EInvoice.Status.values))
        rows = lists.search(
            rows, request.query_params.get("search"), "sales_invoice__invoice_number", "invoice_return__number",
            "sales_invoice__customer__name", "invoice_return__sales_invoice__customer__name",
        )  # fmt: skip
        page = self.paginate_queryset(rows.order_by("-counter", "-id"))
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    @extend_schema(summary="The signed XML", tags=TAGS, responses={(200, "application/xml"): OpenApiTypes.BINARY})
    @action(detail=True, methods=["get"])
    def xml(self, request, pk=None):
        issued = self.get_object()
        reply = HttpResponse(issued.xml, content_type="application/xml; charset=utf-8")
        reply["Content-Disposition"] = f'attachment; filename="{issued.number}.xml"'
        return reply

    @extend_schema(summary="Send one document to ZATCA", tags=TAGS, request=None, responses=EInvoiceSerializer)
    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        with refused():
            services.send(self.get_object().pk)
        return Response(self.get_serializer(self.get_object()).data)

    @extend_schema(summary="Send everything that waits", tags=TAGS, request=None)
    @action(detail=False, methods=["post"], url_path="send-waiting")
    def send_waiting(self, request):
        return Response(services.send_waiting(request.user.company, seconds=90))


class QrAPIView(APIView):
    """The QR code to print on a posted sales invoice or credit note."""

    permission_classes = [IsAuthenticated, IsCompanyMember]

    @extend_schema(
        summary="The QR code of an invoice",
        tags=TAGS,
        parameters=[
            OpenApiParameter("kind", str, enum=["invoice", "return"], required=True),
            OpenApiParameter("id", OpenApiTypes.UUID, required=True),
        ],
        responses=QrSerializer,
    )
    def get(self, request):
        kind = serializers.ChoiceField(choices=["invoice", "return"]).run_validation(request.query_params.get("kind"))
        pk = serializers.UUIDField().run_validation(request.query_params.get("id"))
        permission = "sales.invoice.view" if kind == "invoice" else "sales.return.view"
        if not has_erp_action_permission(request.user, permission):
            self.permission_denied(request, message=HasERPActionPermission.message)
        rows = services.document_of(request.user.company, kind, pk)
        document = get_object_or_404(scope_queryset_to_user_branch(rows, request.user, "branch_id"))
        code = services.qr_of(document) if kind == "invoice" or document.kind == "sales" else ""
        issued = getattr(document, "e_invoice", None)
        body = {"qr": code, "image": qr_code.image(code) if code else "", "document": issued}
        return Response(QrSerializer(body).data, status=status.HTTP_200_OK)
