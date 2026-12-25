"""Landed-cost feasibility of a purchase invoice (spec §8.6, finding F-05).

`PurchaseService.post_invoice` spreads shipping and clearance over the lines
(the last line takes the rounding remainder), divides by the quantity, rounds
to two decimals and refuses the invoice when the stock value no longer equals
the total. The lines come from `invoice.items`, ordered by their UUID primary
key, so the order is random between two runs. An invoice with extras is
therefore accepted only if every order of its lines gives the same unit costs
and passes the check: otherwise the average cost, COGS and the ledger would
differ between two generations with the same seed (new finding F-18).

Since 2026-12-25 the ERP no longer refuses such invoices: it allocates in a
stable order and books the rounding difference to account 5003. The planner
keeps this rule unchanged, so wethaq-syn-v1 is generated exactly as before and
has no rounding difference. The arithmetic below still mirrors
`_allocated_unit_costs`, which did not change.
"""

from decimal import ROUND_HALF_UP, Decimal
from itertools import permutations

CENT = Decimal("0.01")
MAX_LINES_WITH_EXTRAS = 4


def allocated_unit_costs(lines, total: Decimal):
    """Same arithmetic as PurchaseService._allocated_unit_costs; lines = [(qty, unit_price), ...]."""
    line_totals = [(q * p).quantize(CENT, rounding=ROUND_HALF_UP) for q, p in lines]
    line_sum = sum(line_totals, Decimal("0.00"))
    extra = total - line_sum
    if extra <= 0 or line_sum <= 0:
        return [p for _, p in lines]
    costs, allocated = [], Decimal("0.00")
    for index, ((qty, _), lt) in enumerate(zip(lines, line_totals)):
        if index == len(lines) - 1:
            item_extra = extra - allocated
        else:
            item_extra = (extra * lt / line_sum).quantize(CENT, rounding=ROUND_HALF_UP)
            allocated += item_extra
        costs.append(((lt + item_extra) / qty).quantize(CENT, rounding=ROUND_HALF_UP))
    return costs


def stock_value(lines, costs) -> Decimal:
    return sum((q * c for (q, _), c in zip(lines, costs)), Decimal("0.00")).quantize(CENT, rounding=ROUND_HALF_UP)


def is_order_independent(lines, total: Decimal) -> bool:
    """True if every order of `lines` gives the same unit costs and the exact total."""
    if len(lines) > MAX_LINES_WITH_EXTRAS:
        return False
    reference = None
    for order in permutations(range(len(lines))):
        ordered = [lines[i] for i in order]
        costs = allocated_unit_costs(ordered, total)
        if stock_value(ordered, costs) != total:
            return False
        by_line = tuple(costs[order.index(i)] for i in range(len(lines)))
        if reference is None:
            reference = by_line
        elif by_line != reference:
            return False
    return True


def feasible_extras(lines, shipping: Decimal, clearance: Decimal, tries: int = 50):
    """Return (shipping, clearance) adjusted by +0.01 steps until feasible, or (0, 0)."""
    line_sum = sum(((q * p).quantize(CENT, rounding=ROUND_HALF_UP) for q, p in lines), Decimal("0.00"))
    for step in range(tries):
        candidate = shipping + CENT * step
        if is_order_independent(lines, line_sum + candidate + clearance):
            return candidate, clearance
    return Decimal("0.00"), Decimal("0.00")
