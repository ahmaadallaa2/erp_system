"""Typed access to the ANALYTICS_* settings (config/settings.py, architecture §13)."""

from dataclasses import dataclass
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone

MAX_QUESTION = 1000


@dataclass(frozen=True)
class AgentConfig:
    ollama_host: str
    model: str
    model_digest: str
    seed: int
    num_ctx: int
    tz: ZoneInfo
    fixed_today: date | None
    max_tool_calls: int
    max_plan_calls: int
    tool_timeout_s: float
    llm_timeout_s: float
    question_timeout_s: float
    context_turns: int

    @property
    def today(self) -> date:
        return self.fixed_today or timezone.now().astimezone(self.tz).date()

    @property
    def data_as_of(self) -> datetime:
        """The moment the figures stand for: now, or the end of the fixed day of a frozen dataset."""
        if self.fixed_today:
            return datetime.combine(self.fixed_today, time(23, 59, 59), tzinfo=self.tz)
        return timezone.now()


def get_config() -> AgentConfig:
    fixed = settings.ANALYTICS_FIXED_TODAY
    return AgentConfig(
        ollama_host=settings.OLLAMA_HOST,
        model=settings.ANALYTICS_MODEL,
        model_digest=settings.ANALYTICS_MODEL_DIGEST,
        seed=settings.ANALYTICS_SEED,
        num_ctx=settings.ANALYTICS_NUM_CTX,
        tz=ZoneInfo(settings.ANALYTICS_DEFAULT_TIMEZONE),
        fixed_today=date.fromisoformat(fixed) if fixed else None,
        max_tool_calls=settings.ANALYTICS_MAX_TOOL_CALLS,
        max_plan_calls=3,
        tool_timeout_s=settings.ANALYTICS_TOOL_TIMEOUT_S,
        llm_timeout_s=settings.ANALYTICS_LLM_TIMEOUT_S,
        question_timeout_s=settings.ANALYTICS_QUESTION_TIMEOUT_S,
        context_turns=settings.ANALYTICS_CONTEXT_TURNS,
    )
