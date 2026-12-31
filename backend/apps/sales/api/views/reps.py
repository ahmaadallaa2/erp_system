from django.db import transaction
from django.db.models import Count, Q
from django.db.models.deletion import ProtectedError
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.api import lists, rows
from apps.core.api.analytics import DashboardFilterSerializer, read_scope
from apps.core.api.pagination import DefaultPagination, OptionalPagination
from apps.core.models import AuditLog
from apps.core.models.base import log_change
from apps.sales.models import SalesRep, SalesTarget
from apps.sales.services.reps import collections, with_achieved
from apps.users.api.permissions import HasERPActionPermission, HasERPResourcePermission, IsCompanyMember, report_branch

from ..serializers.reps import CollectionSerializer, SalesRepSerializer, SalesTargetSerializer

TAGS = ["Sales reps"]


def of_branch(user, path=""):
    """
    Reps of the branch of the user, and those who sell for every branch. With a `path`, also the rows without a rep.
    """
    branch = report_branch(user)  # refuses who has neither the whole company nor a branch
    if branch is None:
        return Q()
    # True for no rep as well: a rep that is not there has no branch.
    return Q(**{f"{path}branch__isnull": True}) | Q(**{f"{path}branch": branch})


class _OfOwnBranch(BasePermission):
    """Reads may show what the whole company shares. A user of one branch writes only what belongs to that branch."""

    message = "This belongs to the whole company. A user who sees every branch can change it."

    def has_permission(self, request, view):
        report_branch(request.user)
        return True

    def has_object_permission(self, request, view, record):
        return request.method in SAFE_METHODS or view.get_serializer().get_can_edit(record)


class _LoggedDelete:
    def perform_destroy(self, instance):
        log_change(instance, AuditLog.ACTION_DELETE)
        instance.delete()


@extend_schema_view(
    list=extend_schema(
        summary="List sales reps",
        tags=TAGS,
        parameters=[lists.SEARCH_PARAMETER, lists.ACTIVE_PARAMETER, lists.ordering_parameter(["name", "branch"])],
    ),
    retrieve=extend_schema(summary="Retrieve a sales rep", tags=TAGS),
    create=extend_schema(summary="Create a sales rep", tags=TAGS),
    partial_update=extend_schema(summary="Update a sales rep", tags=TAGS),
    destroy=extend_schema(summary="Delete a sales rep who is on no document and no customer", tags=TAGS),
)
class SalesRepViewSet(_LoggedDelete, viewsets.ModelViewSet):
    serializer_class = SalesRepSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission, _OfOwnBranch]
    erp_resource = "sales.rep"
    pagination_class = OptionalPagination
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        user, params = self.request.user, self.request.query_params
        reps = SalesRep.objects.filter(of_branch(user), company=user.company).select_related("user", "branch")
        reps = reps.annotate(customer_count=Count("customers", filter=Q(customers__is_deleted=False)))
        reps = lists.active(reps, params.get("is_active"))
        reps = lists.search(reps, params.get("search"), "name", "phone")
        return lists.order(reps, params.get("ordering") or "name", {"name": "name", "branch": "branch__name"})

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)

    @transaction.atomic
    def perform_destroy(self, instance):
        for target in instance.targets.all():
            log_change(target, AuditLog.ACTION_DELETE)
        try:
            super().perform_destroy(instance)
        except ProtectedError as error:
            raise ValidationError("This sales rep is on documents or customers. Close the rep instead.") from error


class _TargetFilterSerializer(serializers.Serializer):
    month = serializers.DateField(required=False)
    of = serializers.ChoiceField(choices=["rep", "customer"], required=False)


@extend_schema_view(
    list=extend_schema(
        summary="List targets with what was achieved",
        tags=TAGS,
        parameters=[_TargetFilterSerializer, lists.SEARCH_PARAMETER, lists.ordering_parameter(["month", "amount"])],
    ),
    retrieve=extend_schema(summary="Retrieve a target", tags=TAGS),
    create=extend_schema(summary="Create the target of a rep or a customer for a month", tags=TAGS),
    partial_update=extend_schema(summary="Update a target", tags=TAGS),
    destroy=extend_schema(summary="Delete a target", tags=TAGS),
)
class SalesTargetViewSet(_LoggedDelete, viewsets.ModelViewSet):
    serializer_class = SalesTargetSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasERPResourcePermission, _OfOwnBranch]
    erp_resource = "sales.target"
    pagination_class = DefaultPagination
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        user, params = self.request.user, self.request.query_params
        filters = _TargetFilterSerializer(data=params)
        filters.is_valid(raise_exception=True)
        chosen = filters.validated_data
        targets = SalesTarget.objects.filter(of_branch(user, "sales_rep__"), company=user.company)
        targets = targets.select_related("sales_rep", "customer")
        if "month" in chosen:
            targets = targets.filter(month=chosen["month"].replace(day=1))
        if "of" in chosen:
            targets = targets.filter(sales_rep__isnull=chosen["of"] == "customer")
        targets = lists.search(targets, params.get("search"), "sales_rep__name", "customer__name")
        return lists.order(targets, params.get("ordering") or "-month", {"month": "month", "amount": "amount"})

    def list(self, request):
        page = with_achieved(self.paginate_queryset(self.get_queryset()), report_branch(request.user))
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    def retrieve(self, request, pk=None):
        return Response(self._read(self.get_object()))

    def _read(self, target):
        return self.get_serializer(with_achieved([target], report_branch(self.request.user))[0]).data

    def create(self, request):
        return Response(self._read(self._saved()), status=201)

    def partial_update(self, request, pk=None):
        return Response(self._read(self._saved(self.get_object())))

    def _saved(self, target=None):
        serializer = self.get_serializer(target, data=self.request.data, partial=target is not None)
        serializer.is_valid(raise_exception=True)
        return serializer.save(company=self.request.user.company)


class CanViewCollections(HasERPActionPermission):
    action = "sales.collection.view"


class _CollectionsSerializer(serializers.Serializer):
    start_date = serializers.DateField()
    end_date = serializers.DateField()
    rows = CollectionSerializer(many=True)
    totals = CollectionSerializer()


class CollectionsAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, CanViewCollections]

    @extend_schema(
        summary="Collections by sales rep",
        description="Posted receipts of customers and what was refunded, by the rep on the receipt.",
        tags=TAGS,
        parameters=[
            DashboardFilterSerializer,
            lists.SEARCH_PARAMETER,
            OpenApiParameter("ordering", str, enum=["name", "-name", "received", "-received", "net", "-net"]),
        ],
        responses=_CollectionsSerializer,
    )
    def get(self, request):
        scope = read_scope(request)
        found = rows.search(collections(scope.company, scope.start, scope.end, scope.branch), request.query_params.get("search"), "name")
        totals = {key: sum(row[key] for row in found) for key in ("receipt_count", "received", "refunded", "net")}
        body = {
            "start_date": scope.start,
            "end_date": scope.end,
            "rows": rows.order(found, request.query_params.get("ordering") or "-net", ["name", "received", "net"]),
            "totals": {"id": None, "name": "", **totals},
        }
        return Response(_CollectionsSerializer(body).data)
