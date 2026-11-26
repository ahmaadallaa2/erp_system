"""
LLM explanation grounded ONLY in tool JSON facts.

If Ollama is unavailable, return a structured deterministic explanation —
never invent numbers beyond the tool payload.
"""

from __future__ import annotations

import json

from django.conf import settings

from apps.analytics_agent.services.json_utils import dumps_facts


FALLBACK_PREFIX = "Structured answer (Ollama unavailable): "


def explain_from_facts(
    *,
    question: str,
    tool_name: str,
    tool_params: dict,
    tool_data: dict,
    viz: dict,
) -> dict:
    facts = {
        "tool": tool_name,
        "params": tool_params,
        "data": tool_data,
        "visualization": {
            "primary": viz.get("primary"),
            "chart_type": viz.get("chart_type"),
            "kpis": viz.get("kpis"),
        },
    }
    structured = _structured_explanation(question, facts, viz)

    if not getattr(settings, "ANALYTICS_USE_OLLAMA_EXPLANATION", True):
        return {
            "explanation": structured,
            "llm_used": False,
            "llm_fallback": True,
            "grounding": "tool_outputs_only",
        }

    try:
        llm_text = _call_ollama(question, facts)
        if not llm_text or not llm_text.strip():
            raise RuntimeError("Empty LLM response")
        return {
            "explanation": llm_text.strip(),
            "llm_used": True,
            "llm_fallback": False,
            "grounding": "tool_outputs_only",
        }
    except Exception as exc:
        return {
            "explanation": structured,
            "llm_used": False,
            "llm_fallback": True,
            "llm_error": str(exc),
            "grounding": "tool_outputs_only",
        }


def _structured_explanation(question: str, facts: dict, viz: dict) -> str:
    tool = facts["tool"]
    data = facts["data"]
    parts = [
        f"{FALLBACK_PREFIX}Answer grounded in tool `{tool}` only.",
        f"Question: {question}",
    ]

    kpis = viz.get("kpis") or []
    if kpis:
        kpi_bits = ", ".join(
            f"{item.get('label')}={item.get('value')}" for item in kpis[:8]
        )
        parts.append(f"Key figures: {kpi_bits}.")

    if tool == "sales_forecast" and data.get("status") != "stub":
        parts.append(data.get("reason") or "Forecast unavailable.")
        if data.get("week_11_gate"):
            parts.append(str(data["week_11_gate"]))
    elif isinstance(data, dict) and "total_sales" in data:
        parts.append(
            f"Posted sales total={data.get('total_sales')}, "
            f"invoices={data.get('invoice_count', data.get('invoice_count', 'n/a'))}."
        )
    elif isinstance(data, dict) and "net_profit" in data:
        parts.append(f"Net profit={data.get('net_profit')}.")
    elif isinstance(data, dict) and "count" in data:
        parts.append(f"Returned {data.get('count')} row(s).")
    else:
        # Compact JSON excerpt — still only tool data.
        excerpt = dumps_facts(data)
        if len(excerpt) > 1200:
            excerpt = excerpt[:1200] + "…"
        parts.append(f"Tool payload: {excerpt}")

    parts.append(
        "No numbers outside this tool result were used. "
        "If something is missing, ask a more specific question."
    )
    return " ".join(parts)


def _call_ollama(question: str, facts: dict) -> str:
    model = getattr(settings, "ANALYTICS_OLLAMA_MODEL", "llama3")
    system = (
        "You are Wethaq ERP conversational analytics. "
        "Explain results using ONLY the provided JSON tool facts. "
        "Do not invent metrics, dates, or totals. "
        "If the facts cannot answer the question, say so clearly. "
        "Keep the answer to 2–4 short sentences. "
        "Mention the tool name used."
    )
    prompt = (
        f"{system}\n\n"
        f"Question:\n{question}\n\n"
        f"Trusted tool facts (JSON):\n{json.dumps(facts, ensure_ascii=False, default=str)}\n\n"
        "Explanation:"
    )
    try:
        from langchain_ollama import OllamaLLM

        llm = OllamaLLM(model=model)
    except ImportError:
        from langchain_community.llms import Ollama

        llm = Ollama(model=model)

    return llm.invoke(prompt)
