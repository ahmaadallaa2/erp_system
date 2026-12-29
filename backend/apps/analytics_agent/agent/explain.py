"""The text of an answer: written by the model from the facts and checked, or written by the server (FR-13, FR-22)."""

import re
from decimal import Decimal, InvalidOperation

from apps.analytics_agent import texts
from apps.analytics_agent.agent.language import detect_language
from apps.analytics_agent.contracts.facts import Facts
from apps.analytics_agent.texts import pick
from apps.analytics_agent.viz.planner import label_text, measure, period_text

SHOWN_ROWS = 10
_DIGITS = str.maketrans({chr(0x0660 + d): str(d) for d in range(10)} | {chr(0x06F0 + d): str(d) for d in range(10)} | {"٫": ".", "٬": ","})
_NUMBER = re.compile(r"(?<![\w.])[-−]?\d+(?:,\d{3})*(?:\.\d+)?")
_SCALES = [(re.compile(r"^\s*(مليون|ملايين|million|mn|m\b)", re.I), 1_000_000), (re.compile(r"^\s*(ألف|الف|آلاف|thousand|k\b)", re.I), 1_000)]
_PERCENT = re.compile(r"^\s*(%|٪|بالم|في الم|percent)")
_UP = re.compile(r"ارتفع|ارتفاع|زاد|زيادة|نمو|نما|\b(increas\w*|rose|risen|grew|grown|growth|higher|up)\b", re.I)
_DOWN = re.compile(r"انخف|تراجع|هبط|قل[ّ]?ت?\b|نقص|\b(decreas\w*|fell|fallen|declin\w*|dropp?\w*|lower|down)\b", re.I)


HOW_MUCH = {"currency": ("بقيمة", "with"), "quantity": ("بكمية", "with"), "count": ("بعدد", "with")}


def compact(tool: str, params: dict, facts: Facts, derived: dict, currency: str, scope: dict, language: str, about: tuple[str, ...] = ()) -> dict:
    """What the model gets to see: enough for a few sentences, small enough for the context.

    `about`: the records the call was limited to. Without them two figures of one tool could be told the wrong way round."""
    unit = {"currency": currency, "quantity": "units", "count": "count"}[facts.unit]
    out = {
        "measure": pick(measure(tool, params), language),
        "unit": unit,
        "scope": scope["branch"] or ("كل الفروع" if language == "ar" else "all branches"),
        "figures": {pick(texts.FIELDS[k][0], language): v for k, v in facts.values.items()},
    }
    if about:
        out["about"] = [{"name": n} for n in about]
    if facts.period:
        out["period"] = period_text(facts.period, language)
    if facts.shape in ("series", "ranked", "parts"):
        out["rows"] = [{"label": label_text(r["label"], facts, language), "value": r["value"]} for r in facts.rows[: 24 if facts.shape == "series" else SHOWN_ROWS]]
    change = derived.get("change")
    if change:
        fell = change["pct"].startswith("-")
        out["change"] = {
            "direction": "down" if fell else "up",
            "percent": change["pct"].lstrip("-"),
            "compared": pick(texts.COMPARED_WITH[change["label"]], language),
        }
    for key, value in derived.items():
        if key != "change":
            out[key] = value | {"label": label_text(value["label"], facts, language)} if isinstance(value, dict) else value
    return out


def _numbers_in(value):
    if isinstance(value, dict):
        for item in value.values():
            yield from _numbers_in(item)
    elif isinstance(value, list):
        for item in value:
            yield from _numbers_in(item)
    elif isinstance(value, bool) or value is None:
        return
    else:
        try:
            yield abs(Decimal(str(value)))
        except InvalidOperation:
            return


def _names_in(value):
    if isinstance(value, dict):
        for key, item in value.items():
            if key in ("label", "name", "partner", "warehouse") and isinstance(item, str):
                yield item
            else:
                yield from _names_in(item)
    elif isinstance(value, list):
        for item in value:
            yield from _names_in(item)


