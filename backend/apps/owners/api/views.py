from uuid import UUID

from django.db import transaction
from django.db.models import ProtectedError
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.exceptions import Conflict
from apps.core.api.pagination import DefaultPagination
from apps.core.services.locks import lock
from apps.notifications.services import forget
from apps.owners import services
from apps.owners.models import Distribution, Movement, Owner, ShareTable
from apps.users.api.permissions import HasERPResourcePermission, IsCompanyMember

from .serializers import (
    DistributionRowSerializer,
    DistributionSerializer,
    MovementSerializer,
    OwnerSerializer,
    PeriodSerializer,
    ProposalSerializer,
    ReasonSerializer,
    ShareTableSerializer,
    StatementSerializer,
    SummarySerializer,
    WriteDistributionSerializer,
)

TAGS = ["Owners and profit"]
STATUS = OpenApiParameter("status", str, description="One status or more, with commas.")


class _CompanyView(viewsets.GenericViewSet):
    """These records belong to the company as a whole, so they have no branch."""

    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission]
    model = None

    def get_queryset(self):
        return self.model.objects.filter(company=self.request.user.company)

    def _reason(self):
        body = ReasonSerializer(data=self.request.data)
        body.is_valid(raise_exception=True)
        return body.validated_data["reason"]


@extend_schema_view(
    create=extend_schema(summary="Add an owner", tags=TAGS),
    partial_update=extend_schema(summary="Change an owner", tags=TAGS),
)
class OwnerViewSet(mixins.CreateModelMixin, mixins.UpdateModelMixin, _CompanyView):
    model = Owner
    serializer_class = OwnerSerializer
    erp_resource = "owners.owner"
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    @extend_schema(summary="Every owner with shares, capital, profit and balance", tags=TAGS, responses=SummarySerializer)
    def list(self, request):
        return Response(SummarySerializer(services.summary(request.user.company)).data)

    @extend_schema(summary="Delete an owner who has no records", tags=TAGS)
    def destroy(self, request, pk=None):
        try:
            self.get_object().delete()
        except ProtectedError as exc:
            raise ValidationError("This owner has shares or movements, so the record stays.") from exc
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(summary="Everything between the company and one owner", tags=TAGS, responses=StatementSerializer)
    @action(detail=True)
    def statement(self, request, pk=None):
        owner = self.get_object()
        return Response(StatementSerializer({"owner": owner, **services.statement(owner)}).data)


