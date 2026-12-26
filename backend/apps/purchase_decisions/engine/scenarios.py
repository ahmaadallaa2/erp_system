"""What may happen with given quantities. Every scenario meets the same 1,000 courses of demand."""

from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal

from .demand import PATHS, demand_paths
from .stock import replay
from .types import Range, Request


@dataclass(frozen=True)
class ScenarioLine:
    key: str
    quantity: Decimal
    days_out_of_stock: Range
    stock_left: Range


@dataclass(frozen=True)
class Scenario:
    """`stock_left` adds units of all products: it means something only when they share a unit of measure."""

    days_out_of_stock: Range
    stock_left: Range
    cash_tied_up: Range
    lines: tuple[ScenarioLine, ...]


def simulate(request: Request, plans: Mapping[str, Mapping[str, Decimal]]) -> dict[str, Scenario]:
    """`plans`: for each scenario, the quantity of each product. A product that is not there is not bought."""
    known = {item.key for item in request.items}
    for name, plan in plans.items():
        if not known.issuperset(plan):
            raise ValueError(f"{name} buys a product that is not in the request.")
    lines = {name: [] for name in plans}
    # A total is added up in each path first. Its percentiles come last: they do not add up.
    days, left, cash = ({name: [0.0] * PATHS for name in plans} for _ in range(3))
    for item in request.items:
        paths = demand_paths(request, item)
        stock, cost, arrival = float(item.stock_now), float(item.unit_cost), request.arrival(item)
        for name, plan in plans.items():
            quantity = plan.get(item.key, Decimal(0))
            results = [replay(path, stock, float(quantity), arrival, request.first, request.end) for path in paths]
            for number, (days_out, stock_left) in enumerate(results):
                days[name][number] += days_out
                left[name][number] += stock_left
                cash[name][number] += stock_left * cost
            lines[name].append(
                ScenarioLine(item.key, quantity, Range.of(d for d, _ in results), Range.of(s for _, s in results))
            )
    return {
        name: Scenario(Range.of(days[name]), Range.of(left[name]), Range.of(cash[name]), tuple(lines[name]))
        for name in plans
    }
