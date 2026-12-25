"""The reply of the API (frontend/docs/ask-api-contract.md), built from the trace. What the user saw can therefore always
be shown again, and nothing reaches the user that is not in the trace."""

from apps.analytics_agent import texts
from apps.analytics_agent.models import AgentTurn, ToolCallRecord
from apps.analytics_agent.texts import pick


def _provenance(turn: AgentTurn, calls: list[ToolCallRecord]) -> dict | None:
    done = [c for c in calls if c.facts]
    if not done:
        return None
    seq = (turn.viz_spec or {}).get("source", {}).get("tool_call_seq", 1)
    shown = next((c for c in done if c.seq == seq), done[-1])
    facts = shown.facts
    sources = dict.fromkeys(pick(texts.SOURCES[c.tool_name], turn.language) for c in done)
    return {
        "tools": [{"name": c.tool_name, "params": c.params_resolved} for c in done],
        "data_source": "، ".join(sources) if turn.language == "ar" else ", ".join(sources),
        "currency": facts["currency"],
        "timezone": facts["timezone"],
        "period": facts["period"],
        "scope": facts["scope"],
        "data_as_of": facts["data_as_of"],
    }


def build_reply(turn: AgentTurn, calls: list[ToolCallRecord]) -> dict:
    answered = turn.outcome == "answered"
    asked = turn.clarification or {}
    counts = [c.facts["document_count"] for c in calls if c.facts and c.facts["document_count"] is not None]
    return {
        "turn_id": str(turn.pk),
        "conversation_id": str(turn.conversation_id),
        "question": turn.question,
        "outcome": turn.outcome,
        "language": turn.language,
        "answer": turn.answer_text if answered else None,
        "explanation_source": turn.explanation_source or None if answered else None,
        "viz": turn.viz_spec if answered else None,
        "clarification": asked.get("text") if turn.outcome == "clarification" else None,
        "candidates": asked.get("candidates", []) if turn.outcome == "clarification" else [],
        "reason_code": turn.error_code or None if not answered else None,
        "document_count": sum(counts) if answered and counts else None,
        "provenance": _provenance(turn, calls) if answered else None,
        "timings_ms": {k: turn.timings.get(k, 0) for k in ("total", "llm", "tools")},
    }
