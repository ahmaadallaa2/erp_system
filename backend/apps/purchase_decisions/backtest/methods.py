"""The forecast methods that were compared. Each one gives the demand of a day from the counted days of 26 weeks.

Only the first is in the engine. The others are here so that the comparison can be repeated.
"""

from collections.abc import Sequence


def mean_26_weeks(sold: Sequence[float]) -> float:
    return sum(sold) / len(sold)


def mean_8_weeks(sold: Sequence[float]) -> float:
    return mean_26_weeks(sold[-56:])


def croston_sba(sold: Sequence[float], alpha: float = 0.1) -> float:
    """Croston's method with the correction of Syntetos and Boylan: smooths the size of a sale and the days between."""
    sales = [(day, units) for day, units in enumerate(sold) if units > 0]
    if not sales:
        return 0.0
    size = sum(units for _, units in sales) / len(sales)
    gap = len(sold) / len(sales)
    previous = -1
    for day, units in sales:
        size += alpha * (units - size)
        gap += alpha * (day - previous - gap)
        previous = day
    return (1 - alpha / 2) * size / gap


def tsb(sold: Sequence[float], alpha: float = 0.1, beta: float = 0.02) -> float:
    """Teunter, Syntetos and Babai: smooths the size of a sale and the chance of one, so a dying product fades out."""
    sales = [units for units in sold if units > 0]
    if not sales:
        return 0.0
    size, chance = sum(sales) / len(sales), len(sales) / len(sold)
    for units in sold:
        if units > 0:
            size += alpha * (units - size)
        chance += beta * ((units > 0) - chance)
    return size * chance


# From the simplest to the least simple.
METHODS = {
    "mean of 26 weeks": mean_26_weeks,
    "mean of 8 weeks": mean_8_weeks,
    "Croston (SBA)": croston_sba,
    "TSB": tsb,
}
