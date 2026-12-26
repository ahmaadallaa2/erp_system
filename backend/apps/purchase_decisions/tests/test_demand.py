from datetime import timedelta
from decimal import Decimal
from unittest import TestCase

from apps.purchase_decisions.engine.demand import (
    PATHS,
    counted_days,
    demand_paths,
    has_little_history,
    period_totals,
    seed_for,
)
from apps.purchase_decisions.engine.types import Range

from .build import TODAY, days, item, request, steady


class HistoryTests(TestCase):
    def test_a_day_without_stock_and_without_a_sale_says_nothing_about_demand(self):
        history = days(0, 0, 3) + days(0, 0, stock=0)
        self.assertEqual(len(counted_days(history)), 3)

    def test_the_day_that_sold_the_last_unit_counts(self):
        history = days(0, 0) + days(5, stock=0)
        self.assertEqual([d.sold for d in counted_days(history)], [0, 0, 5])

    def test_only_the_last_26_weeks_are_read(self):
        history = days(*[9] * 100) + days(*[0] * 182)
        self.assertEqual(sum(d.sold for d in counted_days(history)), 0)
        self.assertEqual(len(counted_days(history)), 182)

    def test_little_history_is_fewer_than_8_weeks_of_counted_days(self):
        self.assertTrue(has_little_history(steady(length=55)))
        self.assertFalse(has_little_history(steady(length=56)))
        self.assertTrue(has_little_history(steady(length=55) + days(*[0] * 100, stock=0)))


class PathTests(TestCase):
    def totals(self, it, **options):
        req = request(it, **options)
        return period_totals(req, demand_paths(req, it))

    def test_the_average_path_is_the_mean_of_the_history(self):
        totals = self.totals(item(history=steady(every=7, size=2)))  # 2 units a week, 4 weeks
        self.assertEqual(len(totals), PATHS)
        self.assertAlmostEqual(sum(totals) / PATHS, 8, delta=0.6)

    def test_days_without_stock_do_not_lower_the_forecast(self):
        full = self.totals(item(history=steady(length=91)))
        gaps = self.totals(item(history=steady(length=91) + days(*[0] * 91, stock=0)))
        self.assertEqual(full, gaps)

    def test_a_product_that_sells_every_day_keeps_its_average(self):
        """The shared level must also raise demand where a sale already happens every day."""
        totals = self.totals(item(history=days(*[10] * 182)))
        self.assertAlmostEqual(sum(totals) / PATHS / 280, 1, delta=0.03)
        self.assertGreater(max(totals), 280)

    def test_no_sale_in_the_history_means_no_demand(self):
        self.assertEqual(set(self.totals(item(history=days(*[0] * 182)))), {0})
        self.assertEqual(set(self.totals(item(history=()))), {0})

    def test_the_days_before_the_period_are_not_in_its_total(self):
        it = item(history=days(*[10] * 182))
        req = request(it, starts_in=10, length=5)
        paths = demand_paths(req, it)
        self.assertEqual(max(day for path in paths for day, _ in path), 14)
        self.assertAlmostEqual(sum(period_totals(req, paths)) / PATHS / 50, 1, delta=0.03)


class RepeatTests(TestCase):
    def test_same_input_and_seed_give_the_same_paths(self):
        it = item()
        self.assertEqual(demand_paths(request(it, seed=3), it), demand_paths(request(it, seed=3), it))
        self.assertNotEqual(demand_paths(request(it, seed=3), it), demand_paths(request(it, seed=4), it))

    def test_other_products_do_not_change_the_paths_of_a_product(self):
        a, b = item("a"), item("b")
        self.assertEqual(demand_paths(request(a), a), demand_paths(request(b, a), a))
        self.assertNotEqual(demand_paths(request(a, b), a), demand_paths(request(a, b), b))

    def test_the_seed_comes_from_the_decision_and_the_revision(self):
        self.assertEqual(seed_for("d1", 1), 8194464560185797863)
        self.assertEqual(len({seed_for("d1", 1), seed_for("d1", 2), seed_for("d2", 1), seed_for("d11", 1)}), 4)


class OwnerForecastTests(TestCase):
    def range_for(self, history, owner, **options):
        it = item(history=history, owner=owner)
        req = request(it, **options)
        return Range.of(period_totals(req, demand_paths(req, it)))

    def test_the_owners_number_is_the_middle_of_the_range(self):
        for history in (steady(), days(*[0] * 182), (), days(*[10] * 182), steady(every=90, size=40)):
            for owner in ("0.50", "1", "12", "60", "5000"):
                for length in (1, 28, 90):
                    with self.subTest(owner=owner, length=length):
                        got = self.range_for(history, owner, length=length)
                        self.assertEqual(got.expected, Decimal(owner).quantize(Decimal("0.01")))
                        self.assertLessEqual(got.low, got.expected)
                        self.assertLessEqual(got.expected, got.high)

    def test_the_range_moves_with_the_number(self):
        small, large = self.range_for(steady(), "10"), self.range_for(steady(), "40")
        self.assertGreater(large.low, small.low)
        self.assertGreater(large.high, small.high)
        self.assertLess(small.low, small.high)

    def test_zero_means_no_demand(self):
        self.assertEqual(self.range_for(steady(), "0"), Range(*[Decimal("0.00")] * 3))


class RangeTests(TestCase):
    def test_low_expected_and_high_are_the_10th_50th_and_90th_percentile(self):
        got = Range.of(range(1000, 0, -1))
        self.assertEqual((got.low, got.expected, got.high), (100, 500, 900))


class RequestTests(TestCase):
    def test_wrong_input_is_refused(self):
        cases = {
            "cost": dict(items=(item(cost="0.00"),)),
            "budget": dict(budget="0.00"),
            "period": dict(length=0),
            "past": dict(starts_in=-1),
            "twice": dict(items=(item("a"), item("a"))),
            "stock": dict(items=(item(stock=-1),)),
            "lead": dict(items=(item(lead=-1),)),
        }
        for name, options in cases.items():
            with self.subTest(name), self.assertRaises(ValueError):
                request(*options.pop("items", ()), **options)

    def test_the_period_is_counted_in_days_from_today(self):
        req = request(starts_in=3, length=5)
        self.assertEqual((req.first, req.end), (3, 8))
        self.assertEqual(req.end_date, TODAY + timedelta(days=7))
