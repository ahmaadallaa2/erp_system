"""How much to buy of each product: one order at the start of the period, within the budget.

Every unit has a chance to be sold in the period: the share of the paths that need it. Units are bought from the most
to the least likely, over all products, down to `min_chance`. So each riyal goes where it is most likely to come back
within the period. The sale price is not an input, so this is not the most profitable order.

A minimum order is all or nothing. It is bought when its units have, on average, at least the same chance.
"""

import math
from collections.abc import Iterator
from dataclasses import dataclass, field, replace
from decimal import Decimal

from .demand import demand_paths, has_little_history, period_totals
from .stock import shortage
from .types import RANGE_PERCENT, Item, Range, Request, rounded


@dataclass(frozen=True)
class ProposalLine:
    key: str
    forecast: Range
    forecast_source: str  # system or owner
    system_forecast: Decimal
    quantity: Decimal
    total: Decimal
    reasons: tuple[str, ...]


@dataclass(frozen=True)
class Proposal:
    range_percent: int
    budget_used: Decimal
    budget_left: Decimal
    lines: tuple[ProposalLine, ...]


@dataclass(frozen=True)
class Step:
    """Units of one product with the same chance. A minimum order is one step: all of it or nothing."""

    chance: float
    units: int
    whole: bool = False


@dataclass
class Choice:
    item: Item
    forecast: Range
    system_forecast: Decimal
    steps: list[Step] = field(default_factory=list)
    raised: bool = False  # to the minimum order
    refused: bool = False  # the minimum order is too large
    late: bool = False
    units: int = 0
    limited: bool = False


def propose(request: Request) -> Proposal:
    choices = [_choice(request, item) for item in request.items]
    left = request.budget
    # The chance falls from step to step of a product and sorting is stable, so its steps stay in order.
    steps = sorted(((step, c) for c in choices for step in c.steps), key=lambda pair: -pair[0].chance)
    for step, choice in steps:
        if choice.limited:
            continue
        units = min(step.units, int(left // choice.item.unit_cost))
        if units < step.units:
            choice.limited = True
            units = 0 if step.whole else units
        choice.units += units
        left -= units * choice.item.unit_cost
    return Proposal(
        range_percent=RANGE_PERCENT,
        budget_used=request.budget - left,
        budget_left=left,
        lines=tuple(_line(choice) for choice in choices),
    )


def _choice(request: Request, item: Item) -> Choice:
    paths = demand_paths(request, item)
    forecast = Range.of(period_totals(request, paths))
    system = forecast
    if item.owner_forecast is not None:
        system = Range.of(period_totals(request, demand_paths(request, replace(item, owner_forecast=None))))
    choice = Choice(item, forecast, system.expected)
    arrival = request.arrival(item)
    if arrival >= request.end:
        choice.late = True
        return choice
    needs = sorted(math.ceil(shortage(path, float(item.stock_now), arrival)) for path in paths)
    minimum = math.ceil(item.minimum_order or 0)
    wanted = needs[len(needs) - math.ceil(request.min_chance * len(needs))]
    if wanted:
        choice.steps = list(_steps(needs, wanted, minimum))
        choice.raised = minimum > wanted
    if choice.raised and choice.steps[0].chance < request.min_chance:
        choice.steps, choice.raised, choice.refused = [], False, True
    return choice


def _steps(needs: list[int], wanted: int, minimum: int) -> Iterator[Step]:
    """`needs` in whole units, smallest first."""
    paths = len(needs)
    bought = 0
    if minimum > 1:
        yield Step(sum(min(need, minimum) for need in needs) / minimum / paths, minimum, whole=True)
        bought = minimum
    for position, need in enumerate(needs):
        if bought < need <= wanted:
            yield Step((paths - position) / paths, need - bought)
            bought = need


def _line(choice: Choice) -> ProposalLine:
    item = choice.item
    if choice.late:
        reasons = ["arrives_too_late"]
    elif choice.limited:
        reasons = ["budget_limited"]
    elif choice.refused:
        reasons = ["minimum_too_large"]
    elif choice.units:
        reasons = ["covers_forecast"]
    else:
        reasons = ["enough_stock"] if item.stock_now > 0 else ["rarely_sold"]
    if choice.units and choice.raised:
        reasons.append("minimum_order")
    if has_little_history(item.history):
        reasons.append("little_history")
    return ProposalLine(
        key=item.key,
        forecast=choice.forecast,
        forecast_source="system" if item.owner_forecast is None else "owner",
        system_forecast=choice.system_forecast,
        quantity=rounded(choice.units),
        total=choice.units * item.unit_cost,
        reasons=tuple(reasons),
    )
