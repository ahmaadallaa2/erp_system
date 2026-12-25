from rest_framework import serializers

from apps.analytics_agent.conf import MAX_QUESTION
from apps.analytics_agent.models import AgentTurn, Conversation, ToolCallRecord


class AskSerializer(serializers.Serializer):
    question = serializers.CharField(max_length=MAX_QUESTION)
    conversation_id = serializers.UUIDField(required=False, allow_null=True)
    candidate_id = serializers.UUIDField(required=False, allow_null=True)


class AskReplySerializer(serializers.Serializer):
    """Documents the reply of services/reply.py. The full contract is in frontend/docs/ask-api-contract.md."""

    turn_id = serializers.UUIDField()
    conversation_id = serializers.UUIDField()
    question = serializers.CharField()
    outcome = serializers.ChoiceField(choices=AgentTurn.OUTCOMES)
    language = serializers.ChoiceField(choices=["ar", "en"])
    answer = serializers.CharField(allow_null=True)
    explanation_source = serializers.ChoiceField(choices=["llm", "template"], allow_null=True)
    viz = serializers.JSONField(allow_null=True)
    clarification = serializers.CharField(allow_null=True)
    candidates = serializers.JSONField()
    reason_code = serializers.CharField(allow_null=True)
    document_count = serializers.IntegerField(allow_null=True)
    provenance = serializers.JSONField(allow_null=True)
    timings_ms = serializers.JSONField()


class ConversationSerializer(serializers.ModelSerializer):
    title = serializers.CharField(help_text="The first question.")
    turn_count = serializers.IntegerField()

    class Meta:
        model = Conversation
        fields = ["id", "title", "turn_count", "created_at"]


class TraceRowSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source="user.full_name")

    class Meta:
        model = AgentTurn
        fields = ["id", "created_at", "user", "user_name", "question", "language", "outcome", "error_code", "explanation_source", "grounding_passed", "timings"]


class ToolCallSerializer(serializers.ModelSerializer):
    class Meta:
        model = ToolCallRecord
        exclude = ["id", "turn"]


class TraceSerializer(TraceRowSerializer):
    calls = ToolCallSerializer(many=True)

    class Meta:
        model = AgentTurn
        exclude = ["company"]
