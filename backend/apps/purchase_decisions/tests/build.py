"""Small builders, so that a test shows only what matters to it."""

from datetime import date, timedelta
from decimal import Decimal

from apps.purchase_decisions.engine.types import Day, Item, Request

TODAY = date(2026, 11, 15)


def days(*sold, stock=10):
    return tuple(Day(sold=Decimal(str(q)), stock_at_end=Decimal(str(stock))) for q in sold)


def steady(every=7, size=2, length=182):
    """One sale of `size` units every `every` days."""
    return days(*[size if i % every == 0 else 0 for i in range(length)])


def item(key="a", history=None, stock=0, cost="10.00", lead=0, minimum=None, owner=None):
    return Item(
        key=key,
        history=steady() if history is None else history,
        stock_now=Decimal(str(stock)),
        unit_cost=Decimal(cost),
        lead_time_days=lead,
        minimum_order=None if minimum is None else Decimal(str(minimum)),
        owner_forecast=None if owner is None else Decimal(str(owner)),
    )


def request(*items, budget="1000000.00", length=28, starts_in=0, seed=7, **more):
    start = TODAY + timedelta(days=starts_in)
    return Request(
        items=items or (item(),),
        budget=Decimal(budget),
        today=TODAY,
        start_date=start,
        end_date=start + timedelta(days=length - 1),
        seed=seed,
        **more,
    )
