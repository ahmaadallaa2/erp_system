"""What a tool returns. Every number a user sees comes from here or is derived from here by the server."""

import hashlib
import json
from dataclasses import dataclass, field
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

CENT = Decimal("0.01")
MAX_ROWS = 200  # stored and returned per call (OI-22); totals are worked out over all rows

Shape = Literal["scalar", "series", "ranked", "parts", "table"]


def dec(value) -> str:
    return str(Decimal(value or 0).quantize(CENT, rounding=ROUND_HALF_UP))


@dataclass(frozen=True)
class Facts:
    shape: Shape
    # Named figures, for example {"total": "1200.00"}. Money and quantities are text with two decimals, counts are integers.
    values: dict[str, str | int | None] = field(default_factory=dict)
    rows: list[dict[str, Any]] = field(default_factory=list)
    unit: str = "currency"  # currency, quantity or count: the unit of `value` in the rows and of `total`
    period: tuple[date | None, date] | None = None  # None: the figures are as they are now
    row_count: int = 0  # before the rows were cut
    document_count: int | None = None  # posted documents behind the figures; 0 means there are none in the period
    note: str | None = None  # a limit of the figures the reader must know (texts.NOTES)
    previous: dict[str, Any] | None = None  # the same total in the period before: {"total", "label"}

    @property
    def truncated(self) -> bool:
        return self.shape != "scalar" and self.row_count > len(self.rows)


def canonical(value) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256(value) -> str:
    return hashlib.sha256(canonical(value).encode()).hexdigest()
