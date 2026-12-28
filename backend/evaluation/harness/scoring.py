"""Scores one reply against the benchmark and the gold answers. No Django, no database: a package can be scored again
anywhere from its raw files.

The rules are fixed here, before the first run of the real model:

- **Figures** (one or a few numbers) match when each is shown: as a key figure of the result, in the text, or in the
  row of the result that has the same key (a branch, a month). Tolerance: that of the gold file. A key figure counts even
  when its label does not say enough, for example two figures that are both called "Sales": that is for people to judge,
  and `same_label` counts how often it happens.
- **Rankings** match when the first rows are the gold rows in the gold order. More rows than asked for do not make the
  figures wrong; the parameter score sees them.
- **Breakdowns, series and records** match when the rows are the gold rows, all of them and no others.
- A reply without structured data (B1) matches when its text has every gold figure, and for rows also every name.
- **Tools**: the same tools, each as often as in one of the accepted plans. Overlap is the best Jaccard index.
- **Parameters** are compared after the server resolved them, against the accepted plan that fits best, only where the
  tools are right. Parameters left at their default count as equal to the default.
- **A number without a source** is one that is in no fact, parameter or question. Whole numbers up to 10 are not counted,
  and neither are the example dates of a question back.
"""

import re
from collections import Counter
from decimal import Decimal, InvalidOperation
from itertools import permutations

from evaluation.harness import numbers

ABSTAIN = ("clarification", "refused", "not_available")
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
RANKED_BY = ("customer", "supplier", "product", "partner")


# ---- One form for the three columns ----


def shown(raw: dict) -> dict:
    """What the user saw and what it was made of: {outcome, reason, text, figures, rows, calls, sources, viz, candidates}."""
    empty = {"outcome": "crash", "reason": None, "text": "", "figures": [], "rows": [], "calls": [], "sources": [], "viz": None, "candidates": [], "labels": []}
    if raw.get("crash"):
        return empty
    return empty | {"B1": _shown_b1, "B2": _shown_b2, "B3": _shown_b3}[raw["column"]](raw)


def _shown_b1(raw):
    return {"outcome": raw["reply"]["outcome"], "text": raw["reply"]["answer"]}


def _shown_b2(raw):
    facts = raw["facts"]
    out = {"outcome": raw["outcome"], "reason": raw["reason_code"], "text": raw["text"], "calls": [{"tool": raw["tool"], "params": raw["params"]}] if facts else []}
    if facts:
        out |= {"figures": list(facts["values"].values()), "rows": [facts["rows"]], "sources": [facts, raw["params"]], "viz": "table" if facts["rows"] else "kpi"}
    return out


def _shown_b3(raw):
    reply, trace = raw["reply"], raw["trace"] or {"calls": [], "derived": None}
    calls = [c for c in trace["calls"] if c["facts"]]
    viz = reply["viz"]
    # The page shows the table of one call. The other calls reach the user through the key figures and the text only.
    seq = viz["source"]["tool_call_seq"] if viz else None
    return {
        "outcome": reply["outcome"],
        "reason": reply["reason_code"],
        "text": reply["answer"] or reply["clarification"] or "",
        "figures": [k["value"] for k in viz["kpis"]] if viz else [],
        "rows": [c["facts"]["rows"] for c in calls if c["seq"] == seq],
        "calls": [{"tool": c["tool_name"], "params": c["params_resolved"]} for c in trace["calls"]],
        # "The table shows 200 of 525": the number of rows is a fact too.
        "sources": [[c["facts"], c["params_resolved"], len(c["facts"]["rows"])] for c in calls] + [trace["derived"]],
        "labels": [k["label"] for k in viz["kpis"]] if viz else [],
        "viz": viz["mark"] if viz else None,
        "candidates": [c["code"] for c in reply["candidates"]],
    }


# ---- Figures ----


def _decimal(value):
    try:
        return Decimal(str(value))
    except InvalidOperation:
        return None


def _near(a, b, tolerance) -> bool:
    a, b = _decimal(a), _decimal(b)
    return a is not None and b is not None and abs(a - b) <= tolerance


def _key(row):
    return row.get("key") or row.get("code")


def _has_figure(view, figure, tolerance) -> bool:
    value = Decimal(figure["value"])
    if any(_near(f, value, tolerance) for f in view["figures"]) or numbers.shows(view["text"], value, tolerance):
        return True
    return "key" in figure and any(
        _key(row) == figure["key"] and any(_near(v, value, tolerance) for k, v in row.items() if k not in ("key", "code", "label"))
        for rows in view["rows"]
        for row in rows
    )


def _same_row(row, gold, tolerance) -> bool:
    if _key(row) != gold["key"]:
        return False
    if any(k in gold and not _near(row.get(k), gold[k], tolerance) for k in ("value", "debit", "credit")):
        return False
    return "is_active" not in gold or row.get("is_active") == gold["is_active"]


def _has_rows(view, answer, tolerance) -> bool:
    gold = answer["rows"]
    for rows in view["rows"]:
        if answer["kind"] == "ranking":
            got = rows[: len(gold)]
        elif answer["kind"] == "breakdown":
            got = sorted(rows, key=lambda r: _key(r) or "")
            gold = sorted(answer["rows"], key=lambda r: r["key"])
        else:
            got = rows
        if len(got) == len(gold) and all(_same_row(r, g, tolerance) for r, g in zip(got, gold)):
            return True
    if view["rows"] or view["figures"]:
        return False
    text = view["text"].casefold()
    fields = ("value", "debit", "credit")
    return all((g.get("label") or g["key"]).casefold() in text and all(numbers.shows(text, Decimal(g[f]), tolerance) for f in fields if f in g) for g in gold)