def ungrounded(text: str, given: list[dict]) -> list[str]:
    """The numbers of the text that are in no fact. A number may be shortened ("1.24 million") but not changed."""
    text = text.translate(_DIGITS)
    for name in sorted({n for g in given for n in _names_in(g)}, key=len, reverse=True):
        text = text.replace(name.translate(_DIGITS), " ")  # "Split AC 18000 BTU" is a name, not a figure
    dates = {Decimal(n) for g in given for n in re.findall(r"\d+", g.get("period", ""))}
    allowed = {n for g in given for n in _numbers_in(g)}

    bad = []
    for match in _NUMBER.finditer(text):
        plain = match.group().replace(",", "").replace("−", "-").lstrip("-")
        number, rest = Decimal(plain), text[match.end() :]
        scale = next((factor for pattern, factor in _SCALES if pattern.match(rest)), 1)
        step = Decimal(1).scaleb(-len(plain.partition(".")[2])) * scale  # the last digit that was written
        if any(abs(a - number * scale) <= step / 2 for a in allowed):
            continue
        whole = number == number.to_integral_value() and scale == 1 and not _PERCENT.match(rest)
        if whole and (number in dates or 1 <= number <= 10):
            continue  # part of a date, or a counting word such as "the top 5"
        bad.append(match.group())
    return bad


def wrong_direction(text: str, given: list[dict]) -> bool:
    """A fall told as a rise. The number would be right and the sentence wrong."""
    directions = {g["change"]["direction"] for g in given if "change" in g}
    if len(directions) != 1:
        return False
    up, down = bool(_UP.search(text)), bool(_DOWN.search(text))
    return up != down and up != (directions == {"up"})


def acceptable(text: str, given: list[dict], language: str) -> tuple[bool, list[str]]:
    text = text.strip()
    if not text or len(text) > 900 or detect_language(_without_names(text, given)) != language:
        return False, []
    bad = ungrounded(text, given)
    return not bad and not wrong_direction(text, given), bad


def _without_names(text, given):
    for name in {n for g in given for n in _names_in(g)}:
        text = text.replace(name, " ")
    return text


ARABIC_CURRENCY = {
    "SAR": "ريال", "EGP": "جنيه", "AED": "درهم", "QAR": "ريال قطري", "MAD": "درهم مغربي", "EUR": "يورو", "USD": "دولار",
}  # fmt: skip


def _amount(value, unit, currency, language) -> str:
    text = f"{Decimal(str(value)):,.2f}" if unit != "count" else f"{int(value):,}"
    if unit == "quantity" and text.endswith(".00"):
        text = text[:-3]
    if unit != "currency":
        return text
    return f"{text} {ARABIC_CURRENCY.get(currency, currency) if language == 'ar' else currency}"


