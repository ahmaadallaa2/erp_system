"""
NL → intent/slots proposal.

Primary path is a deterministic keyword/slot router (testable, no LLM required).
Optional Ollama refinement is best-effort and never trusted without server-side
validation of the resulting tool name and parameters.
"""

from __future__ import annotations

import json
import re
from datetime import date

from django.conf import settings

from apps.analytics_agent.tools.catalog import TOOL_CATALOG


REFUSAL_PATTERNS = [
    r"\b(post|cancel|delete|create|update|allocate|mutate|write)\b.+\b(invoice|payment|journal|stock)\b",
    r"\b(ترحيل|إلغاء|حذف|إنشاء|تعديل)\b.+\b(فاتورة|دفعة|قيد|مخزون)\b",
    r"\bdrop\s+table\b",
    r"\bdelete\s+from\b",
    r"\bupdate\s+\w+\s+set\b",
]


INTENT_RULES = [
    {
        "tool": "sales_forecast",
        "keywords": [
            "forecast",
            "predict",
            "projection",
            "تنبؤ",
            "توقع المبيعات",
            "توقعات",
        ],
        "params": {"horizon_months": 3},
    },
    {
        "tool": "financial_income_statement",
        "keywords": [
            "income statement",
            "profit and loss",
            "p&l",
            "net income",
            "net profit",
            "قائمة الدخل",
            "صافي الربح",
            "الأرباح",
        ],
        "params": {},
    },
    {
        "tool": "financial_trial_balance",
        "keywords": ["trial balance", "ميزان المراجعة"],
        "params": {},
    },
    {
        "tool": "financial_balance_sheet",
        "keywords": ["balance sheet", "الميزانية", "ميزانية عمومية"],
        "params": {},
    },
    {
        "tool": "general_ledger",
        "keywords": ["general ledger", "دفتر الأستاذ", "ledger"],
        "params": {},
    },
    {
        "tool": "inventory_warehouse_balances",
        "keywords": [
            "warehouse balance",
            "stock level",
            "low stock",
            "inventory balance",
            "أرصدة المخازن",
            "رصيد المخزون",
            "مخزون منخفض",
            "نقص مخزون",
        ],
        "params": {},
        "param_hooks": ["low_stock"],
    },
    {
        "tool": "inventory_product_movements",
        "keywords": [
            "product movement",
            "stock movement",
            "حركة منتج",
            "حركات المخزون",
            "تاريخ حركة",
        ],
        "params": {},
    },
    {
        "tool": "sales_invoices_summary",
        "keywords": [
            "top customer",
            "sales by customer",
            "sales by month",
            "monthly sales",
            "posted sales",
            "revenue by",
            "إجمالي المبيعات",
            "مبيعات حسب",
            "أفضل العملاء",
            "عملاء",
        ],
        "params": {"group_by": "none"},
        "param_hooks": ["sales_group"],
    },
    {
        "tool": "dashboard_summary",
        "keywords": [
            "dashboard",
            "overview",
            "summary",
            "kpi",
            "how are sales",
            "لوحة التحكم",
            "ملخص",
            "مؤشرات",
            "نظرة عامة",
        ],
        "params": {},
    },
]


DATE_RANGE_RE = re.compile(
    r"(?P<start>\d{4}-\d{2}-\d{2})\s*(?:to|until|-|إلى|حتى)\s*(?P<end>\d{4}-\d{2}-\d{2})",
    re.IGNORECASE,
)
SINGLE_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")
YEAR_RE = re.compile(r"\b(20\d{2})\b")
QUARTER_RE = re.compile(r"\bQ([1-4])\b", re.IGNORECASE)


def _extract_dates(question: str) -> dict:
    params = {}
    match = DATE_RANGE_RE.search(question)
    if match:
        params["start_date"] = match.group("start")
        params["end_date"] = match.group("end")
        return params

    quarter = QUARTER_RE.search(question)
    year_match = YEAR_RE.search(question)
    if quarter and year_match:
        year = int(year_match.group(1))
        q = int(quarter.group(1))
        start_month = (q - 1) * 3 + 1
        end_month = start_month + 2
        # last day approx via calendar months
        if end_month in (1, 3, 5, 7, 8, 10, 12):
            end_day = 31
        elif end_month == 2:
            end_day = 29 if year % 4 == 0 else 28
        else:
            end_day = 30
        params["start_date"] = date(year, start_month, 1).isoformat()
        params["end_date"] = date(year, end_month, end_day).isoformat()
        return params

    dates = SINGLE_DATE_RE.findall(question)
    if len(dates) == 1:
        params["end_date"] = dates[0]
    elif len(dates) >= 2:
        params["start_date"] = dates[0]
        params["end_date"] = dates[1]
    return params


