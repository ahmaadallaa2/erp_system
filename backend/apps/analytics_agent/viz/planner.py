"""From facts to a chart by fixed rules (architecture §7). The model may suggest an intent; the shape of the facts decides."""

import re
from decimal import Decimal
from typing import NamedTuple

from apps.analytics_agent import texts
from apps.analytics_agent.contracts.facts import Facts, dec
from apps.analytics_agent.texts import pick

FORMATS = {"currency": "currency", "quantity": "quantity", "count": "integer"}
MONTH_KEY = re.compile(r"\d{4}-\d{2}")
FEW_POINTS = 3  # a line through three points says less than three bars
INTENTS = {"scalar": "kpi", "series": "trend", "ranked": "comparison", "parts": "composition", "table": "table"}
# Which way is good news for the reader.
POLARITY = {"sales_summary": "up_good", "income_statement": "up_good", "purchases_summary": "neutral", "payments_summary": "neutral"}
TABLES = {
    "lookup_entity": ("code", "name", "status"),
    "warehouse_balances": ("code", "label", "warehouse", "value", "reorder_point", "estimated_value"),
    "product_movements": ("date", "number", "type", "label", "warehouse", "quantity_in", "quantity_out"),
    "balance_sheet": ("section", "code", "label", "value"),
    "trial_balance": ("section", "code", "label", "debit", "credit"),
    "general_ledger": ("date", "number", "code", "label", "partner", "debit", "credit"),
    "income_statement": ("section", "code", "label", "value"),
}
LABEL_TITLES = {"balance_sheet": "account", "trial_balance": "account", "general_ledger": "account", "income_statement": "account"}
KPI_ORDER = {
    "warehouse_balances": ("quantity", "estimated_value", "low_stock_count"),
    "lookup_entity": (),
}


def measure(tool: str, params: dict):
    key = params.get("metric") or params.get("payment_type") or (params.get("low_stock") and "low_stock")
    return texts.MEASURES.get((tool, key)) or texts.MEASURES[(tool, None)]


def period_text(period, language) -> str:
    return texts.period(*period, language) if period else ""


def label_text(label, facts: Facts, language: str):
    """The label of a row for a reader: a month by its name, and the few labels that are codes in words."""
    if facts.shape == "series" or (label and MONTH_KEY.fullmatch(str(label))):
        year, month = label.split("-")
        name = pick(texts.MONTHS, language)[int(month) - 1]
        name = name if language == "ar" else name[:3]  # eleven full English names do not fit under a chart
        one_year = facts.period and facts.period[0] and facts.period[0].year == facts.period[1].year
        return name if one_year else f"{name} {year}"
    return pick(texts.WORDS[label], language) if label in ("uncategorized", "net_profit") else label


def title(tool: str, params: dict, facts: Facts, language: str) -> str:
    text = pick(measure(tool, params), language)
    group = params.get("group_by")
    if group and group != "none":
        text += f" {pick(texts.BY, language)} {pick(texts.GROUPS[group], language)}"
    when = period_text(facts.period, language)
    return f"{text} {when}".strip()


def change(facts: Facts) -> dict | None:
    """The total against the period before. Left out when there is nothing to compare with (never "0%")."""
    if not facts.previous:
        return None
    before = Decimal(str(facts.previous["total"]))
    if before == 0:
        return None
    now = Decimal(str(next(iter(facts.values.values()))))
    pct = ((now - before) / abs(before) * 100).quantize(Decimal("0.1"))
    return {"previous": facts.previous["total"], "difference": dec(now - before), "pct": str(pct + 0), "label": facts.previous["label"]}


def share_of(part, total) -> str | None:
    total = Decimal(str(total or 0))
    return str((Decimal(str(part)) / total * 100).quantize(Decimal("0.1"))) if total > 0 else None


