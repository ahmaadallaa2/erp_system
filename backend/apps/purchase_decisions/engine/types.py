"""What goes into the engine and what comes out. Money and quantities are Decimals with two decimals."""

import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")

# Chosen by the backtest (ADR-0006, backtest/RESULTS.md).
MIN_CHANCE = 0.30  # a unit is proposed when it is at least this likely to be sold in the period
SHARED_SPREAD = 0.2  # how far the demand of all products together moves away from the past half year


def rounded(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Day:
    """One day of one product in one warehouse."""

    sold: Decimal  # on posted sales invoices; a transfer is not a sale
    stock_at_end: Decimal


@dataclass(frozen=True)
class Item:
    """A product to consider. `history` has every day from its first stock movement to yesterday, oldest first."""

    key: str
    history: Sequence[Day]
    stock_now: Decimal
    unit_cost: Decimal
    lead_time_days: int
    minimum_order: Decimal | None = None
    owner_forecast: Decimal | None = None  # demand in the period, when the owner changed it


@dataclass(frozen=True)
class Request:
    items: Sequence[Item]
    budget: Decimal
    today: date
    start_date: date
    end_date: date
    seed: int
    min_chance: float = MIN_CHANCE
    shared_spread: float = SHARED_SPREAD

    def __post_init__(self):
        def refuse_if(wrong, message):
            if wrong:
                raise ValueError(message)

        refuse_if(self.budget <= 0, "The budget must be above zero.")
        refuse_if(self.start_date < self.today, "The period starts in the past.")
        refuse_if(self.end_date < self.start_date, "The period ends before it starts.")
        refuse_if(len({item.key for item in self.items}) != len(self.items), "A product is there twice.")
        for item in self.items:
            refuse_if(item.unit_cost <= 0, f"{item.key} has no cost.")
            refuse_if(item.stock_now < 0, f"{item.key} has a negative stock.")
            refuse_if(item.lead_time_days < 0, f"{item.key} has a negative lead time.")
            refuse_if((item.minimum_order or 0) < 0, f"{item.key} has a negative minimum order.")
            refuse_if((item.owner_forecast or 0) < 0, f"{item.key} has a negative forecast.")

    @property
    def first(self) -> int:
        """The first day of the period, counted from today."""
        return (self.start_date - self.today).days

    @property
    def end(self) -> int:
        """The day after the period, counted from today."""
        return (self.end_date - self.today).days + 1

    def arrival(self, item: Item) -> int:
        """The order is placed on the first day of the period."""
        return self.first + item.lead_time_days


@dataclass(frozen=True)
class Range:
    """The 10th, 50th and 90th percentile of the paths, each one the value of a real path."""

    low: Decimal
    expected: Decimal
    high: Decimal

    @classmethod
    def of(cls, values: Iterable[float]) -> "Range":
        ordered = sorted(values)
        return cls(*(rounded(ordered[math.ceil(len(ordered) * percent / 100) - 1]) for percent in (10, 50, 90)))


RANGE_PERCENT = 80  # between the 10th and the 90th percentile
