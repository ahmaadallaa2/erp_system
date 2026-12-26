import re
from decimal import Decimal
from pathlib import Path
from unittest import TestCase

from apps.purchase_decisions import backtest
from apps.purchase_decisions.backtest.methods import METHODS, croston_sba, mean_8_weeks, tsb
from apps.purchase_decisions.backtest.run import Case, inside, last_period_cut
from apps.purchase_decisions.engine.types import MIN_CHANCE, SHARED_SPREAD, Range

from .build import item, request


class MethodTests(TestCase):
    def test_without_a_sale_every_method_says_zero(self):
        for name, method in METHODS.items():
            self.assertEqual(method([0.0] * 182), 0, name)

    def test_a_steady_product_keeps_its_mean(self):
        weekly = ([0.0] * 6 + [7.0]) * 26
        self.assertAlmostEqual(mean_8_weeks(weekly), 1)
        self.assertAlmostEqual(croston_sba(weekly), 0.95)  # the correction for alpha = 0.1
        self.assertAlmostEqual(tsb(weekly), 1, delta=0.15)

    def test_a_product_that_stopped_selling_fades_out_with_tsb_only(self):
        stopped = [7.0] * 91 + [0.0] * 91
        self.assertLess(tsb(stopped), 1.5)
        self.assertGreater(croston_sba(stopped), 5)


class ComparisonTests(TestCase):
    def test_the_trader_with_less_money_spends_what_he_has(self):
        case = Case(request(item("a", cost="10.00"), item("b", cost="3.00")), {}, {"a": Decimal(3), "b": Decimal(5)})
        self.assertEqual(last_period_cut(case, Decimal(1)), case.last_period)
        # Half is 1.5 and 2.5 units for 22.50. Rounding down leaves 6.50: enough for one more b, not for one more a.
        self.assertEqual(last_period_cut(case, Decimal("0.5")), {"a": 1, "b": 3})

    def test_position_in_a_range(self):
        expected = Range(Decimal(2), Decimal(3), Decimal(5))
        self.assertEqual([inside(expected, value) for value in (1, 2, 5, 6)], [-1, 0, 0, 1])


class ResultTests(TestCase):
    def test_the_engine_uses_what_the_backtest_chose(self):
        report = Path(backtest.__file__).with_name("RESULTS.md").read_text()
        chosen = re.findall(r"\*\*Chosen: (.+?)\.\*\*", report)
        self.assertEqual(chosen, ["mean of 26 weeks", str(SHARED_SPREAD), f"{MIN_CHANCE:.0%}"])
