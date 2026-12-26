"""Dates of a question (FR-04). The model names a period; the server works out the days."""

from calendar import monthrange
from datetime import date, timedelta

DAY = timedelta(days=1)


def _month_end(day: date) -> date:
    return day.replace(day=monthrange(day.year, day.month)[1])


def _quarter_start(day: date) -> date:
    return date(day.year, 3 * ((day.month - 1) // 3) + 1, 1)


def _add_months(day: date, months: int) -> date:
    """The same day in another month, or its last day when the month is shorter."""
    index = day.year * 12 + day.month - 1 + months
    year, month = divmod(index, 12)
    return date(year, month + 1, min(day.day, monthrange(year, month + 1)[1]))


def resolve_period(period: dict, today: date) -> tuple[date, date]:
    if "start_date" in period:
        return date.fromisoformat(period["start_date"]), date.fromisoformat(period["end_date"])
    token = period["relative"]
    if token == "month":
        first = date.fromisoformat(period["month"] + "-01")
        return first, _month_end(first)
    if token == "last_n_days":
        return today - timedelta(days=period["n"] - 1), today
    month, quarter, year = today.replace(day=1), _quarter_start(today), date(today.year, 1, 1)
    return {
        "today": (today, today),
        "yesterday": (today - DAY, today - DAY),
        # A period that is still running ends today, so it never promises days that have not come (OI-20).
        "this_month": (month, today),
        "this_quarter": (quarter, today),
        "this_year": (year, today),
        "last_month": (_add_months(month, -1), month - DAY),
        "last_quarter": (_add_months(quarter, -3), quarter - DAY),
        "last_year": (date(today.year - 1, 1, 1), year - DAY),
    }[token]


def previous_period(start: date, end: date) -> tuple[date, date, str]:
    """What a total is compared with, and the key of its name (texts.COMPARED_WITH).

    A whole month, quarter or year is compared with the one before. One that is still running is compared with the same
    days of the one before, because half a month against a whole one is always a fall.
    """
    if start.day == 1:
        whole = end == _month_end(end)
        same_month = (start.year, start.month) == (end.year, end.month)
        if same_month:
            before = _add_months(start, -1)
            return (before, start - DAY, "month") if whole else (before, _add_months(end, -1), "month_days")
        if start == _quarter_start(start) and _quarter_start(end) == start:
            before = _add_months(start, -3)
            if whole and end.month == start.month + 2:
                return before, start - DAY, "quarter"
            return before, _add_months(end, -3), "quarter_days"
        if start.month == 1 and start.year == end.year:
            before = date(start.year - 1, 1, 1)
            return (before, start - DAY, "year") if (end.month, end.day) == (12, 31) else (before, _add_months(end, -12), "year_days")
    if start == end:
        return start - DAY, start - DAY, "day"
    length = end - start
    return start - DAY - length, start - DAY, "days"
