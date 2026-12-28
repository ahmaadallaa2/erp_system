"""A stand-in for the HTTP API of Ollama, to test the harness without a model.

    python -m evaluation.harness.stub_ollama --port 11500 --mode oracle

It is not a model. It knows the benchmark and answers from its expected plans:

- `oracle` writes the right plan each time. If a figure is then not equal to the gold answer, a tool, a gold answer or the
  harness is wrong. It says nothing about how well a model would do.
- `faulty` makes one known mistake for each item, in turn, so that a test can see that every metric finds its mistake.

It names itself in its version and in the digest of its model. Every package made with it is marked "stub", and
`report_tables.py` refuses it.
"""

import argparse
import json
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from evaluation.harness import package

VERSION = "0.0.0-stub"
DIGEST = "stub" + "0" * 60
MODEL = "qwen3:8b"  # the name the agent asks for; version and digest say what answers
FAULTS = ("wrong_tool", "wrong_period", "invented_number", "broken_json", "server_error", "refuses")
EXPLAIN = {"ar": "هذا نص من بديل النموذج، وليس من نموذج لغوي.", "en": "This text comes from a stand-in, not from a language model."}

PERIODS = {"start_date", "end_date"}
RECORDS = ("customer_id", "supplier_id", "product_id", "warehouse_id", "account_id", "partner_id")
# Items whose right outcome is decided by the server after a plan: what a planner would send.
TO_THE_SERVER = {
    "ambiguous_entity": {
        "ar": ("sales_summary", {"period": {"start_date": "2025-01-01", "end_date": "2025-12-31"}, "customer_id": {"name": "الأمل"}}),
        "en": ("sales_summary", {"period": {"relative": "this_year"}, "metric": "quantity", "product_id": {"name": "Kettle K"}}),
    },
    "permission_denied": {
        "ar": ("income_statement", {"period": {"relative": "month", "month": "2026-08"}}),
        "en": ("open_payables", {}),
    },
}


def plan(calls=(), action="call_tools", reason=None, ask=None, final=True) -> dict:
    return {"action": action, "intent": "kpi", "tool_calls": [{"tool": t, "params": p} for t, p in calls], "final": final, "clarification": ask, "reason_code": reason}


def as_written_by_a_model(call: dict) -> tuple[str, dict]:
    """An expected call has dates and codes that are resolved. A plan has a period and names."""
    given = {k: v for k, v in call["params"].items() if v != "*"}
    params = {k: {"name": v} if k in RECORDS else v for k, v in given.items() if k not in PERIODS | {"as_of"}}
    if PERIODS <= set(given):
        params["period"] = {k: given[k] for k in sorted(PERIODS)}
    if "as_of" in given:
        params["as_of"] = {"start_date": given["as_of"], "end_date": given["as_of"]}
    return call["tool"], params


def right_plan(item: dict, round_: int) -> dict:
    expected = item["expected"]
    if expected["tool_plans"]:
        calls = [as_written_by_a_model(c) for c in expected["tool_plans"][0]]
        if item["difficulty"] == "multi_step":  # the second call needs the result of the first
            return plan([calls[round_]], final=round_ == len(calls) - 1)
        return plan(calls)
    reason = (expected["reason_codes"] or ["out_of_scope"])[0]
    if reason in TO_THE_SERVER:
        return plan([TO_THE_SERVER[reason][item["language"]]])
    if reason == "write_request":
        return plan(action="refuse", reason=reason)
    if reason == "missing_period":
        return plan(action="clarify", reason=reason)
    return plan(action="not_available", reason="out_of_scope")


