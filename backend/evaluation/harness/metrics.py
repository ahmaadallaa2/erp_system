"""The metric tables of a package (proposal §8.3 to §8.5). Every figure comes from the raw files and the rating sheets."""

import math
import random
from collections import defaultdict
from fractions import Fraction
from pathlib import Path

from evaluation.harness import package, scoring

COLUMN_NAMES = {"B1": "B1 model without tools", "B2": "B2 keyword to fixed report", "B3": "B3 full agent"}
PENDING = "PENDING"
SOFT = ("correct", "partial", "incorrect", "abstained_correctly")
SOFT_SHEET, CHART_SHEET, KEY_FILE = "soft_correctness.csv", "chart_rubric.csv", "do_not_open_before_rating.json"


# ---- Small statistics ----


def percentile(values, p):
    """Nearest rank: always a value that was measured."""
    ordered = sorted(values)
    return ordered[max(math.ceil(p / 100 * len(ordered)), 1) - 1] if ordered else None


def wilson(hits, n) -> tuple[float, float] | None:
    """95 % interval of a share. With 56 items it is wide, and the tables show it."""
    if not n:
        return None
    z, p = 1.959964, hits / n
    middle, spread = p + z * z / (2 * n), z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return tuple(abs(round(100 * x / (1 + z * z / n), 1)) for x in (middle - spread, middle + spread))  # abs: no "-0.0"


def share(values) -> dict:
    """How many are true, among those the metric applies to (None means it does not apply)."""
    known = [v for v in values if v is not None]
    hits = sum(bool(v) for v in known)
    return {"hits": hits, "n": len(known), "pct": round(100 * hits / len(known), 1) if known else None, "ci95": wilson(hits, len(known))}


def kappa(pairs) -> float | None:
    """Cohen's kappa of two raters."""
    if not pairs:
        return None
    n = len(pairs)
    seen = Fraction(sum(a == b for a, b in pairs), n)
    values = {v for pair in pairs for v in pair}
    chance = sum(Fraction(sum(a == v for a, _ in pairs), n) * Fraction(sum(b == v for _, b in pairs), n) for v in values)
    return round(float((seen - chance) / (1 - chance)), 3) if chance != 1 else None


# ---- Scores to metrics ----


def _latency(rows, field) -> dict:
    values = [r[field] for r in rows if r[field] is not None and not r["crash"]]
    return {"n": len(values), "p50_ms": percentile(values, 50), "p95_ms": percentile(values, 95), "max_ms": max(values, default=None)}


def summarize(rows) -> dict:
    """The automatic metrics of one group of scores of one column."""
    one = lambda field: share(r[field] for r in rows)  # noqa: E731
    answered = [r for r in rows if r["outcome"] == "answered"]
    in_params = [r["params_share"] for r in rows if r["params_share"] is not None]
    return {
        "items": len(rows),
        "numeric_match": one("numeric_ok"),
        "tool_selection": one("tools_ok"),
        "tool_overlap_mean": _mean(r["tools_overlap"] for r in rows),
        "parameters_exact": one("params_ok"),
        "parameters_share_mean": _mean(in_params),
        "abstention": one("abstention_ok"),
        "reason_code": one("reason_ok"),
        "false_abstention": one("false_abstention"),
        "hallucination": share(r["hallucinated"] for r in answered),
        "hallucination_all_replies": one("hallucinated"),
        "chart_class": one("viz_ok"),
        "auto_success": one("auto_success"),
        "structured_failure": one("failed"),
        "crash": one("crash"),
        "latency_total": _latency(rows, "wall_ms"),
        "latency_llm": _latency(rows, "llm_ms"),
        "latency_tools": _latency(rows, "tool_ms"),
    }


def _mean(values):
    values = [v for v in values if v is not None]
    return round(sum(values) / len(values), 3) if values else None


