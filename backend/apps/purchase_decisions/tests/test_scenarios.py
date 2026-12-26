from decimal import Decimal
from unittest import TestCase

from apps.purchase_decisions.engine.demand import demand_paths
from apps.purchase_decisions.engine.scenarios import simulate
from apps.purchase_decisions.engine.stock import replay
from apps.purchase_decisions.engine.types import Range

from .build import days, item, request, steady

ZERO = Range(*[Decimal("0.00")] * 3)


class ScenarioTests(TestCase):
    def test_nothing_is_bought_and_nothing_is_there(self):
        got = simulate(request(item(history=days(*[0] * 182))), {"nothing": {}})["nothing"]
        self.assertEqual(got.days_out_of_stock, Range(*[Decimal("28.00")] * 3))
        self.assertEqual((got.stock_left, got.cash_tied_up), (ZERO, ZERO))

    def test_stock_without_demand_stays(self):
        it = item("a", days(*[0] * 182), stock=4, cost="2.50")
        got = simulate(request(it), {"own": {"a": Decimal("6")}})["own"]
        self.assertEqual(got.stock_left.expected, 10)
        self.assertEqual(got.cash_tied_up.expected, 25)
        self.assertEqual(got.lines[0].quantity, 6)

    def test_buying_more_never_adds_days_without_stock(self):
        req = request(item("a", steady(), lead=5), item("b", steady(every=3), lead=9))
        got = simulate(req, {str(n): {"a": Decimal(n), "b": Decimal(n)} for n in (0, 5, 20)})
        for few, many in (("0", "5"), ("5", "20")):
            for end in ("low", "expected", "high"):
                less, more = getattr(got[few], "days_out_of_stock"), getattr(got[many], "days_out_of_stock")
                self.assertGreaterEqual(getattr(less, end), getattr(more, end))
                self.assertLessEqual(getattr(got[few].stock_left, end), getattr(got[many].stock_left, end))

    def test_a_total_is_added_up_in_each_path_before_its_percentiles(self):
        items = [item(str(n), steady(every=4 + n), stock=n, cost=f"{n}.10", lead=n) for n in range(1, 7)]
        req = request(*items)
        plan = {it.key: Decimal(5) for it in items}
        got = simulate(req, {"own": plan})["own"]
        results = [
            [replay(path, float(it.stock_now), 5.0, req.arrival(it), 0, 28) for path in demand_paths(req, it)]
            for it in items
        ]
        by_path = list(zip(*results))
        self.assertEqual(got.days_out_of_stock, Range.of(sum(out for out, _ in path) for path in by_path))
        self.assertEqual(got.stock_left, Range.of(sum(left for _, left in path) for path in by_path))
        self.assertEqual(
            got.cash_tied_up,
            Range.of(sum(left * float(it.unit_cost) for (_, left), it in zip(path, items)) for path in by_path),
        )
        # Added up percentiles would claim a much wider range.
        self.assertLess(got.stock_left.high, sum(row.stock_left.high for row in got.lines))

    def test_a_quantity_for_an_unknown_product_is_refused(self):
        with self.assertRaises(ValueError):
            simulate(request(item("a")), {"own": {"b": Decimal(1)}})

    def test_all_scenarios_see_the_same_demand(self):
        req = request(item("a"))
        together = simulate(req, {"own": {"a": Decimal(3)}, "nothing": {}})
        self.assertEqual(together["own"], simulate(req, {"own": {"a": Decimal(3)}})["own"])
