from django.db.models import Count, OuterRef, Subquery
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import generics
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from apps.analytics_agent.agent.orchestrator import ask, waiting_candidates
from apps.analytics_agent.api.permissions import IsAIAdmin, IsAIUser
from apps.analytics_agent.api.serializers import (
    AskReplySerializer,
    AskSerializer,
    ConversationSerializer,
    TraceRowSerializer,
    TraceSerializer,
)
from apps.analytics_agent.models import AgentTurn, Conversation
from apps.analytics_agent.services.reply import build_reply
from apps.analytics_agent.tools.registry import TOOLS
from apps.core.api.pagination import DefaultPagination
from apps.users.api.permissions import IsCompanyMember


class AskThrottle(UserRateThrottle):
    """The model answers one question at a time: one user must not fill the queue of all."""

    scope = "analytics_ask"


def own_conversations(user):
    return Conversation.objects.filter(user=user, company=user.company)


class AskAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, IsAIUser]
    throttle_classes = [AskThrottle]

    @extend_schema(
        summary="Ask a question about the company's data",
        description=(
            "Every question that is accepted answers 200 with one of five outcomes: answered, clarification, refused, "
            "not_available, failed. `candidate_id` is one of the candidates of the turn before."
        ),
        tags=["Analytics"],
        request=AskSerializer,
        responses={200: AskReplySerializer},
    )
    def post(self, request):
        data = AskSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        data = data.validated_data
        conversation = None
        if data.get("conversation_id"):
            conversation = own_conversations(request.user).filter(pk=data["conversation_id"]).first()
            if conversation is None:
                # Not 404: the page reads that as "the service is not there" (contract, E4).
                raise ValidationError({"conversation_id": ["This conversation does not exist."]})
        candidate = data.get("candidate_id")
        if candidate and (conversation is None or str(candidate) not in waiting_candidates(conversation)):
            raise ValidationError({"candidate_id": ["This choice was not offered by the last answer."]})
        turn, calls = ask(request.user, data["question"], conversation, candidate)
        return Response(build_reply(turn, calls))


class ToolListAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, IsAIUser]

    @extend_schema(summary="Tools the agent may call", tags=["Analytics"], responses={200: dict})
    def get(self, request):
        return Response([{"name": t.name, "description": t.description, "parameters": list(t.llm_params.model_fields)} for t in TOOLS.values()])


@extend_schema(summary="The caller's own conversations", tags=["Analytics"])
class ConversationListAPIView(generics.ListAPIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, IsAIUser]
    serializer_class = ConversationSerializer
    pagination_class = DefaultPagination

    def get_queryset(self):
        first = AgentTurn.objects.filter(conversation=OuterRef("pk")).order_by("turn_index").values("question")[:1]
        return own_conversations(self.request.user).annotate(title=Subquery(first), turn_count=Count("turns")).order_by("-created_at", "id")


class ConversationAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember, IsAIUser]

    @extend_schema(operation_id="analytics_conversation_turns", summary="The turns of one conversation, as they were answered", tags=["Analytics"], responses={200: AskReplySerializer(many=True)})
    def get(self, request, pk):
        conversation = generics.get_object_or_404(own_conversations(request.user), pk=pk)
        turns = conversation.turns.prefetch_related("calls").order_by("turn_index")
        return Response({"id": str(conversation.pk), "created_at": conversation.created_at, "turns": [build_reply(t, list(t.calls.all())) for t in turns]})


class TraceQueryset:
    permission_classes = [IsAuthenticated, IsCompanyMember, IsAIAdmin]

    def get_queryset(self):
        return AgentTurn.objects.filter(company=self.request.user.company).select_related("user").order_by("-created_at", "id")


@extend_schema(
    summary="Traces of the company",
    tags=["Analytics"],
    parameters=[OpenApiParameter("outcome"), OpenApiParameter("user"), OpenApiParameter("start_date"), OpenApiParameter("end_date")],
)
class TraceListAPIView(TraceQueryset, generics.ListAPIView):
    serializer_class = TraceRowSerializer
    pagination_class = DefaultPagination

    def get_queryset(self):
        queryset = super().get_queryset()
        fields = {"outcome": "outcome", "user": "user_id", "start_date": "created_at__date__gte", "end_date": "created_at__date__lte"}
        for name, lookup in fields.items():
            value = self.request.query_params.get(name)
            if value:
                try:
                    queryset = queryset.filter(**{lookup: value})
                except (ValueError, TypeError) as exc:
                    raise ValidationError({name: ["Not a valid value."]}) from exc
        return queryset


@extend_schema(summary="One trace with its tool calls and facts", tags=["Analytics"])
class TraceAPIView(TraceQueryset, generics.RetrieveAPIView):
    serializer_class = TraceSerializer

    def get_queryset(self):
        return super().get_queryset().prefetch_related("calls")
