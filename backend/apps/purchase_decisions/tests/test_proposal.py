from decimal import Decimal
from itertools import product as every_pair
from unittest import TestCase

from apps.purchase_decisions.engine.demand import demand_paths, period_totals
from apps.purchase_decisions.engine.proposal import propose
from apps.purchase_decisions.engine.stock import shortage
from apps.purchase_decisions.engine.types import Range

from .build import days, item, request, steady


def line(it, **options):
    return propose(request(it, **options)).lines[0]


class QuantityTests(TestCase):
    def test_a_unit_is_bought_when_it_is_likely_enough_to_be_sold(self):
        it = item(history=steady(every=5, size=3), stock=4, lead=6)
        req = request(it)
        needs = [shortage(path, 4, 6) for path in demand_paths(req, it)]
        quantity = propose(req).lines[0].quantity
        self.assertGreaterEqual(sum(need >= quantity for need in needs), 300)
        self.assertLess(sum(need >= quantity + 1 for need in needs), 300)

    def test_the_quantity_covers_the_expected_demand_that_the_stock_does_not(self):
        got = line(item(history=steady(), stock=0))
        self.assertGreaterEqual(got.quantity, got.forecast.expected)
        self.assertEqual(got.reasons, ("covers_forecast",))

    def test_a_slow_product_can_be_proposed_when_its_middle_path_has_no_sale(self):
        got = line(item(history=steady(every=60, size=1)))
        self.assertEqual(got.forecast.expected, 0)
        self.assertEqual(got.quantity, 1)

    def test_quantities_are_whole_units(self):
        got = line(item(history=steady(size="2.5"), stock="0.30"))
        self.assertEqual(got.quantity, got.quantity.to_integral_value())
        self.assertGreater(got.quantity, 0)


class ReasonTests(TestCase):
    def test_enough_stock(self):
        got = line(item(stock=500))
        self.assertEqual((got.quantity, got.total, got.reasons), (0, 0, ("enough_stock",)))

    def test_arrives_too_late(self):
        self.assertEqual(line(item(lead=28)).reasons, ("arrives_too_late",))
        self.assertEqual(line(item(lead=28)).quantity, 0)
        self.assertGreater(line(item(history=days(*[5] * 182), lead=27)).quantity, 0)

    def test_minimum_order(self):
        got = line(item(minimum="19.5"))
        self.assertEqual((got.quantity, got.reasons), (20, ("covers_forecast", "minimum_order")))
        self.assertEqual(line(item(minimum=1)).reasons, ("covers_forecast",))
        # More than the minimum was wanted anyway, so nothing was raised.
        self.assertEqual(line(item(minimum=3)), line(item()))
        self.assertEqual(line(item(minimum=0)).reasons, ("covers_forecast",))
        self.assertEqual(line(item(minimum=20, stock=500)).reasons, ("enough_stock",))

    def test_a_minimum_order_that_would_mostly_stay_on_the_shelf_is_not_proposed(self):
        """All of it or nothing: its units must be as likely to be sold, on average, as any unit that is bought."""
        it = item(stock=1)
        req = request(it)
        needs = [shortage(path, 1, 0) for path in demand_paths(req, it)]

        def chance(units):
            return sum(min(need, units) for need in needs) / units / len(needs)

        largest = max(units for units in range(1, 100) if chance(units) >= 0.3)
        self.assertEqual(line(item(stock=1, minimum=largest)).quantity, largest)
        got = line(item(stock=1, minimum=largest + 1))
        self.assertEqual((got.quantity, got.total, got.reasons), (0, 0, ("minimum_too_large",)))

    def test_little_history_is_said_beside_the_reason_of_the_quantity(self):
        self.assertEqual(line(item(history=steady(length=40))).reasons, ("covers_forecast", "little_history"))

    def test_an_empty_shelf_is_never_called_enough_stock(self):
        got = line(item(history=days(*[0] * 182), stock=0))
        self.assertEqual((got.quantity, got.reasons), (0, ("rarely_sold",)))
        self.assertEqual(line(item(history=(), stock=0)).reasons, ("rarely_sold", "little_history"))