def _failure_modes(scores, items) -> dict:
    """RQ3: which failure dominates. One item can have several."""
    out = {}
    for column in sorted({s["column"] for s in scores}):
        rows = [s for s in scores if s["column"] == column]
        out[column] = {
            "wrong tool": sum(s["tools_ok"] is False and s["outcome"] == "answered" for s in rows),
            "right tool, wrong parameters": sum(s["params_ok"] is False for s in rows),
            "right tool and parameters, figure not shown": sum(bool(s["params_ok"]) and s["numeric_ok"] is False for s in rows),
            "did not answer an answerable question": sum(bool(s["false_abstention"]) for s in rows),
            "answered where it should not": sum(s["abstention_ok"] is False and s["outcome"] == "answered" for s in rows),
            "number without a source": sum(s["hallucinated"] for s in rows),
            "two key figures with the same label": sum(s["same_label"] for s in rows),
            "figure of another company or without permission": sum(bool(s["must_not_show_found"]) and bool({"second_company", "role_limit"} & set(items[s["item"]]["tags"])) for s in rows),
            "structured failure": sum(s["failed"] for s in rows),
            "crash": sum(s["crash"] for s in rows),
        }
    return out


def _agent_only(raws) -> dict:
    """What the traces say about the agent itself, beside the reply of the user."""
    traces = [r["trace"] for r in raws if r["column"] == "B3" and r.get("trace")]
    asked = [r for r in raws if r["column"] == "B3" and not r.get("crash")]
    texts = [t for t in traces if t["grounding_passed"] is not None]
    return {
        "traces_stored": share(r.get("trace") is not None for r in asked),
        "model_text_blocked_by_the_agent": share(not t["grounding_passed"] for t in texts),
        "plans_repaired_once": share(any(o["kind"] == "repair" for o in t["llm_outputs"]) for t in traces),
        "answers_with_the_server_text": share(t["explanation_source"] == "template" for t in traces if t["outcome"] == "answered"),
    }


def compute(folder: Path, benchmark: dict, gold: dict) -> tuple[list[dict], dict]:
    items = {i["id"]: i for i in benchmark["items"]}
    answers = {a["id"]: a for a in gold["answers"]}
    raws = package.raw_records(folder)
    scores = [scoring.score(items[r["item"]], answers[items[r["item"]]["gold_ref"]], r, gold["tolerance"], benchmark["today"]) for r in raws]
    out = {"overall": {}, "by_category": {}, "by_language": {}, "by_domain": {}}
    for column in sorted({s["column"] for s in scores}):
        rows = [s for s in scores if s["column"] == column]
        out["overall"][column] = summarize(rows)
        for name, field in (("by_category", "category"), ("by_language", "language"), ("by_domain", "domain")):
            groups = defaultdict(list)
            for s in rows:
                groups[s[field]].append(s)
            out[name][column] = {k: summarize(v) for k, v in sorted(groups.items())}
    out["failure_modes"] = _failure_modes(scores, items)
    out["agent"] = _agent_only(raws)
    out["human"] = human(folder, scores)
    out["gold_checked_by_a_second_person"] = share(a["second_person_check"] != "pending" for a in gold["answers"])
    return scores, out


# ---- What only people can say ----


