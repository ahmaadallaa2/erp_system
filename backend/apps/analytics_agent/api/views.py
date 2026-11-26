from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from drf_spectacular.utils import extend_schema

from apps.analytics_agent.services.pipeline import run_analytics_ask
from apps.analytics_agent.tools.registry import ToolRegistry
from apps.users.api.permissions import IsCompanyMember

from .serializers import (
    AnalyticsAskRequestSerializer,
    AnalyticsAskResponseSerializer,
    AnalyticsToolSerializer,
)


class AnalyticsToolsCatalogAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember]

    @extend_schema(
        summary="List conversational analytics tools",
        description=(
            "Return the allowlisted read-only analytics tool catalog. "
            "Tools wrap existing dashboard/report APIs or controlled ORM "
            "aggregates. No unrestricted SQL. Document RAG is a separate "
            "prior-work path under /api/ai-assistant/."
        ),
        tags=["Conversational Analytics"],
        responses={200: AnalyticsToolSerializer(many=True)},
    )
    def get(self, request):
        include_stretch = (
            request.query_params.get("include_stretch", "true").lower()
            not in {"0", "false", "no"}
        )
        return Response(ToolRegistry.catalog(include_stretch=include_stretch))


class AnalyticsAskAPIView(APIView):
    permission_classes = [IsAuthenticated, IsCompanyMember]

    @extend_schema(
        summary="Ask a conversational analytics question",
        description=(
            "Natural-language → intent/slots → server-side tool validation → "
            "read-only tool execution → chart/table/KPI packaging → explanation "
            "grounded only in tool outputs. Refuses write requests and questions "
            "outside the tool catalog. Optional local Ollama for explanations; "
            "falls back to a structured answer if Ollama is down."
        ),
        tags=["Conversational Analytics"],
        request=AnalyticsAskRequestSerializer,
        responses={200: AnalyticsAskResponseSerializer},
    )
    def post(self, request):
        serializer = AnalyticsAskRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payload = run_analytics_ask(
            request.user,
            serializer.validated_data["question"],
        )
        response_serializer = AnalyticsAskResponseSerializer(payload)
        return Response(response_serializer.data)
