"""Reads the numbers of a text and says which of them have no source (hallucination, proposal §8.3).

Written apart from `apps/analytics_agent/agent/explain.py` on purpose. The agent uses that check to block a text; measuring
the agent with its own check would find nothing by construction.
"""

import re
from decimal import Decimal, InvalidOperation

_TO_LATIN = {0x0660 + d: str(d) for d in range(10)} | {0x06F0 + d: str(d) for d in range(10)} | {ord("٫"): ".", ord("٬"): ",", ord("−"): "-"}
_NUMBER = re.compile(r"(?<![\w.,])-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?")
_MILLION = re.compile(r"\s*(?:مليون|ملايين|million\b|mn\b|m\b)", re.I)
_THOUSAND = re.compile(r"\s*(?:ألف|الف|آلاف|الاف|thousand\b|k\b)", re.I)
SMALL = 10  # "the top 5", "3 branches": counting words, not figures


def latin(text: str) -> str:
    return text.translate(_TO_LATIN)


def written(text: str) -> list[tuple[Decimal, Decimal]]:
    """Each number of the text with half of the last digit that was written: 1.24 million stands for ±5,000."""
    text = latin(text or "")
    out = []
    for match in _NUMBER.finditer(text):
        plain = match.group().replace(",", "")
        rest = text[match.end() :]
        scale = 1_000_000 if _MILLION.match(rest) else 1_000 if _THOUSAND.match(rest) else 1
        places = len(plain.partition(".")[2])
        out.append((Decimal(plain) * scale, Decimal(1).scaleb(-places) * scale / 2))
    return out


def in_data(node) -> set[Decimal]:
    """Every number of a JSON value, and the numbers inside its texts (dates, names, document numbers)."""
    if isinstance(node, dict):
        return set().union(*(in_data(v) for v in node.values())) if node else set()
    if isinstance(node, (list, tuple)):
        return set().union(*(in_data(v) for v in node)) if node else set()
    if isinstance(node, bool) or node is None:
        return set()
    if isinstance(node, (int, float, Decimal)):
        return {abs(Decimal(str(node)))}
    try:
        return {abs(Decimal(latin(node)))}
    except InvalidOperation:
        return {abs(Decimal(n)) for n in re.findall(r"\d+(?:\.\d+)?", latin(node))}


def without_source(text: str, sources) -> list[str]:
    """The numbers of the text that are in no source. `sources` is any JSON value: facts, parameters, the question."""
    known = in_data(sources)
    out = []
    for value, half in written(text):
        size = abs(value)
        if size <= SMALL and size == size.to_integral_value():
            continue
        if not any(abs(size - k) <= half for k in known):
            out.append(str(value))
    return out


def shows(text: str, value: Decimal, tolerance: Decimal) -> bool:
    """Whether the text has this figure. A loss may be written without its sign."""
    return any(abs(abs(v) - abs(value)) <= tolerance for v, _ in written(text))