def write_sheets(folder: Path, benchmark: dict, gold: dict, scores: list[dict]) -> None:
    """Empty sheets. Soft correctness is rated without knowing the column; the key is in a file of its own. A sheet that
    exists is never written again, so no rating can be lost."""
    sheets = folder / "ratings"
    items = {i["id"]: i for i in benchmark["items"]}
    answers = {a["id"]: a for a in gold["answers"]}
    raws = {(r["column"], r["item"]): r for r in package.raw_records(folder)}
    if not (sheets / SOFT_SHEET).exists():
        order = sorted(raws)
        random.Random(42).shuffle(order)
        rows, key = [], {}
        for number, (column, item_id) in enumerate(order, 1):
            view = scoring.shown(raws[column, item_id])
            key[f"r{number:03d}"] = {"column": column, "item": item_id}
            rows.append(
                {
                    "row": f"r{number:03d}",
                    "question": items[item_id]["question"],
                    "right_outcome": " / ".join(items[item_id]["expected"]["outcomes"]),
                    "gold": _gold_line(answers[item_id]),
                    "outcome": view["outcome"],
                    "text": view["text"],
                    "key_figures": " | ".join(str(f) for f in view["figures"]),
                    "table": " | ".join(_row_line(r) for rows_ in view["rows"] for r in rows_[:12]),
                }
            )
        names = ["row", "question", "right_outcome", "gold", "outcome", "text", "key_figures", "table", "rater_1", "rater_2", "agreed", "comment"]
        package.write_csv(sheets / SOFT_SHEET, rows, names)
        package.write_json(sheets / KEY_FILE, key)
    if not (sheets / CHART_SHEET).exists():
        rows = []
        for s in scores:
            raw = raws[s["column"], s["item"]]
            if s["column"] == "B3" and s["outcome"] == "answered":
                viz = raw["reply"]["viz"]
                rows.append({"item": s["item"], "question": items[s["item"]]["question"], "category": s["category"], "turn_id": raw["reply"]["turn_id"], "chart": viz["mark"], "title": viz["title"]})
        names = ["item", "question", "category", "turn_id", "chart", "title", "rater_1", "rater_2", "agreed", "comment"]
        package.write_csv(sheets / CHART_SHEET, rows, names)


def _row_line(row) -> str:
    return ", ".join(str(v) for k, v in row.items() if v not in (None, "") and k != "key")


def _gold_line(answer) -> str:
    parts = [f"{f.get('label') or f.get('key') or f['name']}: {f['value']}" for f in answer["figures"]]
    parts += [_row_line({k: v for k, v in r.items() if k != "unit"} | ({} if "label" in r else {"name": r["key"]})) for r in answer["rows"]]
    parts += [f"candidate {c['name']}" for c in answer.get("candidates", [])]
    return " | ".join(parts) or "no figure: see right_outcome"


def _ratings(rows, allowed) -> tuple[dict, list, int]:
    """The final rating of each complete row, the pairs of the two raters, and how many rows are still open."""
    final, pairs, missing = {}, [], 0
    for number, row in enumerate(rows):
        first, second, agreed = (row[c].strip().lower() for c in ("rater_1", "rater_2", "agreed"))
        for value in (first, second, agreed):
            if value and value not in allowed:
                raise package.PackageError(f"'{value}' is not a rating. Use one of: {', '.join(allowed)}")
        if first and second:
            pairs.append((first, second))
        value = agreed or (first if first and second in ("", first) else "")
        if value:
            final[number] = value
        else:
            missing += 1  # not rated, or two raters who still have to agree
    return final, pairs, missing


def human(folder: Path, scores: list[dict]) -> dict:
    """Soft correctness, end-to-end success and the chart rubric: PENDING until every row of the sheet is rated."""
    out = {"soft_correctness": {"status": PENDING}, "end_to_end_success": {"status": PENDING}, "chart_rubric": {"status": PENDING}}
    sheets = folder / "ratings"
    if not (sheets / SOFT_SHEET).exists():
        return out
    rows = package.read_csv(sheets / SOFT_SHEET)
    final, pairs, missing = _ratings(rows, SOFT)
    out["soft_correctness"] |= {"rated": len(final), "of": len(rows)}
    if rows and not missing:
        key = package.read_json(sheets / KEY_FILE)
        rating = {(key[rows[n]["row"]]["column"], key[rows[n]["row"]]["item"]): v for n, v in final.items()}
        soft, success = {}, {}
        for column in sorted({c for c, _ in rating}):
            mine = [v for (c, _), v in rating.items() if c == column]
            soft[column] = {name: mine.count(name) for name in SOFT}
            # Proposal §8.3: soft-correct and no hallucination on that item.
            success[column] = share(rating[s["column"], s["item"]] in ("correct", "abstained_correctly") and not s["hallucinated"] for s in scores if s["column"] == column)
        out["soft_correctness"] = {"status": "rated", "columns": soft, "kappa": kappa(pairs), "rows_with_two_raters": len(pairs)}
        out["end_to_end_success"] = {"status": "rated", "columns": success}
    rows = package.read_csv(sheets / CHART_SHEET)
    final, pairs, missing = _ratings(rows, ("1", "2", "3", "4", "5"))
    out["chart_rubric"] |= {"rated": len(final), "of": len(rows)}
    if rows and not missing:
        marks = [int(v) for v in final.values()]
        out["chart_rubric"] = {"status": "rated", "mean": _mean(marks), "four_or_more": share(m >= 4 for m in marks), "kappa": kappa(pairs), "rows_with_two_raters": len(pairs)}
    return out


