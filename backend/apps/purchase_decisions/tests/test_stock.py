import random
from unittest import TestCase

from apps.purchase_decisions.engine.stock import replay, shortage


def replay_day_by_day(sales, stock, quantity, arrival, first, end):
    """The slow and obvious version."""
    wanted, out = dict(sales), 0
    for day in range(end):
        if day == arrival:
            stock += quantity
        stock = max(0, stock - wanted.get(day, 0))
        if day >= first and stock == 0:
            out += 1
    return out, stock


class ReplayTests(TestCase):
    def test_an_order_arrives_in_the_morning_of_its_day(self):
        # 5 units, all sold on day 1; 10 more arrive on day 4, 3 of them are sold that day.
        self.assertEqual(replay([(1, 5), (4, 3)], 5, 10, arrival=4, first=0, end=7), (3, 7))

    def test_a_sale_without_stock_is_lost(self):
        self.assertEqual(replay([(0, 9), (3, 1)], 5, 4, arrival=2, first=0, end=5), (2, 3))

    def test_an_order_that_arrives_after_the_period_changes_nothing(self):
        self.assertEqual(replay([(0, 5)], 5, 10, arrival=5, first=0, end=5), (5, 0))

    def test_days_before_the_period_are_not_counted(self):
        self.assertEqual(replay([], 0, 0, arrival=2, first=2, end=5), (3, 0))

    def test_it_agrees_with_the_day_by_day_version(self):
        rng = random.Random(1)
        for _ in range(3000):
            end = rng.randint(1, 20)
            first = rng.randrange(end)
            sales = [(day, rng.randint(1, 6)) for day in range(end) if rng.random() < 0.4]
            case = (sales, rng.randint(0, 12), rng.randint(0, 12), first + rng.randint(0, 12), first, end)
            self.assertEqual(replay(*case), replay_day_by_day(*case), case)


class ShortageTests(TestCase):
    def test_binary_fractions_do_not_add_a_unit(self):
        # Without rounding this is 1.0000000000000002, and the proposal would buy 2 units.
        self.assertEqual(shortage([(0, 1.1), (1, 1.1)], 1.2, 1), 1)

    def test_it_is_the_smallest_order_that_loses_no_sale_after_it_arrives(self):
        rng = random.Random(2)
        for _ in range(2000):
            end = rng.randint(2, 15)
            arrival, stock = rng.randrange(end), rng.randint(0, 10)
            sales = [(day, rng.randint(1, 5)) for day in range(end) if rng.random() < 0.5]

            def lost(quantity):
                left, missed = stock, 0
                for day in range(end):
                    left += quantity if day == arrival else 0
                    want = dict(sales).get(day, 0)
                    missed += max(0, want - left) if day >= arrival else 0
                    left = max(0, left - want)
                return missed

            need = shortage(sales, stock, arrival)
            self.assertEqual(lost(need), 0)
            if need:
                self.assertGreater(lost(need - 1), 0)