def template(tool: str, params: dict, facts: Facts, derived: dict, currency: str, language: str) -> str:
    """The server's own sentences: used when the model's text is missing or wrong, and for tables."""
    ar = language == "ar"
    show = lambda v: _amount(v, facts.unit, currency, language)  # noqa: E731
    money = lambda v: _amount(v, "currency", currency, language)  # noqa: E731
    name = pick(measure(tool, params), language)
    when = period_text(facts.period, language)
    v = facts.values
    if facts.document_count == 0:
        return pick(texts.NO_DOCUMENTS, language).format(period=when)

    if tool == "lookup_entity":
        n = v["count"]
        if not n:
            return f"لا يوجد سجل باسم «{params['query']}»." if ar else f"There is no record called “{params['query']}”."
        first = facts.rows[0]
        if n == 1:
            return f"نعم، يوجد: {first['name']} ({first['code']})." if ar else f"Yes: {first['name']} ({first['code']})."
        return f"وجدت {n} سجلات مطابقة." if ar else f"I found {n} matching records."
    if tool == "income_statement":
        profit = Decimal(v["net_profit"])
        word = ("صافي الربح" if profit >= 0 else "صافي الخسارة") if ar else ("Net profit" if profit >= 0 else "Net loss")
        amount = money(abs(profit))
        lines = [f"{word} {when}: {amount}." if ar else f"{word} {when}: {amount}."]
        lines.append(f"الإيرادات {money(v['income'])} والمصروفات {money(v['expenses'])}." if ar else f"Income was {money(v['income'])} and expenses {money(v['expenses'])}.")
        return " ".join(lines + _change_text(derived, language))
    if tool == "balance_sheet":
        return (f"الأصول {money(v['assets'])}، والالتزامات {money(v['liabilities'])}، وحقوق الملكية {money(v['equity'])}، {when}." if ar
                else f"Assets are {money(v['assets'])}, liabilities {money(v['liabilities'])} and equity {money(v['equity'])} {when}.")  # fmt: skip
    if tool in ("trial_balance", "general_ledger"):
        return f"{name} {when}: مدين {money(v['debit'])}، ودائن {money(v['credit'])}." if ar else f"{name} {when}: debit {money(v['debit'])}, credit {money(v['credit'])}."
    if tool == "warehouse_balances":
        if not facts.row_count:
            return "لا توجد أرصدة مطابقة." if ar else "There are no matching balances."
        q = _amount(v["quantity"], "quantity", currency, language)
        if params.get("low_stock"):
            return f"{facts.row_count:,} من الأرصدة عند حد إعادة الطلب أو تحته الآن." if ar else f"{facts.row_count:,} balances are at or below their reorder point now."
        return f"الكمية الحالية {q}، وقيمتها التقديرية {money(v['estimated_value'])}." if ar else f"The current quantity is {q}, worth about {money(v['estimated_value'])}."
    if tool == "product_movements":
        i, o = (_amount(v[k], "quantity", currency, language) for k in ("quantity_in", "quantity_out"))
        return f"دخل المخزون {i} وخرج منه {o} {when}." if ar else f"{i} came in and {o} went out {when}."
    if tool == "dashboard_summary":
        return (f"إجمالي المبيعات {money(v['total_sales'])} والمشتريات {money(v['total_purchases'])}. رصيد العملاء بعد كل المقبوضات {money(v['customers_receivable'])}، ورصيد الموردين بعد كل المدفوعات {money(v['suppliers_payable'])}." if ar
                else f"Total sales are {money(v['total_sales'])} and purchases {money(v['total_purchases'])}. After all receipts and payments, customers owe {money(v['customers_receivable'])} and suppliers are owed {money(v['suppliers_payable'])}.")  # fmt: skip
    if "net" in v:
        return (f"المقبوضات {money(v['inbound'])} والمدفوعات {money(v['outbound'])} {when}. الصافي {money(v['net'])}." if ar
                else f"{money(v['inbound'])} was received and {money(v['outbound'])} paid {when}. The net is {money(v['net'])}.")  # fmt: skip

    asked = derived.get("asked_for")
    if asked:
        # The question named one branch: its figure comes first, then the comparison with the others.
        share = f" ({asked['share_pct']}% {'من الإجمالي' if ar else 'of the total'})" if "share_pct" in asked else ""
        lines = [f"{name} في {asked['label']} {when}: {show(asked['value'])}{share}." if ar else f"{name} in {asked['label']} {when}: {show(asked['value'])}{share}."]
        lines.append(f"إجمالي كل الفروع {show(v['total'])}." if ar else f"All branches together: {show(v['total'])}.")
        return " ".join(lines)
    lines = [f"{name} {when}: {show(v['total'])}."]
    if facts.shape in ("ranked", "parts") and len(facts.rows) > 1:
        first = facts.rows[0]
        share = derived.get("share_of_first_pct")
        label = label_text(first["label"], facts, language)
        text = f"الأعلى {label} {HOW_MUCH[facts.unit][0]} {show(first['value'])}" if ar else f"The highest is {label} with {show(first['value'])}"
        lines.append(text + ((f"، أي {share}% من الإجمالي." if ar else f", {share}% of the total.") if share else "."))
    if "highest" in derived:
        h, lo = ({**derived[k], "label": label_text(derived[k]["label"], facts, language)} for k in ("highest", "lowest"))
        lines.append(f"أعلى شهر {h['label']} ({show(h['value'])}) وأقل شهر {lo['label']} ({show(lo['value'])})." if ar else f"The highest month is {h['label']} ({show(h['value'])}) and the lowest {lo['label']} ({show(lo['value'])}).")
    return " ".join(lines + _change_text(derived, language))


def _change_text(derived, language) -> list[str]:
    change = derived.get("change")
    if not change:
        return []
    pct = Decimal(change["pct"])
    versus = pick(texts.COMPARED_WITH[change["label"]], language)
    if pct == 0:
        return [f"بدون تغيير {versus}." if language == "ar" else f"No change {versus}."]
    if language == "ar":
        return [f"{'زيادة' if pct > 0 else 'انخفاض'} {abs(pct)}% {versus}."]
    return [f"{'Up' if pct > 0 else 'Down'} {abs(pct)}% {versus}."]


def limits(facts: Facts, language: str) -> list[str]:
    """What the reader must know about the figures. Added by the server to every text, so no model can leave it out."""
    out = []
    if facts.note:
        out.append(pick(texts.NOTES[facts.note], language))
    if facts.truncated:
        out.append(pick(texts.CUT, language).format(shown=f"{len(facts.rows):,}", all=f"{facts.row_count:,}"))
    return out
