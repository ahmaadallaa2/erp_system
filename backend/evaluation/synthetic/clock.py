"""Simulated business clock (spec §12.3, finding F-03).

The posting services call `timezone.now()` for `posted_at` and `cancelled_at`,
and the cancellation services date the reversal stock transaction and journal
entry with `timezone.now().date()`. Django's `auto_now` / `auto_now_add` fields
call it too. Run outside a controlled clock, every one of those would carry the
real date of the generator run, outside the data window.

`simulated_clock()` patches `django.utils.timezone.now` for the duration of the
run. It returns the business date at 09:00 Asia/Riyadh plus one second for each
call, restarting at 09:00 when the executor moves to another date, so the
timestamps are deterministic as long as the sequence of calls is.

Model fields declared with `default=timezone.now` captured the real function at
import time and are not affected: the generator always passes document dates
explicitly.
"""

from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone as dt_timezone
from unittest import mock
from zoneinfo import ZoneInfo

from .config import TIMEZONE

BUSINESS_TZ = ZoneInfo(TIMEZONE)
DAY_START = time(9, 0)
# 15 hours of one-second ticks: the business day never runs past midnight.
MAX_TICKS_PER_DAY = 15 * 60 * 60


class ClockOverflow(RuntimeError):
    """More `now()` calls in one business day than the clock can represent."""


class SimulatedClock:
    def __init__(self, business_date: date):
        self.set_date(business_date)

    @property
    def business_date(self) -> date:
        return self._date

    def set_date(self, business_date: date) -> None:
        if not isinstance(business_date, date) or isinstance(business_date, datetime):
            raise TypeError("business_date must be a datetime.date")
        self._date = business_date
        self._ticks = 0

    def now(self) -> datetime:
        if self._ticks >= MAX_TICKS_PER_DAY:
            raise ClockOverflow(f"More than {MAX_TICKS_PER_DAY} clock reads on {self._date}.")
        local = datetime.combine(self._date, DAY_START, tzinfo=BUSINESS_TZ) + timedelta(seconds=self._ticks)
        self._ticks += 1
        # Django returns aware UTC datetimes from timezone.now() when USE_TZ is on.
        return local.astimezone(dt_timezone.utc)


@contextmanager
def simulated_clock(business_date: date):
    """Patch `django.utils.timezone.now` with a SimulatedClock and yield it."""
    clock = SimulatedClock(business_date)
    with mock.patch("django.utils.timezone.now", clock.now):
        yield clock