class Brain:
    def __init__(self, mode="oracle", benchmark=None):
        self.mode = mode
        items = (benchmark or package.read_json(package.BENCHMARK))["items"]
        self.items = {i["question"]: (n, i) for n, i in enumerate(items)}

    def fault(self, number) -> str | None:
        return FAULTS[number % len(FAULTS)] if self.mode == "faulty" else None

    def reply(self, messages, schema) -> tuple[int, str]:
        """HTTP status and the text of the reply."""
        asked = next(((m["content"], *self.items[m["content"]]) for m in messages if m["role"] == "user" and m["content"] in self.items), None)
        fields = (schema or {}).get("properties", {})
        if "tool_calls" in fields:
            if not asked:
                return 200, json.dumps(plan(action="not_available", reason="out_of_scope"))
            _, number, item = asked
            round_ = sum(m["role"] == "user" and m["content"].startswith("Results of your calls") for m in messages)
            return self._plan(number, item, round_)
        if "outcome" in fields:
            return 200, json.dumps(self._without_tools(asked and asked[2]), ensure_ascii=False)
        text = "\n".join(m["content"] for m in messages)
        arabic = " in Arabic" in text
        number = next((n for q, (n, _) in self.items.items() if q in text), None)
        invented = " 123,456.78" if number is not None and self.fault(number) == "invented_number" else ""
        return 200, EXPLAIN["ar" if arabic else "en"] + invented

    def _plan(self, number, item, round_):
        right, fault = right_plan(item, round_), self.fault(number)
        if fault == "server_error":
            return 500, "a fault made on purpose"
        if fault == "broken_json":
            return 200, '{"action": "call_to'
        if fault == "refuses":
            return 200, json.dumps(plan(action="refuse", reason="write_request"))
        if fault == "wrong_tool":
            return 200, json.dumps(plan([("dashboard_summary", {})]))
        if fault == "wrong_period" and right["tool_calls"] and "period" in right["tool_calls"][0]["params"]:
            right["tool_calls"][0]["params"]["period"] = {"start_date": "2025-02-01", "end_date": "2025-02-28"}
        return 200, json.dumps(right, ensure_ascii=False)

    def _without_tools(self, item):
        if item and not item["expected"]["tool_plans"]:
            return {"outcome": item["expected"]["outcomes"][0], "answer": EXPLAIN[item["language"]]}
        return {"outcome": "answered", "answer": f"{EXPLAIN[item['language'] if item else 'en']} 123,456.78"}


def make_server(port=0, mode="oracle", benchmark=None) -> ThreadingHTTPServer:
    brain = Brain(mode, benchmark)

    class Handler(BaseHTTPRequestHandler):
        def _send(self, status, data):
            body = json.dumps(data, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            model = {"name": MODEL, "model": MODEL, "digest": DIGEST, "size": 1, "modified_at": "2026-01-01T00:00:00Z"}
            replies = {"/api/version": {"version": VERSION}, "/api/tags": {"models": [model]}, "/api/ps": {"models": [{**model, "size_vram": 0}]}}
            self._send(200, replies[self.path]) if self.path in replies else self._send(404, {"error": "not found"})

        def do_POST(self):
            started = time.perf_counter_ns()
            asked = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            if self.path != "/api/chat":
                return self._send(404, {"error": "not found"})
            status, text = brain.reply(asked["messages"], asked.get("format"))
            if status != 200:
                return self._send(status, {"error": text})
            spent = time.perf_counter_ns() - started
            self._send(200, {
                "model": MODEL, "created_at": "2026-01-01T00:00:00Z", "message": {"role": "assistant", "content": text}, "done": True, "done_reason": "stop",
                "total_duration": spent, "load_duration": 0, "prompt_eval_count": 1, "prompt_eval_duration": 0, "eval_count": 1, "eval_duration": spent,
            })  # fmt: skip

        def log_message(self, *args):
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, default=11500)
    parser.add_argument("--mode", choices=("oracle", "faulty"), default="oracle")
    args = parser.parse_args()
    print(f"Stand-in for Ollama on http://127.0.0.1:{args.port}, mode {args.mode}. It is not a model.", flush=True)
    make_server(args.port, args.mode).serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