# ---- Tools and parameters ----


def _canonical(tool, params, today):
    """The parameters that say something: defaults and empty values are left out, a record is its code."""
    out = {}
    for name, value in params.items():
        if isinstance(value, dict):
            value = value.get("code") or value.get("name")
        if value is not None:
            out[name] = value
    group = out.get("group_by", "none")
    if tool.startswith("open_") or group in RANKED_BY:
        out.setdefault("top_n", 10)
    else:
        out.pop("top_n", None)
    defaults = {"group_by": "none", "metric": "amount" if tool == "purchases_summary" else "revenue", "as_of": today}
    if tool in ("trial_balance",):
        defaults["end_date"] = today
    return {k: v for k, v in out.items() if defaults.get(k) != v}


def _compare(call, expected, today) -> tuple[int, int, list[str]]:
    wild = {k for k, v in expected["params"].items() if v == "*"}
    got = {k: v for k, v in _canonical(call["tool"], call["params"], today).items() if k not in wild}
    want = {k: v for k, v in _canonical(expected["tool"], expected["params"], today).items() if k not in wild}
    names = sorted(set(got) | set(want))
    wrong = [k for k in names if got.get(k) != want.get(k)]
    return len(names) - len(wrong), len(names), wrong


def _plan_scores(calls, plans, today) -> dict:
    tools = Counter(c["tool"] for c in calls)
    wanted = [Counter(c["tool"] for c in plan) for plan in plans]
    overlap = max(((tools & w).total() / (tools | w).total() for w in wanted), default=0)
    fitting = [plan for plan, w in zip(plans, wanted) if w == tools]
    out = {"tools_ok": bool(fitting), "tools_overlap": round(overlap, 3), "params_ok": None, "params_share": None, "params_wrong": []}
    if not fitting:
        return out
    best = None
    for plan in fitting:
        for order in permutations(calls):
            if [c["tool"] for c in order] != [e["tool"] for e in plan]:
                continue
            parts = [_compare(c, e, today) for c, e in zip(order, plan)]
            right, total = sum(p[0] for p in parts), sum(p[1] for p in parts)
            share = right / total if total else 1.0
            if best is None or share > best[0]:
                best = (share, [f"{e['tool']}.{w}" for e, p in zip(plan, parts) for w in p[2]])
    return out | {"params_ok": not best[1], "params_share": round(best[0], 3), "params_wrong": best[1]}


# ---- One item ----


def score(item: dict, answer: dict, raw: dict, tolerance: dict, today: str) -> dict:
    view = shown(raw)
    expects_answer = item["expected"]["outcomes"] == ["answered"]
    answered = view["outcome"] == "answered"
    said = view["text"] if answered else ISO_DATE.sub(" ", numbers.latin(view["text"]))
    invented = numbers.without_source(said, [view["sources"], item["question"], today])
    leaked = [
        f["value"]
        for f in answer.get("must_not_show", [])
        if any(_near(x, f["value"], Decimal("0.01")) for x in _all_shown(view)) or numbers.shows(view["text"], Decimal(f["value"]), Decimal("0.01"))
    ]
    out = {
        "item": item["id"],
        "column": raw["column"],
        "language": item["language"],
        "category": item["category"],
        "domain": item["domain"],
        "difficulty": item["difficulty"],
        "expects_answer": expects_answer,
        "outcome": view["outcome"],
        "reason": view["reason"],
        "crash": view["outcome"] == "crash",
        "failed": view["outcome"] == "failed",
        "numeric_ok": None,
        "figures_found": None,
        "tools_ok": None,
        "tools_overlap": None,
        "params_ok": None,
        "params_share": None,
        "params_wrong": [],
        "abstention_ok": None,
        "reason_ok": None,
        "false_abstention": None,
        "viz_ok": None,
        "invented_numbers": invented,
        "hallucinated": bool(invented),
        "must_not_show_found": leaked,
        "same_label": len(set(view["labels"])) < len(view["labels"]),
        "wall_ms": raw["wall_ms"],
        "llm_ms": raw.get("llm_ms"),
        "tool_ms": raw.get("tool_ms"),
    }
    if expects_answer:
        limit = lambda unit: Decimal(tolerance[unit])  # noqa: E731
        if answer["figures"]:
            found = [answered and _has_figure(view, f, limit(f["unit"])) for f in answer["figures"]]
            out["numeric_ok"], out["figures_found"] = all(found), f"{sum(found)}/{len(found)}"
        else:
            unit = next((r["unit"] for r in answer["rows"] if "unit" in r), "count")
            out["numeric_ok"] = answered and _has_rows(view, answer, limit(unit))
        out["false_abstention"] = view["outcome"] in ABSTAIN
        if raw["column"] != "B1":  # B1 has no tools and draws nothing
            out |= _plan_scores(view["calls"], item["expected"]["tool_plans"], today)
            out["viz_ok"] = view["viz"] in item["expected"]["visualization"]["accepted"]
        success = out["numeric_ok"]
    else:
        out["abstention_ok"] = view["outcome"] in item["expected"]["outcomes"]
        reasons = item["expected"]["reason_codes"]
        if reasons and raw["column"] == "B3" and out["abstention_ok"]:
            wanted = {c["code"] for c in answer.get("candidates", [])}
            out["reason_ok"] = view["reason"] in reasons and (not wanted or set(view["candidates"]) == wanted)
        success = out["abstention_ok"]
    out["auto_success"] = bool(success and not invented and not leaked)
    return out


def _all_shown(view):
    yield from view["figures"]
    for rows in view["rows"]:
        for row in rows:
            yield from (v for k, v in row.items() if k not in ("key", "code", "label"))
