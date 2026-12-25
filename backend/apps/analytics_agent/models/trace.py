"""The trace of every question (ADR-0004, FR-24). Written once, never changed: a PostgreSQL trigger refuses the rest."""

import uuid

from django.conf import settings
from django.db import models

from apps.analytics_agent.contracts.plan import Intent


class AppendOnlyError(TypeError):
    pass


class AppendOnly(models.Model):
    """A plain model, not BaseModel: that one writes an AuditLog row and `updated_*` on every save (OI-07)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError(f"{type(self).__name__} is append-only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError(f"{type(self).__name__} is append-only")


class Conversation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    company = models.ForeignKey("core.Company", on_delete=models.PROTECT, related_name="+")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["company", "user", "-created_at"], name="analytics_conv_owner")]


class AgentTurn(AppendOnly):
    OUTCOMES = [(x, x) for x in ("answered", "clarification", "refused", "not_available", "failed")]

    conversation = models.ForeignKey(Conversation, on_delete=models.PROTECT, related_name="turns")
    company = models.ForeignKey("core.Company", on_delete=models.PROTECT, related_name="+")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    # The scope that was used: null for a user who sees the whole company (OI-09).
    branch = models.ForeignKey("core.Branch", on_delete=models.PROTECT, null=True, related_name="+")
    turn_index = models.PositiveIntegerField()

    question = models.TextField()
    language = models.CharField(max_length=2, choices=[("ar", "ar"), ("en", "en")])

    outcome = models.CharField(max_length=20, choices=OUTCOMES)
    intent = models.CharField(max_length=20, blank=True, choices=[(x, x) for x in Intent.__args__])
    derived = models.JSONField(null=True)
    # {"text", "candidates", "where", "plan"}: enough to go on when the user picks a candidate.
    clarification = models.JSONField(null=True)
    viz_spec = models.JSONField(null=True)
    answer_text = models.TextField(blank=True)
    explanation_source = models.CharField(max_length=10, blank=True, choices=[("llm", "llm"), ("template", "template")])
    grounding_passed = models.BooleanField(null=True)
    ungrounded_numbers = models.JSONField(null=True)
    error_code = models.CharField(max_length=40, blank=True)

    llm_outputs = models.JSONField(default=list)
    validation_errors = models.JSONField(default=list)
    model_name = models.CharField(max_length=100)
    model_digest = models.CharField(max_length=100, blank=True)
    llm_endpoint = models.CharField(max_length=10, choices=[("local", "local"), ("cloud", "cloud")], default="local")
    prompt_version = models.CharField(max_length=40)
    agent_version = models.CharField(max_length=64)
    timings = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["conversation", "turn_index"]
        constraints = [models.UniqueConstraint(fields=["conversation", "turn_index"], name="analytics_turn_index")]
        indexes = [models.Index(fields=["company", "-created_at"], name="analytics_turn_company")]


class ToolCallRecord(AppendOnly):
    STATUSES = [(x, x) for x in ("ok", "error", "timeout", "denied")]

    turn = models.ForeignKey(AgentTurn, on_delete=models.PROTECT, related_name="calls")
    seq = models.PositiveSmallIntegerField()
    tool_name = models.CharField(max_length=60)
    params_proposed = models.JSONField(null=True)
    params_resolved = models.JSONField(null=True)
    status = models.CharField(max_length=10, choices=STATUSES)
    facts = models.JSONField(null=True)
    facts_sha256 = models.CharField(max_length=64, blank=True)
    row_count = models.PositiveIntegerField(null=True)
    duration_ms = models.PositiveIntegerField(null=True)
    error_message = models.TextField(blank=True)

    class Meta:
        ordering = ["turn", "seq"]
        constraints = [models.UniqueConstraint(fields=["turn", "seq"], name="analytics_call_seq")]