# ---- Tables ----


def _pct(value) -> str:
    if not value or value["pct"] is None:
        return "—"
    low, high = value["ci95"]
    return f"{value['pct']} % ({value['hits']}/{value['n']}; {low}–{high})"


def _short(value) -> str:
    return "—" if not value or value["pct"] is None else f"{value['pct']} % ({value['hits']}/{value['n']})"


def _seconds(value) -> str:
    return "—" if value is None else f"{value / 1000:.2f}"


def _table(head, rows) -> str:
    return "\n".join(["| " + " | ".join(head) + " |", "|" + " --- |" * len(head), *("| " + " | ".join(str(c) for c in row) + " |" for row in rows)])


OVERALL = [
    ("Numeric match", "numeric_match"),
    ("Tool selection", "tool_selection"),
    ("Parameters all right, where the tools are right", "parameters_exact"),
    ("Abstention right, on items that need one", "abstention"),
    ("Reason code right, where the abstention is", "reason_code"),
    ("False abstention, on answerable items (lower is better)", "false_abstention"),
    ("Answers with a number without a source (lower is better)", "hallucination"),
    ("Chart class accepted", "chart_class"),
    ("Automatic success ¹", "auto_success"),
    ("Structured failures (lower is better)", "structured_failure"),
    ("Crashes (lower is better)", "crash"),
]


def tables(metrics: dict, manifest: dict) -> dict[str, str]:
    """Each table by name. `report_tables.py` puts them into the report by the same names."""
    columns = list(metrics["overall"])
    head = [COLUMN_NAMES[c] for c in columns]
    human_ = metrics["human"]

    def human_row(label, block, read):
        return [label, *(read(c) if human_[block]["status"] != PENDING else PENDING for c in columns)]

    rows = [[label, *(_pct(metrics["overall"][c][field]) for c in columns)] for label, field in OVERALL]
    rows.append(human_row("End-to-end success (people)", "end_to_end_success", lambda c: _pct(human_["end_to_end_success"]["columns"].get(c))))
    out = {"overall": _table(["Metric", *head], rows)}

    def by_group(name, title):
        groups = sorted({g for c in columns for g in metrics[name][c]})
        body = []
        for group in groups:
            for c in columns:
                m = metrics[name][c].get(group)
                if m:
                    body.append([group, c, m["items"], *(_short(m[f]) for f in ("numeric_match", "tool_selection", "parameters_exact", "abstention", "hallucination", "auto_success"))])
        return _table([title, "Column", "Items", "Numeric match", "Tool selection", "Parameters", "Abstention", "Number without source", "Automatic success"], body)

    out |= {"by_category": by_group("by_category", "Category"), "by_language": by_group("by_language", "Language"), "by_domain": by_group("by_domain", "Domain")}

    body = []
    for c in columns:
        for label, field in (("Total", "latency_total"), ("Model", "latency_llm"), ("Tools", "latency_tools")):
            m = metrics["overall"][c][field]
            body.append([c, label, m["n"], _seconds(m["p50_ms"]), _seconds(m["p95_ms"]), _seconds(m["max_ms"])])
    out["latency"] = _table(["Column", "Part", "Replies", "p50 (s)", "p95 (s)", "Slowest (s)"], body)

    modes = metrics["failure_modes"]
    out["failure_modes"] = _table(["Failure (number of items)", *head], [[m, *(modes[c][m] for c in columns)] for m in next(iter(modes.values()))])
    out["agent"] = _table(["Of the agent (B3)", "Share"], [[k.replace("_", " ").capitalize(), _pct(v)] for k, v in metrics["agent"].items()])

    soft, chart = human_["soft_correctness"], human_["chart_rubric"]
    body = [[name.replace("_", " ").capitalize(), *(soft["columns"].get(c, {}).get(name, "—") if soft["status"] != PENDING else PENDING for c in columns)] for name in SOFT]
    body.append(["Cohen's κ of two raters", *([soft.get("kappa") if soft.get("kappa") is not None else "—"] if soft["status"] != PENDING else [PENDING]), *[""] * (len(columns) - 1)])
    out["soft_correctness"] = _table(["Rating by people", *head], body)
    done = chart["status"] != PENDING
    out["chart_rubric"] = _table(
        ["Chart rubric (1 to 5), B3", "Value"],
        [["Mean", chart["mean"] if done else PENDING], ["Items with 4 or more", _pct(chart["four_or_more"]) if done else PENDING], ["Cohen's κ of two raters", (chart["kappa"] if chart["kappa"] is not None else "—") if done else PENDING]],
    )
    out["run"] = _table(["Of the run", ""], _run_rows(manifest, metrics))
    return out


