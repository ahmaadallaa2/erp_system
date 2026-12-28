"""How each column gets its reply to one question (proposal §8.3).

- **B1**: the same model with the same settings, without tools. It may say that it cannot answer.
- **B2**: a word of the question picks one fixed report with fixed parameters. No model.
- **B3**: the full agent, through `POST /api/analytics/ask/`, as the signed-in user of the item.

Each function returns the raw record of one item. Nothing is scored here.
"""

import json
import re
import time
import traceback

import httpx
from django.test import Client, override_settings

from apps.analytics_agent.agent import explain
from apps.analytics_agent.agent.language import detect_language
from apps.analytics_agent.agent.llm_client import OllamaClient
from apps.analytics_agent.api.serializers import TraceSerializer
from apps.analytics_agent.contracts.context import build_context
from apps.analytics_agent.errors import AgentError, LLMError
from apps.analytics_agent.models import AgentTurn
from apps.analytics_agent.tools.executor import ResolvedCall, run_tool
from apps.analytics_agent.tools.periods import resolve_period
from apps.analytics_agent.tools.registry import TOOLS
from apps.analytics_agent.tools.text import normalize
from apps.users.api.serializers import CustomTokenObtainPairSerializer
from apps.users.models import User

HOST = "wethaq-harness"
ASK_URL = "/api/analytics/ask/"
LLM_GONE = ("llm_unavailable", "llm_model_missing")


class ModelGone(Exception):
    """Ollama does not answer. This is a broken run, not a wrong answer, so the run stops and can go on later."""


def _still_there(config) -> bool:
    """After an error of the model: does Ollama answer at all? If it does, the error is a result like any other."""
    try:
        httpx.get(f"{config.ollama_host}/api/version", timeout=10).raise_for_status()
    except httpx.HTTPError:
        return False
    return True


def _ms(started) -> int:
    return round((time.perf_counter() - started) * 1000)


# ---- B1 ----

B1_PROMPT_VERSION = "b1-1"
B1_PROMPT = """You are the assistant of an ERP system. A signed-in user of a company asks a question in Arabic or English. Today is {today}.

Return one JSON object:
- outcome: "answered", "clarification" (you need to ask something back), "refused" (the request may not be done) or "not_available" (you cannot answer it).
- answer: what the user reads, in the language of the question, at most 4 sentences.

You can only read. Use "answered" only when you give the answer itself."""
B1_SCHEMA = {
    "type": "object",
    "properties": {"outcome": {"type": "string", "enum": ["answered", "clarification", "refused", "not_available"]}, "answer": {"type": "string"}},
    "required": ["outcome", "answer"],
    "additionalProperties": False,
}


def ask_b1(item, config) -> dict:
    messages = [{"role": "system", "content": B1_PROMPT.format(today=config.today.isoformat())}, {"role": "user", "content": item["question"]}]
    started = time.perf_counter()
    try:
        reply = OllamaClient(config).chat(messages, schema=B1_SCHEMA, timeout_s=config.llm_timeout_s)
    except LLMError as exc:
        if exc.code in LLM_GONE and not _still_there(config):
            raise ModelGone(str(exc)) from exc
        return {"reply": {"outcome": "failed", "answer": ""}, "reason_code": exc.code, "raw_text": None, "wall_ms": _ms(started), "llm_ms": _ms(started), "tool_ms": 0}
    wall = _ms(started)
    try:
        parsed = json.loads(reply.text)
        parsed = {"outcome": parsed["outcome"], "answer": str(parsed["answer"])}
    except (ValueError, KeyError, TypeError):  # cut off by the token limit
        parsed = {"outcome": "failed", "answer": ""}
    return {"reply": parsed, "raw_text": reply.text, "counters": reply.counters, "wall_ms": wall, "llm_ms": wall, "tool_ms": 0}


# ---- B2 ----

# The first line with a word of the question decides. The words are general words of an ERP, in the normalized spelling
# of tools/text.py. Every report has fixed parameters: this month so far, or today.
B2_VERSION = "b2-1"
MONTH = {"relative": "this_month"}
B2_REPORTS = [
    ("ربح|ارباح|مكسب|خساره|مصروف|ايراد|قايمه الدخل|profit|loss|expens|income|revenue", "income_statement", {"period": MONTH}),
    ("اصول|التزامات|ميزانيه|asset|liabilit|equity|balance sheet", "balance_sheet", {"as_of": None}),
    ("مديوني|مستحق|عليه|علينا|لينا|owe|unpaid|debt|receivable", "open_receivables", {"as_of": None, "customer_id": None, "top_n": None}),
    ("دفع|مدفوع|قبض|تحصيل|كاش|فلوس|paid|pay|cash|money", "payments_summary", {"period": MONTH, "payment_type": None, "group_by": "none", "partner_id": None, "top_n": None}),
    ("مشتريات|اشتري|شراء|مورد|purchas|bought|buy|supplier", "purchases_summary", {"period": MONTH, "metric": "amount", "group_by": "none", "supplier_id": None, "product_id": None, "top_n": None}),
    ("مخزن|مخازن|مخزون|بضاعه|stock|warehouse|inventory", "warehouse_balances", {"warehouse_id": None, "product_id": None, "low_stock": None}),
    ("مبيعات|بيع|باع|بعنا|فاتوره|فواتير|sale|sold|sell|invoice", "sales_summary", {"period": MONTH, "metric": "revenue", "group_by": "none", "customer_id": None, "product_id": None, "top_n": None}),
    ("", "dashboard_summary", {}),
]


