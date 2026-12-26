"""The forecast: 1,000 possible courses of demand for each product, drawn from its own past.

The level is the mean of the last 26 weeks. The backtest compared it with the mean of 8 weeks and with two methods for
intermittent demand; none of them was better (backtest/RESULTS.md).
"""

import hashlib
import random
from collections.abc import Sequence

from .types import Day, Item, Request

HISTORY_DAYS = 26 * 7
LITTLE_HISTORY_DAYS = 8 * 7
PATHS = 1000

# One possible course: (day counted from today, units), only for the days with demand.
Path = list[tuple[int, float]]


def seed_for(decision_id, revision: int) -> int:
    return int.from_bytes(hashlib.sha256(f"{decision_id}:{revision}".encode()).digest()[:8], "big")


def counted_days(history: Sequence[Day]) -> list[Day]:
    """The days that say something about demand.

    With no stock and no sale nobody knows what customers wanted. The day that sold the last unit does count: without
    it, a warehouse that keeps one unit of a product would never show a sale.
    """
    return [day for day in history[-HISTORY_DAYS:] if day.stock_at_end > 0 or day.sold > 0]


def has_little_history(history: Sequence[Day]) -> bool:
    return len(counted_days(history)) < LITTLE_HISTORY_DAYS


def period_totals(request: Request, paths: Sequence[Path]) -> list[float]:
    return [sum(units for day, units in path if day >= request.first) for path in paths]


def demand_paths(request: Request, item: Item) -> list[Path]:
    """What customers may want on each day from today to the end of the period."""
    if item.owner_forecast is not None:
        return _paths_around(request, item, float(item.owner_forecast))
    days = counted_days(item.history)
    sizes = [float(day.sold) for day in days if day.sold > 0]
    return _draw(request, item, len(sizes) / len(days) if days else 0.0, sizes)


def _paths_around(request: Request, item: Item, total: float) -> list[Path]:
    """The owner's number is the middle of the range; the spread keeps the pattern of the product's own sales."""
    if total == 0:
        return _draw(request, item, 0.0, [])
    sizes = [float(day.sold) for day in counted_days(item.history) if day.sold > 0] or [1.0]
    mean = sum(sizes) / len(sizes)
    # At least three sales on average, or the middle path could have none and could not be moved to the number.
    typical = min(mean, total / 3)
    rate = total / typical / (request.end - request.first)
    paths = _draw(request, item, rate, [size * typical / mean for size in sizes])
    totals = sorted(period_totals(request, paths))
    factor = total / totals[len(totals) // 2 - 1]
    return [[(day, units * factor) for day, units in path] for path in paths]


def _draw(request: Request, item: Item, rate: float, sizes: Sequence[float]) -> list[Path]:
    """Each day has a sale with the chance `rate`, of a size taken from the past."""
    # A stream for each product, so that adding or moving a product does not change the others.
    pick = random.Random(f"{request.seed}:{item.key}").random
    paths = []
    for level in _shared_levels(request):
        chance = min(1.0, rate * level)
        grow = rate * level / chance if chance else 0.0  # a sale every day already: the sales get larger instead
        paths.append([(day, sizes[int(pick() * len(sizes))] * grow) for day in range(request.end) if pick() < chance])
    return paths


def _shared_levels(request: Request) -> list[float]:
    """One level for each path, the same for all products: a season or a holiday moves them together.

    Without it, a total over many products looks far more certain than it is.
    """
    if not request.shared_spread:
        return [1.0] * PATHS
    shape = request.shared_spread**-2
    stream = random.Random(f"{request.seed}:shared")
    return [stream.gammavariate(shape, 1 / shape) for _ in range(PATHS)]
