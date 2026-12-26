from django.db.models import Prefetch
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.core.api import lists
from apps.core.api.pagination import DefaultPagination
from apps.users.api.permissions import HasBranchAccess, HasERPActionPermission, IsCompanyMember
from apps.users.roles import scope_queryset_to_user_branch

from .. import services
from ..models import DecisionLine, PurchaseDecision
from .serializers import (
    DecideSerializer,
    DecisionRowSerializer,
    NewDecisionSerializer,
    OutcomeSerializer,
    OwnPlanSerializer,
    PurchaseDecisionSerializer,
    RecalculateSerializer,
)

ORDERING = {"created_at": "created_at", "budget": "budget"}
TAGS = ["Purchase Decisions"]


class CanDecidePurchases(HasERPActionPermission):
    action = "purchases.invoice.create"


class PurchaseDecisionViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """What to buy within a budget. A decision is a record: it buys nothing, and it is never changed or deleted."""

    serializer_class = PurchaseDecisionSerializer
    permission_classes = [IsAuthenticated, IsCompanyMember, HasBranchAccess, CanDecidePurchases]
    pagination_class = DefaultPagination

    def get_queryset(self):
        user = self.request.user
        decisions = PurchaseDecision.objects.filter(company=user.company)
        return scope_queryset_to_user_branch(decisions, user, "branch_id").select_related(
            "warehouse", "created_by", "decided_by"
        )

    @extend_schema(
        summary="List purchase decisions",
        tags=TAGS,
        parameters=[
            OpenApiParameter("search", str, description="Part of the number."),
            OpenApiParameter("status", str, description="One status or more, with commas. `open`: not decided."),
            lists.ordering_parameter(ORDERING),
        ],
        responses=DecisionRowSerializer(many=True),
    )
    def list(self, request):
        params = request.query_params
        rows = lists.search(self.get_queryset(), params.get("search"), "number")
        if params.get("status"):
            asked = params["status"].replace("open", ",".join(PurchaseDecision.OPEN))
            rows = rows.filter(status__in=lists.statuses(asked, PurchaseDecision.Status.values))
        page = self.paginate_queryset(lists.order(rows, params.get("ordering"), ORDERING))
        return self.get_paginated_response(DecisionRowSerializer(page, many=True).data)

    @extend_schema(summary="Read a purchase decision", tags=TAGS)
    def retrieve(self, request, pk=None):
        return self._reply(self.get_object().pk)

    @extend_schema(
        summary="Step 1: save the inputs", tags=TAGS, request=NewDecisionSerializer,
        responses={201: PurchaseDecisionSerializer},
    )  # fmt: skip
    def create(self, request):
        decision = services.create_decision(request.user, **self._read(NewDecisionSerializer))
        return self._reply(decision.pk, status.HTTP_201_CREATED)

    @extend_schema(
        summary="Step 2: save the owner's quantities",
        description="Once only. Before it, no reply holds anything of the proposal.",
        tags=TAGS,
        request=OwnPlanSerializer,
    )
    def own_plan(self, request, pk=None):
        decision = self.get_object()
        services.save_own_plan(decision.pk, request.user, self._read(OwnPlanSerializer)["lines"])
        return self._reply(decision.pk)

    @extend_schema(summary="Step 3: change forecasts and calculate again", tags=TAGS, request=RecalculateSerializer)
    def recalculate(self, request, pk=None):
        decision = self.get_object()
        services.recalculate(decision.pk, request.user, **self._read(RecalculateSerializer))
        return self._reply(decision.pk)

    @extend_schema(summary="Step 5: accept, edit or reject", tags=TAGS, request=DecideSerializer)
    def decide(self, request, pk=None):
        decision = self.get_object()
        data = self._read(DecideSerializer)
        services.decide(decision.pk, request.user, quantities=data.pop("lines", None), **data)
        return self._reply(decision.pk)

    @extend_schema(
        summary="Step 6: expected against actual",
        description="It compares. It does not say that the decision caused what happened.",
        tags=TAGS,
        responses=OutcomeSerializer,
    )
    def outcome(self, request, pk=None):
        return Response(OutcomeSerializer(services.outcome(self.get_object())).data)

    def _read(self, serializer_class):
        serializer = serializer_class(data=self.request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    def _reply(self, pk, code=status.HTTP_200_OK):
        lines = DecisionLine.objects.select_related("product__unit").defer("history")
        decision = self.get_queryset().prefetch_related(Prefetch("lines", lines), "proposals").get(pk=pk)
        return Response(PurchaseDecisionSerializer(decision).data, status=code)
