"""Search, ordering and pages for a report that is worked out row by row, as `lists` does for a table."""

from rest_framework.exceptions import ValidationError

from .lists import fold


def search(rows, text, *names):
    term = fold(text or "")
    return [row for row in rows if any(term in fold(str(row[name] or "")) for name in names)] if term else rows


def order(rows, value, allowed, tie="name"):
    """`profit` or `-profit`. A row without a figure comes last, whichever way."""
    name = value.removeprefix("-")
    if name not in allowed:
        raise ValidationError({"ordering": f"Choose one of: {', '.join(allowed)}."})
    known = sorted((row for row in rows if row[name] is not None), key=lambda row: str(row[tie]))
    known.sort(key=lambda row: row[name], reverse=value.startswith("-"))
    return known + [row for row in rows if row[name] is None]
