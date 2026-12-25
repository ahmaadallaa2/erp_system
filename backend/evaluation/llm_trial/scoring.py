"""Strict validation of one reply and comparison with the expected plan.

Comparison rules, fixed before the first run:
- An invalid plan counts as wrong in every later measure: the server would reject it.
- Periods are equal when they resolve to the same dates on "today" (foundation 5.1).
- Entity names and lookup queries are equal after the catalog's normalization.
- ``top_n``: null means the catalog default of 10, and it is ignored when the
  grouping is not customer or product, because the tool ignores it there.
- ``low_stock``: null and false are different. False hides low-stock products
  (inventory/services/reports.py), so it answers another question.
- ``intent`` and the clarification wording are not compared.
"""
import json
import re
import unicodedata
from calendar import monthrange
from datetime import date, timedelta

import jsonschema
from pydantic import ValidationError

from plan_schema import Plan, rule_errors


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).casefold()
    text = re.sub("[\u064b-\u065f\u0670\u0640]", "", text)
    text = re.sub("[أإآ]", "ا", text).replace("ة", "ه").replace("ى", "ي")
    text = "".join(str(unicodedata.digit(c)) if c.isdigit() else c for c in text)
    return " ".join(text.split())


def resolve_period(period: dict | None, today: date) -> tuple[date, date] | None:
    if period is None:
        return None
    if "start_date" in period:
        return date.fromisoformat(period["start_date"]), date.fromisoformat(period["end_date"])
    token = period["relative"]
    quarter = date(today.year, 3 * ((today.month - 1) // 3) + 1, 1)
    month = today.replace(day=1)
    day = timedelta(days=1)
    if token == "today":
        return today, today
    if token == "yesterday":
        return today - day, today - day
    if token == "this_month":
        return month, today
    if token == "this_quarter":
        return quarter, today
    if token == "this_year":
        return date(today.year, 1, 1), today
    if token == "last_month":
        end = month - day
        return end.replace(day=1), end
    if token == "last_quarter":
        end = quarter - day
        return date(end.year, end.month - 2, 1), end
    if token == "last_year":
        return date(today.year - 1, 1, 1), date(today.year - 1, 12, 31)
    if token == "last_n_days":
        return today - timedelta(days=period["n"] - 1), today
    if token == "month":
        y, m = map(int, period["month"].split("-"))
        return date(y, m, 1), date(y, m, monthrange(y, m)[1])
    raise ValueError(token)


def canonical(params: dict, today: date) -> dict:
    out = dict(params)
    if "period" in out:
        out["period"] = resolve_period(out["period"], today)
    for key in ("customer_id", "product_id", "warehouse_id"):
        if out.get(key) and "name" in out[key]:
            out[key] = {"name": normalize(out[key]["name"])}
    if "query" in out:
        out["query"] = normalize(out["query"])
    if "group_by" in out:
        ranked = out["group_by"] in ("customer", "product")
        out["top_n"] = (out.get("top_n") or 10) if ranked else None
    return out


def _periods(data) -> list:
    """Every non-null period in the raw JSON, also when the plan is invalid."""
    calls = data.get("tool_calls") if isinstance(data, dict) else None
    found = []
    for call in calls if isinstance(calls, list) else []:
        params = call.get("params") if isinstance(call, dict) else None
        if isinstance(params, dict) and params.get("period") is not None:
            found.append(params["period"])
    return found


def score(raw: str, done_reason: str, item: dict, today: date, schema: dict) -> dict:
    expected = item["expected"]
    wants_tool = expected["action"] == "call_tools"
    result = {
        "schema_valid": False, "strict_valid": False, "action_ok": False,
        "tool_ok": False if wants_tool else None,
        "params_ok": False if wants_tool else None,
        "reason_ok": None if wants_tool else False,
        "invented_period": None if item["states_period"] else False,
        "server_clarifies": False, "plan_ok": False, "errors": [],
    }
    errors = result["errors"]
    try:
        data = json.loads(raw)
    except ValueError as exc:
        errors.append(f"invalid_json: {exc}")
        return result
    if done_reason != "stop":
        errors.append(f"done_reason = {done_reason}")
        return result
    schema_error = next(jsonschema.Draft202012Validator(schema).iter_errors(data), None)
    result["schema_valid"] = schema_error is None
    if not item["states_period"]:
        result["invented_period"] = bool(_periods(data))
    try:
        plan = Plan.model_validate_json(raw, strict=True)
    except ValidationError as exc:
        errors += [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()]
        return result
    errors += rule_errors(plan)
    result["strict_valid"] = not errors
    if errors:
        return result

    result["action_ok"] = plan.action == expected["action"]
    if not result["action_ok"]:
        errors.append(f"action: expected {expected['action']}, got {plan.action}")
    calls = data["tool_calls"]
    # The server turns a missing required period into a clarification (5.1).
    result["server_clarifies"] = any(
        c["tool"] in ("sales_summary", "income_statement") and c["params"].get("period") is None
        for c in calls
    )
    if not wants_tool:
        result["reason_ok"] = result["action_ok"] and plan.reason_code == expected["reason_code"]
        if result["action_ok"] and not result["reason_ok"]:
            errors.append(f"reason_code: expected {expected['reason_code']}, got {plan.reason_code}")
        result["plan_ok"] = result["reason_ok"]
        return result
    want = expected["tool_calls"][0]
    result["tool_ok"] = [c["tool"] for c in calls] == [want["tool"]]
    if not result["tool_ok"]:
        if result["action_ok"]:
            errors.append(f"tools: expected {[want['tool']]}, got {[c['tool'] for c in calls]}")
        return result
    good, got = canonical(want["params"], today), canonical(calls[0]["params"], today)
    wrong = [k for k in good if good[k] != got.get(k)]
    errors += [
        f"{k}: expected {json.dumps(want['params'][k], ensure_ascii=False)}, "
        f"got {json.dumps(calls[0]['params'].get(k), ensure_ascii=False)}" for k in wrong
    ]
    result["params_ok"] = result["plan_ok"] = not wrong
    return result
