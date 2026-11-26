from rest_framework import serializers


class AnalyticsAskRequestSerializer(serializers.Serializer):
    question = serializers.CharField(max_length=2000, trim_whitespace=True)

    def validate_question(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError("Question is required.")
        return value.strip()


class AnalyticsAskResponseSerializer(serializers.Serializer):
    status = serializers.CharField()
    question = serializers.CharField()
    answered = serializers.BooleanField()
    intent = serializers.DictField()
    tool_trace = serializers.ListField()
    result = serializers.JSONField(allow_null=True)
    visualization = serializers.JSONField(allow_null=True)
    explanation = serializers.CharField()
    explanation_meta = serializers.DictField()
    provenance = serializers.DictField()
    latency_ms = serializers.IntegerField()


class AnalyticsToolSerializer(serializers.Serializer):
    name = serializers.CharField()
    description = serializers.CharField()
    parameters = serializers.DictField()
    requires_accounting_permission = serializers.BooleanField()
    result_shape = serializers.CharField()
    backing = serializers.CharField()
    stretch = serializers.BooleanField(required=False)
