"""What happens to the stock of one product in one path. A sale without stock is lost, as in the ERP."""

from bisect import bisect_left

from .demand import Path


def replay(sales: Path, stock: float, quantity: float, arrival: int, first: int, end: int) -> tuple[int, float]:
    """Days of the period that end with no stock, and the stock left after it.

    An order arrives in the morning, before the sales of its day. After the end of the period it changes nothing.
    """
    if arrival < end:
        at = bisect_left(sales, (arrival,))
        sales = [*sales[:at], (arrival, -quantity), *sales[at:]]
    days_out, since = 0, first  # the stock has not changed since that day
    for day, taken in sales:
        if day > since:
            if stock <= 0:
                days_out += day - since
            since = day
        stock -= taken
        if stock < 0.005:  # less than the ERP can store
            stock = 0
    return days_out + (end - since if stock <= 0 else 0), stock


def shortage(sales: Path, stock: float, arrival: int) -> float:
    """The demand from the arrival on that the stock of today cannot cover."""
    before = sum(units for day, units in sales if day < arrival)
    after = sum(units for day, units in sales if day >= arrival)
    return round(max(0, after - max(0, stock - before)), 2)
