"""
NL analytics pipeline:

  utterance → intent/slots → server validation → tool execution
           → viz plan → grounded explanation (Ollama optional)
"""

from __future__ import annotations

import time

from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.analytics_agent.services.explanation import explain_from_facts
from apps.analytics_agent.services.intent_router import propose_intent
from apps.analytics_agent.services.viz_planner import plan_visualization
from apps.analytics_agent.tools.registry import ToolRegistry


def run_analytics_ask(user, question: str) -> dict:
    started = time.perf_counter()
    proposal = propose_intent(question)

    if proposal.get("status") == "refuse":
        return _refusal_payload(
            question=question,
            reason=proposal.get("reason") or "Request refused.",
            proposal=proposal,
            started=started,
        )

    if proposal.get("status") == "clarify" or not proposal.get("tool"):
        return _refusal_payload(
            question=question,
            reason=proposal.get("reason")
            or "Could not answer with available analytics tools.",
            proposal=proposal,
            started=started,
            status="clarify",
        )

    tool_name = proposal["tool"]
    try:
        invocation = ToolRegistry.invoke(user, tool_name, proposal.get("params") or {})
    except PermissionDenied as exc:
        return _refusal_payload(
            question=question,
            reason=str(exc.detail if hasattr(exc, "detail") else exc),
            proposal=proposal,
            started=started,
            status="forbidden",
        )
    except ValidationError as exc:
        return _refusal_payload(
            question=question,
            reason=_validation_message(exc),
            proposal=proposal,
            started=started,
            status="invalid_params",
        )
    except Exception as exc:
        return _refusal_payload(
            question=question,
            reason=f"Tool execution failed: {exc}",
            proposal=proposal,
            started=started,
            status="tool_error",
        )

    viz = plan_visualization(tool_name, invocation["data"], question)
    explanation = explain_from_facts(
        question=question,
        tool_name=tool_name,
        tool_params=invocation["params"],
        tool_data=invocation["data"],
        viz=viz,
    )

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return {
        "status": "ok",
        "question": question,
        "answered": True,
        "intent": {
            "tool": tool_name,
            "params": invocation["params"],
            "router": proposal.get("router"),
            "reason": proposal.get("reason"),
        },
        "tool_trace": [
            {
                "tool": tool_name,
                "params": invocation["params"],
                "ok": True,
            }
        ],
        "result": invocation["data"],
        "visualization": viz,
        "explanation": explanation["explanation"],
        "explanation_meta": {
            "llm_used": explanation.get("llm_used"),
            "llm_fallback": explanation.get("llm_fallback"),
            "grounding": explanation.get("grounding"),
            "llm_error": explanation.get("llm_error"),
        },
        "provenance": {
            "tools": [tool_name],
            "company_scoped": True,
            "branch_scoped_from_jwt": True,
            "no_free_sql": True,
            "prior_work_note": (
                "Document RAG in apps.ai_assistant is prior work and is not "
                "used by this structured analytics path."
            ),
        },
        "latency_ms": elapsed_ms,
    }


def _refusal_payload(*, question, reason, proposal, started, status="refuse"):
    elapsed_ms = int((time.perf_counter() - started) * 1000)
    return {
        "status": status,
        "question": question,
        "answered": False,
        "intent": {
            "tool": proposal.get("tool"),
            "params": proposal.get("params") or {},
            "router": proposal.get("router"),
            "reason": proposal.get("reason"),
        },
        "tool_trace": [],
        "result": None,
        "visualization": None,
        "explanation": reason,
        "explanation_meta": {
            "llm_used": False,
            "llm_fallback": False,
            "grounding": "none",
        },
        "provenance": {
            "tools": [],
            "company_scoped": True,
            "branch_scoped_from_jwt": True,
            "no_free_sql": True,
            "refused": True,
        },
        "latency_ms": elapsed_ms,
    }


def _validation_message(exc: ValidationError) -> str:
    detail = getattr(exc, "detail", None)
    if detail is None:
        return str(exc)
    return str(detail)
