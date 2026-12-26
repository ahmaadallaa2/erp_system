"""Backtest of the purchase-decision engine on `wethaq-syn-v1`. Writes RESULTS.md beside this file.

    python -m apps.purchase_decisions.backtest.run        (from backend/, about 8 minutes; no database is used)

Three choices are made on the periods that end by 2025. The periods of 2026 are only a check.

1. Method. The simplest stays unless another has an error at least 5 % lower for both period lengths.
2. Shared spread. The smallest one with which the total of a decision (days without stock, cash tied up) falls inside
   its range at least 80 % of the time, for both period lengths.
3. Smallest chance to be sold. The highest one that loses no more demand than a trader who orders again what was sold
   in the last period, for both period lengths.

The limits in these rules were set after a first look at the same data, so 2026 is a check and not a blind test. The
data is synthetic: the figures say that the engine works as designed, not what it is worth to a real company.
"""

import math
import random
import time
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path

from ..engine.demand import HISTORY_DAYS, LITTLE_HISTORY_DAYS, counted_days
from ..engine.proposal import propose
from ..engine.scenarios import simulate
from ..engine.stock import replay
from ..engine.types import MIN_CHANCE, SHARED_SPREAD, Item, Range, Request
from .dataset import Series, load
from .methods import METHODS

LENGTHS = (28, 56)
EVERY = 28  # days between two starts
CHOOSE = (date(2024, 6, 1), date(2025, 12, 31))
CHECK = (date(2026, 1, 1), date(2026, 11, 15))
CLEARLY = 0.95
SPREADS = (0.0, 0.15, 0.2, 0.25, 0.3)
CHANCES = (0.5, 0.4, 0.3, 0.2)
PRODUCTS = 20
PLENTY = Decimal(10**9)


def starts(days: list[date], length: int, window: tuple[date, date]) -> Iterator[int]:
    for start in range(HISTORY_DAYS, len(days) - length + 1, EVERY):
        if window[0] <= days[start] and days[start + length - 1] <= window[1]:
            yield start


def history(series: Series, start: int):
    return series.seen[max(series.first, start - HISTORY_DAYS):start]


# ---------------------------------------------------------------- 1. methods


def compare_methods(days, all_series, length, window) -> dict:
    squares = defaultdict(lambda: [0.0] * len(METHODS))
    absolute, signed, actual_sum, cases, left_out = [0.0] * len(METHODS), [0.0] * len(METHODS), 0, 0, 0
    for start in starts(days, length, window):
        for series in all_series:
            sold = [float(day.sold) for day in counted_days(history(series, start))]
            if len(sold) < LITTLE_HISTORY_DAYS:
                continue
            period = series.seen[start:start + length]
            if len(counted_days(period)) < length:  # it ran out: nobody knows the demand
                left_out += 1
                continue
            actual = float(sum(day.sold for day in period))
            cases += 1
            actual_sum += actual
            for number, method in enumerate(METHODS.values()):
                error = method(sold) * length - actual
                squares[series.key][number] += error**2
                absolute[number] += abs(error)
                signed[number] += error
    # The root mean squared error of each product against the first method; then the geometric mean over products.
    ratios = [[math.log(value / row[0]) / 2 for value in row] for row in squares.values() if min(row) > 0]
    against_first = [math.exp(sum(column) / len(ratios)) for column in zip(*ratios)]
    return {
        "cases": cases,
        "left_out": left_out,
        "rows": {
            name: (against_first[n], absolute[n] / actual_sum, signed[n] / actual_sum) for n, name in enumerate(METHODS)
        },
    }


# ---------------------------------------------------------------- 2 and 3. decisions


@dataclass(frozen=True)
class Case:
    """One decision about 20 products of a main warehouse, and the demand that came afterwards."""

    request: Request
    demand: dict[str, list[tuple[int, int]]]
    last_period: dict[str, Decimal]  # what the trader orders who repeats the last period


def decisions(days, all_series, length, window, **options) -> Iterator[Case]:
    warehouses = defaultdict(list)
    for series in all_series:
        if series.warehouse.endswith("-main"):  # the purchases go there
            warehouses[series.warehouse].append(series)
    for warehouse, members in sorted(warehouses.items()):
        for start in starts(days, length, window):
            rng = random.Random(f"{warehouse}:{start}")
            sells = [s for s in members if len(counted_days(history(s, start))) >= LITTLE_HISTORY_DAYS
                     and any(day.sold for day in history(s, start))]
            chosen = rng.sample(sells, min(PRODUCTS, len(sells)))
            items, last_period, demand = [], {}, {}
            for series in chosen:
                past = history(series, start)
                daily = float(sum(day.sold for day in past)) / len(past)
                stock = Decimal(int(daily * rng.choice((0, 7, 14, 28))))  # up to four weeks of sales
                items.append(Item(series.key, past, stock, series.unit_cost, rng.randint(3, 14)))
                last_period[series.key] = max(Decimal(0), sum(day.sold for day in past[-length:]) - stock)
                wanted = series.wanted[start:start + length]
                demand[series.key] = [(n, units) for n, units in enumerate(wanted) if units]
            yield Case(
                Request(items, PLENTY, days[start], days[start], days[start + length - 1], start, **options),
                demand,
                last_period,
            )