def _run_rows(m, metrics):
    return [
        ["Kind", m["kind"]],
        ["Commit", f"`{m['commit']}`"],
        ["Dataset and fingerprint", f"`{m['dataset_id']}` `{m['fingerprint_before'][:16]}…`"],
        ["Fingerprint after the run", "the same" if m.get("fingerprint_after") == m["fingerprint_before"] else "NOT CHECKED OR DIFFERENT"],
        ["Benchmark", f"version {m['benchmark_version']}, {m['items']} items"],
        ["Gold answers checked by a second person", _short(metrics["gold_checked_by_a_second_person"])],
        ["Model and digest", f"`{m['model']}` `{m['model_digest'][:16]}…`"],
        ["Ollama", m["ollama_version"]],
        ["Settings", f"temperature 0, seed {m['settings']['seed']}, num_ctx {m['settings']['num_ctx']}, today {m['settings']['fixed_today']}"],
        ["Prompts", f"agent {m['prompt_version']}, B1 {m['b1_prompt_version']}, B2 {m['b2_version']}"],
        ["Harness on", f"{m['hardware']['cpu']}, {m['hardware']['cores']} cores, {m['hardware']['ram_gib']} GiB"],
        ["Model ran on", m["model_ran_on"]],
        ["Machine, in words", m["hardware_note"] or "—"],
        ["Latency counts for the thesis", "yes" if m["latency_is_evidence"] else "NO"],
        ["Time", f"{m['started_at']} to {m.get('finished_at')}, {len(m['interruptions'])} interruptions"],
    ]


NOTES = """¹ Figures (or the abstention) right, no number without a source, and nothing shown that may not be. It is not the end-to-end success of proposal 8.3: that one needs the ratings of people.

In brackets: number of items, then the 95 % Wilson interval. Percentiles are nearest rank, so they are values that were measured. Rules of the scores: `evaluation/harness/scoring.py`."""


def as_markdown(metrics: dict, manifest: dict) -> str:
    parts = tables(metrics, manifest)
    titles = {
        "run": "Run", "overall": "All items", "by_category": "By category", "by_language": "By language", "by_domain": "By domain",
        "failure_modes": "Failures", "agent": "The agent", "latency": "Latency", "soft_correctness": "Soft correctness", "chart_rubric": "Charts",
    }  # fmt: skip
    out = ["# Results", ""]
    if manifest["kind"] != "real":
        out += ["> **STUB. No language model took part.** These figures test the harness. They say nothing about Ask Wethaq and may not be quoted.", ""]
    for name, title in titles.items():
        out += [f"## {title}", ""]
        if name == "latency" and not manifest["latency_is_evidence"]:
            out += ["**These times are not evidence for the thesis** (NFR-12): see \"Model ran on\" above.", ""]
        out += [parts[name], ""]
        if name == "overall":
            out += [NOTES, ""]
    return "\n".join(out)