class ShareTableViewSet(_CompanyView):
    model = ShareTable
    serializer_class = ShareTableSerializer
    erp_resource = "owners.owner"

    @extend_schema(summary="The shares and how they changed, newest first", tags=TAGS)
    def list(self, request):
        return Response(self.get_serializer(self.get_queryset().prefetch_related("shares__owner"), many=True).data)

    @extend_schema(summary="Set the shares from a day on", tags=TAGS)
    def create(self, request):
        body = self.get_serializer(data=request.data)
        body.is_valid(raise_exception=True)
        table = services.write_shares(request.user, **{"notes": "", **body.validated_data})
        return Response(self.get_serializer(table).data, status=status.HTTP_201_CREATED)

    @extend_schema(summary="Delete shares that divided no profit", tags=TAGS)
    def destroy(self, request, pk=None):
        services.delete_shares(self.get_object().pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


MOVEMENT_ORDER = {"number": "number", "date": "date", "amount": "amount", "owner": "owner__name"}


@extend_schema_view(
    list=extend_schema(
        summary="List the money between the company and its owners",
        tags=TAGS,
        parameters=[STATUS, OpenApiParameter("owner", str), lists.SEARCH_PARAMETER, lists.ordering_parameter(MOVEMENT_ORDER)],
    ),
    retrieve=extend_schema(summary="Read one movement", tags=TAGS),
    create=extend_schema(summary="Write a movement. It waits for approval", tags=TAGS),
    partial_update=extend_schema(summary="Change a movement that waits", tags=TAGS),
    destroy=extend_schema(summary="Delete a movement that waits", tags=TAGS),
)
class MovementViewSet(viewsets.ModelViewSet, _CompanyView):
    model = Movement
    serializer_class = MovementSerializer
    pagination_class = DefaultPagination
    erp_resource = "owners.movement"
    erp_verbs = {"approve": "approve", "cancel": "approve"}
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        rows = super().get_queryset().select_related("owner", "account", "created_by", "posted_by")
        if self.action != "list":
            return rows
        params = self.request.query_params
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"]))
        if params.get("owner"):
            rows = rows.filter(owner=_uuid(params["owner"]))
        rows = lists.search(rows, params.get("search"), "number", "owner__name", "notes")
        return lists.order(rows, params.get("ordering") or "-date", MOVEMENT_ORDER)

    def perform_create(self, serializer):
        services.movement_sent(serializer.save(), self.request.user)

    @transaction.atomic
    def perform_update(self, serializer):
        _only_draft(serializer.instance)
        serializer.save()

    @transaction.atomic
    def perform_destroy(self, instance):
        _only_draft(instance)
        forget(instance)
        instance.delete()

    @extend_schema(summary="Approve and post: the money moves", tags=TAGS, request=None)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        services.approve_movement(self.get_object().pk, request.user)
        return Response(self.get_serializer(self.get_object()).data)

    @extend_schema(summary="Cancel a posted movement", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        services.cancel_movement(self.get_object().pk, request.user, self._reason())
        return Response(self.get_serializer(self.get_object()).data)


DISTRIBUTION_ORDER = {"number": "number", "date": "date", "amount": "amount"}


class DistributionViewSet(mixins.RetrieveModelMixin, _CompanyView):
    model = Distribution
    serializer_class = DistributionSerializer
    pagination_class = DefaultPagination
    erp_resource = "owners.distribution"
    erp_verbs = {"approve": "approve", "cancel": "approve"}

    def get_queryset(self):
        return super().get_queryset().select_related("shares", "created_by", "approved_by")

    @extend_schema(
        summary="List the profit distributions",
        tags=TAGS,
        parameters=[STATUS, lists.ordering_parameter(DISTRIBUTION_ORDER)],
        responses=DistributionRowSerializer(many=True),
    )
    def list(self, request):
        rows, params = self.get_queryset(), request.query_params
        if params.get("status"):
            rows = rows.filter(status__in=lists.statuses(params["status"], Distribution.Status.values))
        page = self.paginate_queryset(lists.order(rows, params.get("ordering") or "-date", DISTRIBUTION_ORDER))
        return self.get_paginated_response(DistributionRowSerializer(page, many=True).data)

    @extend_schema(summary="Read one distribution", tags=TAGS)
    def retrieve(self, request, pk=None):
        return Response(self._read(pk))

    @extend_schema(summary="What each owner would get", tags=TAGS, parameters=[PeriodSerializer], responses=ProposalSerializer)
    @action(detail=False)
    def preview(self, request):
        query = PeriodSerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        wanted = query.validated_data
        plan = services.propose(request.user.company, wanted["period_start"], wanted["period_end"], wanted.get("amount"))
        return Response(ProposalSerializer(plan).data)

    @extend_schema(
        summary="Write a distribution. It waits for approval",
        tags=TAGS,
        request=WriteDistributionSerializer,
        responses={201: DistributionSerializer},
    )
    def create(self, request):
        return Response(self._read(self._write()), status=status.HTTP_201_CREATED)

    @extend_schema(summary="Rewrite one that waits", tags=TAGS, request=WriteDistributionSerializer)
    def update(self, request, pk=None):
        return Response(self._read(self._write(self.get_object().pk)))

    @extend_schema(summary="Delete one that waits", tags=TAGS)
    @transaction.atomic
    def destroy(self, request, pk=None):
        document = self.get_object()
        _only_draft(document)
        forget(document)
        document.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(summary="Approve: every owner's balance gets their part", tags=TAGS, request=None)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        services.approve_distribution(self.get_object().pk, request.user)
        return Response(self._read(pk))

    @extend_schema(summary="Cancel an approved distribution", tags=TAGS, request=ReasonSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        services.cancel_distribution(self.get_object().pk, request.user, self._reason())
        return Response(self._read(pk))

    def _write(self, existing=None):
        body = WriteDistributionSerializer(data=self.request.data)
        body.is_valid(raise_exception=True)
        return services.write_distribution(self.request.user, existing=existing, **body.validated_data).pk

    def _read(self, pk):
        self.kwargs["pk"] = pk
        return DistributionSerializer(self.get_object()).data


def _only_draft(document):
    if lock(document).status != "draft":
        raise Conflict("The document has changed. Refresh the page.")


def _uuid(value):
    try:
        return UUID(value)
    except ValueError as exc:
        raise ValidationError({"owner": "Not a valid id."}) from exc