def _apply_param_hooks(hooks, question_lower: str, params: dict) -> dict:
    for hook in hooks or []:
        if hook == "low_stock" and (
            "low stock" in question_lower
            or "مخزون منخفض" in question_lower
            or "نقص" in question_lower
        ):
            params["low_stock"] = True
        if hook == "sales_group":
            if (
                "customer" in question_lower
                or "عملاء" in question_lower
                or "عميل" in question_lower
            ):
                params["group_by"] = "customer"
                params["top_n"] = 10
            elif (
                "month" in question_lower
                or "monthly" in question_lower
                or "شهر" in question_lower
                or "اتجاه" in question_lower
            ):
                params["group_by"] = "month"
    return params


def _looks_like_write_request(question: str) -> bool:
    lowered = question.lower()
    return any(re.search(pattern, lowered) for pattern in REFUSAL_PATTERNS)


def route_with_rules(question: str) -> dict:
    text = (question or "").strip()
    if not text:
        return {
            "status": "clarify",
            "reason": "Empty question.",
            "tool": None,
            "params": {},
        }

    if _looks_like_write_request(text):
        return {
            "status": "refuse",
            "reason": (
                "Write/mutation requests are out of scope for conversational "
                "analytics. This agent is read-only."
            ),
            "tool": None,
            "params": {},
        }

    lowered = text.lower()
    date_params = _extract_dates(text)

    for rule in INTENT_RULES:
        if any(keyword.lower() in lowered for keyword in rule["keywords"]):
            params = dict(rule.get("params") or {})
            params.update(date_params)
            params = _apply_param_hooks(rule.get("param_hooks"), lowered, params)
            # Only keep params declared by the tool schema.
            allowed = set(
                TOOL_CATALOG[rule["tool"]]["parameters"].get("properties", {}).keys()
            )
            params = {k: v for k, v in params.items() if k in allowed}
            return {
                "status": "ok",
                "reason": f"Matched rule for {rule['tool']}.",
                "tool": rule["tool"],
                "params": params,
                "router": "rules",
            }

    # Soft default: dashboard overview for vague business questions.
    overview_hints = [
        "sales",
        "stock",
        "inventory",
        "receivable",
        "payable",
        "مبيعات",
        "مخزون",
        "ذمم",
    ]
    if any(hint in lowered for hint in overview_hints):
        return {
            "status": "ok",
            "reason": "Fallback to dashboard_summary for vague operational question.",
            "tool": "dashboard_summary",
            "params": {},
            "router": "rules_fallback",
        }

    return {
        "status": "clarify",
        "reason": (
            "Could not map the question to an allowlisted analytics tool. "
            "Try asking about dashboard KPIs, sales totals, warehouse balances, "
            "product movements, income statement, trial balance, balance sheet, "
            "or general ledger."
        ),
        "tool": None,
        "params": {},
        "router": "rules",
    }


def _try_ollama_intent(question: str) -> dict | None:
    if not getattr(settings, "ANALYTICS_USE_OLLAMA_INTENT", False):
        return None

    tool_names = ", ".join(sorted(TOOL_CATALOG))
    prompt = (
        "You are an ERP analytics intent router. "
        "Map the user question to ONE allowlisted tool and JSON params. "
        f"Allowed tools: {tool_names}. "
        "Respond with ONLY JSON: "
        '{"tool":"<name>|null","params":{},"status":"ok|clarify|refuse","reason":"..."}. '
        "Never invent tools. Never include company_id or branch_id.\n\n"
        f"Question: {question}"
    )
    try:
        try:
            from langchain_ollama import OllamaLLM

            llm = OllamaLLM(
                model=getattr(settings, "ANALYTICS_OLLAMA_MODEL", "llama3")
            )
        except ImportError:
            from langchain_community.llms import Ollama

            llm = Ollama(model=getattr(settings, "ANALYTICS_OLLAMA_MODEL", "llama3"))

        raw = llm.invoke(prompt)
        match = re.search(r"\{.*\}", raw, re.DOTALL)
        if not match:
            return None
        parsed = json.loads(match.group(0))
        tool = parsed.get("tool")
        if tool and tool not in TOOL_CATALOG:
            return None
        return {
            "status": parsed.get("status") or ("ok" if tool else "clarify"),
            "reason": parsed.get("reason") or "Ollama intent proposal",
            "tool": tool,
            "params": parsed.get("params") or {},
            "router": "ollama",
        }
    except Exception:
        return None


def propose_intent(question: str) -> dict:
    """
    Return an untrusted intent proposal. Callers MUST validate via ToolRegistry.
    """
    ollama = _try_ollama_intent(question)
    if ollama and ollama.get("status") == "ok" and ollama.get("tool"):
        return ollama
    return route_with_rules(question)