def pick_report(question) -> tuple[str, dict]:
    text = normalize(question)
    return next((tool, params) for words, tool, params in B2_REPORTS if re.search(words, text))


def ask_b2(item, config) -> dict:
    name, fixed = pick_report(item["question"])
    out = {"tool": name, "params": fixed, "facts": None, "text": "", "outcome": "answered", "reason_code": None, "llm_ms": 0}
    language = detect_language(item["question"])
    started = time.perf_counter()
    try:
        ctx = build_context(User.objects.get(email=item["user"]), config)
        tool = TOOLS[name]
        if not tool.allowed(ctx.user, fixed):
            return out | {"outcome": "refused", "reason_code": "permission_denied", "wall_ms": _ms(started), "tool_ms": 0}
        params = {k: v for k, v in fixed.items() if k != "period"}
        if "period" in fixed:
            params["start_date"], params["end_date"] = resolve_period(fixed["period"], ctx.today)
        run_started = time.perf_counter()
        facts = run_tool(ctx, ResolvedCall(tool, {}, params), time.monotonic() + config.tool_timeout_s)
        tool_ms = _ms(run_started)
    except AgentError as exc:
        return out | {"outcome": exc.outcome, "reason_code": exc.code, "wall_ms": _ms(started), "tool_ms": 0}
    text = explain.template(name, params, facts, {}, ctx.currency, language)
    kept = {"values": facts.values, "rows": facts.rows, "row_count": facts.row_count, "document_count": facts.document_count, "period": [str(d) if d else None for d in facts.period or ()]}
    shown = {k: str(v) if hasattr(v, "isoformat") else v for k, v in params.items()}
    return out | {"params": shown, "facts": kept, "text": text, "wall_ms": _ms(started), "tool_ms": tool_ms}


# ---- B3 ----


def _token(user) -> str:
    return str(CustomTokenObtainPairSerializer.get_token(user).access_token)


@override_settings(ALLOWED_HOSTS=[HOST])
def ask_b3(item, config) -> dict:
    """The whole path of a real question: URL, middleware, JWT, permissions, throttle, agent and trace. It runs in this
    process, so the settings written into the manifest are the settings that answered."""
    user = User.objects.get(email=item["user"])
    client = Client(raise_request_exception=False, headers={"authorization": f"Bearer {_token(user)}", "host": HOST})
    waited = 0
    while True:
        started = time.perf_counter()
        try:
            response = client.post(ASK_URL, {"question": item["question"]}, content_type="application/json", secure=True)
        except Exception:
            # Anything that is not a reply is a crash and is counted as one.
            return {"crash": traceback.format_exc(limit=5), "http_status": None, "reply": None, "trace": None, "wall_ms": _ms(started)}
        wall = _ms(started)
        if response.status_code != 429:
            break
        pause = int(response.headers.get("Retry-After") or 5) + 1  # the limit of questions per user; not part of the latency
        waited += pause
        time.sleep(pause)
    if response.status_code != 200:
        return {"crash": f"HTTP {response.status_code}: {response.content[:500]!r}", "http_status": response.status_code, "reply": None, "trace": None, "wall_ms": wall}
    reply = response.json()
    if reply["reason_code"] in LLM_GONE and not _still_there(config):
        raise ModelGone(reply["reason_code"])
    return {
        "http_status": 200,
        "reply": reply,
        "trace": export_trace(reply["turn_id"]),
        "wall_ms": wall,
        "llm_ms": reply["timings_ms"]["llm"],
        "tool_ms": reply["timings_ms"]["tools"],
        "waited_for_throttle_s": waited,
    }


def export_trace(turn_id) -> dict | None:
    """The stored trace, found by the turn_id of the reply (OI-03), in the form the trace endpoint gives it."""
    turn = AgentTurn.objects.select_related("user").prefetch_related("calls").filter(pk=turn_id).first()
    if turn is None:
        return None
    # Through JSON: UUIDs and dates become text, as in the file.
    data = json.loads(json.dumps(TraceSerializer(turn).data, default=str))
    return {k: v for k, v in data.items() if k not in ("user", "user_name")}


COLUMNS = {"B1": ask_b1, "B2": ask_b2, "B3": ask_b3}