def derive(facts: Facts) -> dict:
    """Figures worked out by the server so that the text never has to (architecture §5.1, step 9)."""
    out = {}
    delta = change(facts)
    if delta:
        out["change"] = delta
    values = [Decimal(str(r["value"])) for r in facts.rows if "value" in r]
    total = Decimal(str(facts.values.get("total") or 0))
    if facts.shape in ("ranked", "parts") and values and total > 0:
        out["share_of_first_pct"] = share_of(values[0], total)
        if facts.truncated:
            out["share_of_shown_pct"] = share_of(sum(values), total)
    if facts.shape == "series" and len(values) > 1:
        high, low = max(range(len(values)), key=values.__getitem__), min(range(len(values)), key=values.__getitem__)
        out["highest"] = {"label": facts.rows[high]["label"], "value": facts.rows[high]["value"]}
        out["lowest"] = {"label": facts.rows[low]["label"], "value": facts.rows[low]["value"]}
        out["average"] = dec(sum(values) / len(values))
    return out


def _field(name, tool, facts, params, language):
    if name == "value":
        text = pick(measure(tool, params), language) if tool not in TABLES else pick(texts.FIELDS["balance" if facts.unit == "currency" else "quantity"][0], language)
        return text, FORMATS[facts.unit]
    if name == "label":
        group = params.get("group_by")
        if group in texts.GROUPS:
            return pick(texts.GROUPS[group], language), None
        if tool in ("open_receivables", "open_payables"):
            return pick(texts.GROUPS["customer" if tool == "open_receivables" else "supplier"], language), None
        return (pick(texts.FIELDS["account"][0], language) if tool in LABEL_TITLES else pick(texts.GROUPS["product"], language)), None
    label, fmt = texts.FIELDS[name]
    return pick(label, language), fmt


def _cell(row, name, facts, language):
    if name == "status":
        return pick(texts.WORDS["active" if row["is_active"] else "inactive"], language)
    value = row.get(name)
    if name in ("section", "type"):
        return pick(texts.WORDS[value], language) if value in texts.WORDS else value
    if name == "label":
        return pick(texts.WORDS[row["key"]], language) if row.get("key") in texts.WORDS else label_text(value, facts, language)
    return value


def _columns(tool, facts):
    if tool in TABLES:
        return TABLES[tool]
    if tool in ("open_receivables", "open_payables"):
        return ("label", "value", "invoice_count", "oldest_invoice_date")
    if facts.rows and "inbound" in facts.rows[0]:
        return ("label", "inbound", "outbound", "count")
    if facts.rows and "count" in facts.rows[0]:
        return ("label", "value", "count")
    return ("label", "value")


def _kpis(tool, params, facts, currency, language, asked) -> list[dict]:
    names = ("low_stock_count",) if params.get("low_stock") else KPI_ORDER.get(tool, tuple(facts.values))
    out = []
    for name in names:
        value = facts.values.get(name)
        if value is None:
            continue
        if name == "total":
            label, fmt = pick(measure(tool, params), language), FORMATS[facts.unit]
        else:
            label, fmt = _field(name, tool, facts, params, language)
        out.append({"label": label, "value": str(value), "format": fmt or "decimal", "unit": currency if fmt == "currency" else None})
    if out and asked:
        out.insert(0, {**out[0], "label": f"{out[0]['label']}: {asked['label']}", "value": str(asked["value"])})
        return out
    delta = change(facts)
    if out and delta:
        out[0]["delta"] = {"pct": delta["pct"], "polarity": POLARITY.get(tool, "neutral"), "label": pick(texts.COMPARED_WITH[delta["label"]], language)}
    return out


def build_viz(tool: str, params: dict, facts: Facts, currency: str, language: str, seq: int = 1, asked: dict | None = None) -> dict:
    """`asked`: the branch the question named, whose figure comes before the total."""
    kpis = _kpis(tool, params, facts, currency, language, asked)
    drawable = facts.shape in ("series", "ranked", "parts") and len(facts.rows) > 1
    mark = "kpi" if facts.shape == "scalar" else "table"
    if drawable:
        mark = "line" if facts.shape == "series" and len(facts.rows) > FEW_POINTS else "bar"
    if facts.rows:
        names = _columns(tool, facts)
        columns = [_column(n, tool, facts, params, language) for n in names]
        rows = [{n: _cell(r, n, facts, language) for n in names} for r in facts.rows]
    else:
        columns, rows = _figures_table(kpis, language)
    spec = {
        "version": "1",
        "intent": INTENTS[facts.shape],
        "mark": mark,
        "language": language,
        "direction": "rtl" if language == "ar" else "ltr",
        "title": title(tool, params, facts, language),
        "x": None,
        "y": None,
        "kpis": kpis,
        "table": {"columns": columns, "rows": rows, "total_rows": max(facts.row_count, len(rows))},
        "source": {"tool_call_seq": seq},
    }
    if drawable:
        x, _ = _field("label", tool, facts, params, language)
        y, fmt = _field("value", tool, facts, params, language)
        spec["x"] = {"field": "label", "type": "temporal" if facts.shape == "series" else "nominal", "title": x}
        spec["y"] = {"field": "value", "type": "quantitative", "format": fmt, "unit": currency if fmt == "currency" else None, "title": y}
    return spec


