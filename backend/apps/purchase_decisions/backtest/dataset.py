"""Daily figures of `wethaq-syn-v1`, taken from the plan of the generator: no database is needed.

`seen` is what the ERP would show: posted sales that were not cancelled, and the stock at the end of each day.
`wanted` is the demand of the same company when no product ever runs out. It answers what an order that was never
placed would have sold. The generator draws demand from its stock, so the two are different draws of one process.
"""

import os
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

import django

from ..engine.types import Day

SEED = 20261115


@dataclass(frozen=True)
class Series:
    warehouse: str
    product: str
    unit_cost: Decimal
    first: int  # index of the day of the first stock movement
    seen: tuple[Day, ...]  # one entry for each day of the dataset
    wanted: tuple[int, ...]

    @property
    def key(self) -> str:
        return f"{self.warehouse}|{self.product}"


def load() -> tuple[list[date], list[Series]]:
    # The catalogue of the generator reads the role names from the ERP.
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    django.setup()
    from evaluation.synthetic.planner.engine import Planner

    catalogue, streams = _catalogue()
    plan = Planner(catalogue, streams).run()
    sold, moved = _movements(plan, {p.key for p in catalogue.products if p.product_type == "service"})
    wanted = _wanted(Planner(*_catalogue()))

    days = sorted(plan.days)
    costs = {p.key: p.cost_price for p in catalogue.products}
    series = []
    for (warehouse, product), changes in sorted(moved.items()):
        stock, seen = 0, []
        for day in days:
            stock += changes[day]
            seen.append(Day(Decimal(sold[warehouse, product][day]), Decimal(stock)))
        if plan.final_stock[warehouse, product] != stock:
            raise RuntimeError(f"The stock of {warehouse} {product} does not end where the plan says.")
        demand = tuple(wanted[warehouse, product][day] for day in days)
        first = next(index for index, day in enumerate(days) if changes[day])
        series.append(Series(warehouse, product, costs[product], first, tuple(seen), demand))
    return days, series


def _catalogue():
    from evaluation.synthetic.config import build_run_config
    from evaluation.synthetic.masterdata.catalog import build_catalog
    from evaluation.synthetic.rng import RandomStreams

    streams = RandomStreams(SEED)
    return build_catalog(build_run_config(seed=SEED, profile_name="full", dataset_id="backtest"), streams), streams


def _movements(plan, services):
    sold = defaultdict(lambda: defaultdict(int))
    moved = defaultdict(lambda: defaultdict(int))
    for day, documents in plan.days.items():
        for purchase in documents.purchases:
            for line in purchase.lines if purchase.status == "posted" else ():
                moved[purchase.warehouse, line.product][day] += int(line.quantity)
        for transfer in documents.transfers:
            for line in transfer.lines:
                moved[transfer.source, line.product][day] -= int(line.quantity)
                moved[transfer.destination, line.product][day] += int(line.quantity)
        for sale in documents.sales:
            for line in sale.lines if sale.status == "posted" else ():
                if line.product in services:
                    continue
                moved[sale.warehouse, line.product][day] -= int(line.quantity)
                if sale.cancel_on:
                    moved[sale.warehouse, line.product][sale.cancel_on] += int(line.quantity)
                else:
                    sold[sale.warehouse, line.product][day] += int(line.quantity)
    return sold, moved


class _Endless(dict):
    """A stock that never runs out."""

    def __missing__(self, key):
        return 10**9

    def __setitem__(self, key, value):
        pass


def _wanted(planner):
    planner.stock = _Endless()
    planner._pick_special_products()
    services = {p.key for p in planner.md.products if p.product_type == "service"}
    wanted = defaultdict(lambda: defaultdict(int))
    for day, documents in planner.days.items():
        planner._sales(day, documents)
        for sale in documents.sales:
            for line in sale.lines if sale.status == "posted" and not sale.cancel_on else ():
                if line.product not in services:
                    wanted[sale.warehouse, line.product][day] += int(line.quantity)
    return wanted