def happened(case: Case, plan: dict[str, Decimal]) -> dict:
    """What the plan would have led to with the demand that came."""
    total = defaultdict(float)
    for item in case.request.items:
        cost, sales = float(item.unit_cost), case.demand[item.key]
        stock, bought, arrival = float(item.stock_now), float(plan.get(item.key, 0)), case.request.arrival(item)
        days_out, left = replay(sales, stock, bought, arrival, 0, case.request.end)
        arrived = bought if arrival < case.request.end else 0
        wanted = sum(units for _, units in sales)
        total["days"] += days_out
        total["cash"] += left * cost
        total["bought"] += bought * cost
        total["wanted"] += wanted * cost
        total["lost"] += (wanted - (stock + arrived - left)) * cost
    return total


def inside(expected: Range, actual: float) -> int:
    """-1 below, 0 within, 1 above."""
    return (actual > float(expected.high)) - (actual < float(expected.low))


def shares(positions: list[int]) -> tuple[float, float, float]:
    """Within, below, above."""
    return tuple(100 * sum(p == where for p in positions) / len(positions) for where in (0, -1, 1))


def check_ranges(cases) -> tuple[dict, list[bool]]:
    """How often each figure fell inside its range, and for each proposal line whether its product is rarely sold."""
    positions, rare = defaultdict(list), []
    for case in cases:
        proposal = propose(case.request)
        plan = {line.key: line.quantity for line in proposal.lines}
        expected, actual = simulate(case.request, {"proposal": plan})["proposal"], happened(case, plan)
        rare += ["rarely_sold" in line.reasons for line in proposal.lines]
        for line, item in zip(proposal.lines, case.request.items):
            units = sum(units for _, units in case.demand[item.key])
            size = "5 units or more" if line.forecast.expected >= 5 else "fewer than 5 units"
            positions[f"Demand of one product, {size} expected"].append(inside(line.forecast, units))
        positions["Total: days without stock"].append(inside(expected.days_out_of_stock, actual["days"]))
        positions["Total: cash tied up"].append(inside(expected.cash_tied_up, actual["cash"]))
    return {name: (*shares(values), len(values)) for name, values in sorted(positions.items())}, rare


def score(cases, plan_of) -> tuple[float, float, float, float]:
    """Days without stock for each product, then demand lost, bought and left, as a share of the demand at cost."""
    total, products = defaultdict(float), 0
    for case in cases:
        products += len(case.request.items)
        for name, value in happened(case, plan_of(case)).items():
            total[name] += value
    return total["days"] / products, *(100 * total[name] / total["wanted"] for name in ("lost", "bought", "cash"))


def proposed(case: Case, budget: Decimal | None = None, **options) -> dict[str, Decimal]:
    request = case.request
    changed = Request(request.items, budget or request.budget, request.today, request.start_date, request.end_date,
                      request.seed, **options)
    return {line.key: line.quantity for line in propose(changed).lines}


def cost_of_last_period(case: Case, share: Decimal) -> Decimal:
    costs = {item.key: item.unit_cost for item in case.request.items}
    return max(Decimal(1), share * sum(units * costs[key] for key, units in case.last_period.items()))


def last_period_cut(case: Case, share: Decimal) -> dict[str, Decimal]:
    """The same trader with less money cuts every product alike, then spends what the rounding left."""
    plan = {key: Decimal(int(units * share)) for key, units in case.last_period.items()}
    costs = {item.key: item.unit_cost for item in case.request.items}
    left = cost_of_last_period(case, share) - sum(units * costs[key] for key, units in plan.items())
    for key in sorted(plan, key=lambda key: plan[key] - case.last_period[key] * share):
        if plan[key] < case.last_period[key] * share and costs[key] <= left:
            plan[key] += 1
            left -= costs[key]
    return plan


# ---------------------------------------------------------------- the report


def table(head: list[str], rows: list[list]) -> str:
    return "\n".join("| " + " | ".join(map(str, row)) + " |" for row in [head, ["---"] * len(head), *rows]) + "\n"