class BudgetTests(TestCase):
    def test_the_budget_is_never_exceeded(self):
        items = [item(str(n), steady(every=n + 2, size=n), cost=f"{7 * n}.37", lead=n) for n in range(1, 9)]
        for budget in ("1.00", "50.00", "333.33", "1000.00", "100000.00"):
            got = propose(request(*items, budget=budget))
            self.assertLessEqual(got.budget_used, Decimal(budget))
            self.assertEqual(got.budget_used + got.budget_left, Decimal(budget))
            self.assertEqual(got.budget_used, sum(row.total for row in got.lines))
            for row, it in zip(got.lines, items):
                self.assertEqual(row.total, row.quantity * it.unit_cost)

    def test_a_reduced_quantity_says_so(self):
        full = line(item())
        got = line(item(), budget="30.00")
        self.assertEqual((got.quantity, got.reasons), (3, ("budget_limited",)))
        self.assertGreater(full.quantity, 3)

    def test_a_minimum_order_that_does_not_fit_is_left_out(self):
        got = line(item(minimum=20), budget="199.99")
        self.assertEqual((got.quantity, got.reasons), (0, ("budget_limited",)))

    def test_money_goes_first_to_what_is_most_likely_to_be_sold(self):
        often, seldom = item("often", steady(every=2)), item("seldom", steady(every=60))
        got = propose(request(seldom, often, budget="50.00"))
        self.assertEqual([row.quantity for row in got.lines], [0, 5])

    def test_money_left_by_an_expensive_product_goes_to_a_cheap_one(self):
        dear, cheap = item("dear", steady(every=2), cost="100.00"), item("cheap", steady(every=9), cost="1.00")
        got = propose(request(dear, cheap, budget="103.00"))
        self.assertEqual([row.quantity for row in got.lines], [1, 3])

    def test_no_other_split_of_the_budget_sells_much_more(self):
        """Compared with every possible split: at most one unit that did not fit is missing."""
        items = [item("a", steady(every=6), cost="7.00"), item("b", steady(every=9, size=1), cost="5.00", stock=1)]
        for budget in (20, 41, 60, 83):
            req = request(*items, budget=f"{budget}.00", min_chance=0.001)
            needs = [[shortage(path, float(it.stock_now), 0) for path in demand_paths(req, it)] for it in items]

            def sold_at_cost(split):
                return sum(
                    cost * sum(min(need, quantity) for need in of_item) / 1000
                    for quantity, cost, of_item in zip(split, (7, 5), needs)
                )

            splits = [s for s in every_pair(range(13), range(17)) if 7 * s[0] + 5 * s[1] <= budget]
            got = sold_at_cost([int(row.quantity) for row in propose(req).lines])
            self.assertGreaterEqual(got, max(map(sold_at_cost, splits)) - 7)


class OwnerForecastTests(TestCase):
    def test_both_forecasts_are_there(self):
        system = line(item())
        got = line(item(owner=40))
        self.assertEqual((system.forecast_source, got.forecast_source), ("system", "owner"))
        self.assertEqual(got.forecast.expected, 40)
        self.assertEqual(got.system_forecast, system.system_forecast)
        self.assertEqual(system.system_forecast, system.forecast.expected)
        self.assertGreater(got.quantity, system.quantity)

    def test_the_forecast_is_for_the_period_only(self):
        it = item(history=days(*[10] * 182))
        req = request(it, starts_in=20, length=7)
        self.assertEqual(propose(req).lines[0].forecast, Range.of(period_totals(req, demand_paths(req, it))))
        self.assertLess(propose(req).lines[0].forecast.high, 150)


class RepeatTests(TestCase):
    def test_the_same_request_gives_the_same_proposal(self):
        items = [item("a", steady(every=5), minimum=4), item("b", steady(every=11), owner=9)]
        self.assertEqual(propose(request(*items, budget="77.00")), propose(request(*items, budget="77.00")))