def _column(name, tool, facts, params, language):
    text, fmt = _field(name, tool, facts, params, language)
    return {"field": name, "title": text} | ({"format": fmt} if fmt else {})


def _figures_table(kpis, language):
    """Figures without rows still have a table (FR-20). Each has its own format, so the figure is a column of its own."""
    columns = [{"field": f"v{i}", "title": k["label"], "format": k["format"]} for i, k in enumerate(kpis)]
    return columns, [{f"v{i}": k["value"] for i, k in enumerate(kpis)}] if kpis else []


class Step(NamedTuple):
    """What tells one call of an answer from the others."""

    names: tuple[str, ...] = ()  # the records the call was limited to
    when: str = ""
    branch_first: bool = False  # the question named a branch, and its figure leads already


def _ranking_of_one(spec) -> bool:
    return spec["mark"] == "table" and spec["intent"] != "table" and len(spec["table"]["rows"]) < 2


def _shown(specs) -> int:
    """The step whose rows are shown: the last one, unless it has only a figure and a chart came before it.
    "Who bought most, and what do they owe?" ends with one figure. The ranking is then the chart that has the name."""
    if all(s["mark"] == "kpi" for s in specs):
        return 0
    for i in reversed(range(len(specs))):
        if specs[i]["mark"] in ("bar", "line"):
            return i
        if specs[i]["mark"] != "kpi" and not _ranking_of_one(specs[i]):
            break
    return len(specs) - 1


def _step_figures(spec, step: Step, shown: bool, periods_differ: bool) -> list[dict]:
    """The figure of a step, with whose it is. A ranking that is not shown also gives its first name (multi-step answers)."""
    if not spec["kpis"]:
        return []
    figure = spec["kpis"][0]

    def told(names, value):
        label = f"{figure['label']}: {'، '.join(names) if spec['language'] == 'ar' else ', '.join(names)}" if names else figure["label"]
        return {**figure, "label": f"{label} {step.when}".strip() if periods_differ else label, "value": value}

    rows = spec["table"]["rows"]
    first = rows[0] if spec["intent"] in ("comparison", "composition") and rows and not shown and not step.branch_first else {}
    if not first.get("label") or first.get("value") is None:
        return [told(step.names, figure["value"])]
    leading = told((first["label"],), str(first["value"]))
    leading.pop("delta", None)  # the change is the one of the total
    if leading["value"] == figure["value"]:
        return [told(step.names or (first["label"],), figure["value"])]
    return [leading, told(step.names, figure["value"])]


def combine(specs: list[dict], language: str, steps: list[Step] | None = None) -> dict:
    """Several calls in one answer: one of them is shown with its rows, and the figures of all of them stand above it."""
    if len(specs) == 1:
        return specs[0]
    steps = steps or [Step()] * len(specs)
    shown = _shown(specs)
    periods_differ = len({s.when for s in steps if s.when}) > 1
    kpis = [k for i, (spec, step) in enumerate(zip(specs, steps)) for k in _step_figures(spec, step, i == shown, periods_differ)]
    if specs[shown]["mark"] != "kpi":
        return {**specs[shown], "kpis": kpis}
    columns, rows = _figures_table(kpis, language)
    title = " · ".join(dict.fromkeys(k["label"] for k in kpis))
    return {**specs[shown], "title": title, "kpis": kpis, "table": {"columns": columns, "rows": rows, "total_rows": 1}}