def main():
    began = time.time()
    days, all_series = load()
    out = [__doc__.split("\n\n", 2)[2].strip(), ""]
    windows = {"2024-25 (chooses)": CHOOSE, "2026 (check)": CHECK}

    out.append("## 1. Method\n")
    ratios = defaultdict(list)
    rows = []
    for length in LENGTHS:
        for name, window in windows.items():
            got = compare_methods(days, all_series, length, window)
            for method, (ratio, absolute, signed) in got["rows"].items():
                figures = f"{ratio:.3f}", f"{absolute:.2f}", f"{signed:+.3f}"
                rows.append([length, name, method, *figures, got["cases"], got["left_out"]])
                if window is CHOOSE:
                    ratios[method].append(ratio)
    head = ["Days", "Periods", "Method", "Error (1 = first method)", "Absolute error / demand", "Bias / demand"]
    out.append(table([*head, "Cases", "Left out: ran out"], rows))
    better = [method for method, values in ratios.items() if max(values) <= CLEARLY]
    method = better[0] if better else next(iter(METHODS))
    out.append(f"**Chosen: {method}.**\n")

    out.append("## 2. Ranges\n")
    out.append("Nominal: 80 % within, 10 % below, 10 % above.\n")
    rows, enough = [], defaultdict(list)
    for spread in SPREADS:
        for length in LENGTHS:
            got, _ = check_ranges(decisions(days, all_series, length, CHOOSE, shared_spread=spread))
            totals = [got[name] for name in got if name.startswith("Total")]
            enough[spread].append(min(total[0] for total in totals))
            rows.append([spread, length, *(f"{total[0]:.0f} %" for total in totals), totals[0][3]])
    out.append(table(["Shared spread", "Days", "Cash tied up within", "Days without stock within", "Decisions"], rows))
    spread = next((s for s in SPREADS if min(enough[s]) >= 80), SPREADS[-1])
    out.append(f"**Chosen: {spread}.** With it:\n")
    rows, rare = [], []
    for name, window in windows.items():
        for length in LENGTHS:
            got, rarely_sold = check_ranges(decisions(days, all_series, length, window, shared_spread=spread))
            rare += rarely_sold
            for what, (within, below, above, count) in got.items():
                rows.append([name, length, what, f"{within:.0f} %", f"{below:.0f} %", f"{above:.0f} %", count])
    out.append(table(["Periods", "Days", "Figure", "Within", "Below", "Above", "Count"], rows))

    out.append("## 3. Proposal\n")
    out.append("Shares are of the demand at cost. No budget limit in the first table.\n")
    rows, lost = [], defaultdict(list)
    for name, window in windows.items():
        for length in LENGTHS:
            cases = list(decisions(days, all_series, length, window, shared_spread=spread))
            plans = {"buy nothing": lambda case: {}, "repeat the last period": lambda case: case.last_period}
            for chance in CHANCES:
                options = {"min_chance": chance, "shared_spread": spread}
                plans[f"chance of {chance:.0%}"] = lambda case, o=options: proposed(case, **o)
            for plan, make in plans.items():
                got = score(cases, make)
                rows.append([name, length, plan, f"{got[0]:.1f}", *(f"{value:.0f} %" for value in got[1:]), len(cases)])
                if window is CHOOSE:
                    lost[plan].append(got[1])
    figures = ["Days without stock per product", "Demand lost", "Bought", "Left at the end", "Decisions"]
    out.append(table(["Periods", "Days", "Plan", *figures], rows))
    trader = lost["repeat the last period"]
    good = [c for c in CHANCES if all(a <= b for a, b in zip(lost[f"chance of {c:.0%}"], trader))]
    chance = good[0] if good else CHANCES[-1]
    out.append(f"**Chosen: {chance:.0%}.**\n")

    out.append("The same money for both, as a share of what the trader needs to repeat the last period:\n")
    rows = []
    for name, window in windows.items():
        for length in LENGTHS:
            cases = list(decisions(days, all_series, length, window, shared_spread=spread))
            for share in (Decimal(1), Decimal("0.5")):
                options = {"min_chance": chance, "shared_spread": spread}
                for plan, make in {
                    "repeat the last period": lambda case, s=share: last_period_cut(case, s),
                    "proposal": lambda case, s=share, o=options: proposed(case, cost_of_last_period(case, s), **o),
                }.items():
                    got = score(cases, make)
                    shown = f"{got[0]:.1f}", *(f"{value:.0f} %" for value in got[1:])
                    rows.append([name, length, f"{share:.0%}", plan, *shown, len(cases)])
    out.append(table(["Periods", "Days", "Money", "Plan", *figures], rows))
    out.append(f"Lines with the reason `rarely_sold` (nothing proposed, empty shelf): {sum(rare)} of {len(rare)}.\n")

    chosen = {"SHARED_SPREAD": (spread, SHARED_SPREAD), "MIN_CHANCE": (chance, MIN_CHANCE)}
    for name, (found, used) in chosen.items():
        print(f"{name}: backtest {found}, engine {used}", "" if found == used else "  <-- DIFFERENT")
    target = Path(__file__).with_name("RESULTS.md")
    title = "# Backtest of the purchase-decision engine\n\nWritten by `run.py`; do not edit.\n\n"
    target.write_text(title + "\n".join(out).rstrip() + "\n")
    print(f"{target} written in {time.time() - began:.0f} s")


if __name__ == "__main__":
    main()
