import random
from collections import Counter, defaultdict
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

from django.test import SimpleTestCase

from apps.purchases.services.purchase_service import PurchaseService
from evaluation.synthetic.config import build_run_config
from evaluation.synthetic.masterdata.catalog import build_catalog
from evaluation.synthetic.planner import calendar as cal
from evaluation.synthetic.planner.checks import check_plan
from evaluation.synthetic.planner.engine import build_plan
from evaluation.synthetic.planner.landed_cost import allocated_unit_costs, is_order_independent, stock_value
from evaluation.synthetic.rng import RandomStreams

SEED = 20261115


def make(profile, seed=SEED):
    config = build_run_config(seed=seed, profile_name=profile, dataset_id="test-planner")
    streams = RandomStreams(seed)
    md = build_catalog(config, streams)
    return md, build_plan(md, streams)


class PlannerTestBase(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.md, cls.plan = make("full")
        cls.products = {p.key: p for p in cls.md.products}
        cls.partners = {p.key: p for p in cls.md.partners}
        cls.categories = {c.key: c for c in cls.md.categories}
        cls.posted = [s for s in cls.plan.all_sales() if s.status == "posted" and not s.cancel_on]

    def top(self, product_key):
        cat = self.categories[self.products[product_key].category]
        return self.categories[cat.parent].code if cat.parent else cat.code


class PlanValidityTests(PlannerTestBase):
    def test_the_independent_replay_finds_no_error(self):
        self.assertEqual(check_plan(self.md, self.plan), [])
        md, plan = make("ci")
        self.assertEqual(check_plan(md, plan), [])

    def test_same_seed_same_plan_hash(self):
        _, again = make("full")
        self.assertEqual(again.sha256(), self.plan.sha256())
        _, other = make("ci", seed=1)
        _, ci = make("ci")
        self.assertNotEqual(other.sha256(), ci.sha256())

    def test_the_replay_catches_broken_plans(self):
        md, plan = make("ci")
        day = next(d for d in plan.days.values() if d.sales and any(s.status == "posted" for s in d.sales))
        sale = next(s for s in day.sales if s.status == "posted")
        index = day.sales.index(sale)
        line = sale.lines[0]
        day.sales[index] = replace(sale, lines=(replace(line, quantity=line.quantity + 100000),) + sale.lines[1:])
        self.assertTrue(any("negative stock" in e for e in check_plan(md, plan)))

        md, plan = make("ci")
        day = next(d for d in plan.days.values() if d.outbound_payments)
        pay = day.outbound_payments[0]
        day.outbound_payments[0] = replace(pay, amount=pay.amount + Decimal("99999999"))
        self.assertTrue(any("bank" in e or "exceed" in e for e in check_plan(md, plan)))

    def test_nothing_after_fixed_today(self):
        self.assertEqual(max(self.plan.days), date(2026, 11, 15))
        self.assertTrue(all(s.date >= date(2023, 12, 1) for s in self.plan.all_sales()))


class VolumeAndShapeTests(PlannerTestBase):
    def test_volumes(self):
        counts = Counter(s.company for s in self.plan.all_sales())
        self.assertTrue(6900 <= counts["A"] <= 8300, counts)
        self.assertTrue(1900 <= counts["B"] <= 2350, counts)
        purchases = Counter(p.company for p in self.plan.all_purchases())
        self.assertTrue(1000 <= purchases["A"] <= 1450, purchases)
        self.assertTrue(400 <= purchases["B"] <= 650, purchases)
        months = {s.date.strftime("%Y-%m") for s in self.posted}
        self.assertGreaterEqual(len(months), 36)  # D10: 35 full months + the partial one

    def test_air_conditioning_peaks_in_summer(self):
        qty = defaultdict(Decimal)
        for s in self.posted:
            for line in s.lines:
                if s.company == "A" and self.top(line.product) == "AC":
                    qty["summer" if s.date.month in (6, 7) else "winter" if s.date.month in (12, 1, 2) else "other"] += line.quantity
        self.assertGreater(qty["summer"] / 2, 2 * qty["winter"] / 3)

    def test_fridays_are_quiet(self):
        per_weekday = Counter(s.date.weekday() for s in self.posted if s.company == "A")
        self.assertLess(per_weekday[cal.FRIDAY], per_weekday[cal.SUNDAY] * 0.5)

    def test_back_to_school_lifts_school_supplies(self):
        qty = defaultdict(Decimal)
        days = defaultdict(set)
        for s in self.posted:
            if s.company != "B":
                continue
            key = "school" if cal.back_to_school(s.date) else "rest"
            days[key].add(s.date)
            for line in s.lines:
                if self.top(line.product) == "SCH":
                    qty[key] += line.quantity
        self.assertGreater(qty["school"] / len(days["school"]), Decimal("1.2") * qty["rest"] / len(days["rest"]))

    def test_customer_revenue_is_concentrated(self):
        revenue = defaultdict(Decimal)
        for s in self.posted:
            if s.company == "A" and "cash_customer" not in self.partners[s.customer].tags:
                revenue[s.customer] += s.total
        ranked = sorted(revenue.values(), reverse=True)
        top = sum(ranked[: len(ranked) // 5]) / sum(ranked)
        self.assertTrue(0.5 <= top <= 0.9, top)

    def test_no_sales_in_dammam_before_it_opens(self):
        self.assertFalse([s for s in self.plan.all_sales() if s.branch == "A:br:dmm" and s.date < date(2024, 9, 1)])
        self.assertTrue([s for s in self.plan.all_sales() if s.branch == "A:br:dmm"])

    def test_one_expense_entry_per_month_and_opening_capital(self):
        journals = self.plan.all_journals()
        self.assertEqual(sum(1 for j in journals if "opening" in j.tags), 2)
        expense_months = Counter(j.company for j in journals if "expenses" in j.tags)
        self.assertEqual(expense_months, {"A": 35, "B": 35})  # Dec 2023 .. Oct 2026 month ends


class SpecialCaseTests(PlannerTestBase):
    def test_sc06_low_stock_cases(self):
        facts = " | ".join(self.plan.special_cases["SC-06"])
        for case in ("exactly at reorder point", "control: one unit above", "low only in Jeddah", "supplier delay"):
            self.assertIn(case, facts)
        low = [k for k, q in self.plan.final_stock.items() if q <= self.plan.final_reorder_points.get(k, 0)]
        self.assertGreaterEqual(len(low), 5)
        self.assertTrue(any(q == 0 for q in self.plan.final_stock.values()))

    def test_sc07_advances_and_bounced_cheques(self):
        advances = [p for p in self.plan.all_payments() if "sc-07-advance" in p.tags]
        self.assertEqual(Counter(p.company for p in advances), {"A": 6, "B": 2})
        self.assertTrue(all(not p.allocations and p.status == "posted" for p in advances))
        self.assertEqual(len({p.partner for p in advances}), 8)
        bounced = [p for p in self.plan.all_payments() if "bounced_cheque" in p.tags]
        self.assertEqual(len(bounced), 4)
        for p in bounced:
            self.assertEqual(p.cancel_on.month, p.date.month)
            self.assertIn(p.key, self.plan.days[p.cancel_on].payment_cancellations)

    def test_sc08_drafts_and_cancellations(self):
        sales = self.plan.all_sales()
        self.assertGreater(sum(s.status == "draft" for s in sales), 20)
        cancelled = [s for s in sales if s.cancel_on]
        self.assertGreater(len(cancelled), 20)
        self.assertTrue(any("sc-08-top" in s.tags for s in cancelled))
        self.assertTrue(any(p.status == "draft" for p in self.plan.all_purchases()))
        self.assertTrue(any(p.status == "draft" for p in self.plan.all_payments()))

    def test_sc09_services_and_sc13_cross_branch_transfers(self):
        services = [l for s in self.posted for l in s.lines if self.products[l.product].product_type == "service"]
        self.assertGreater(len(services), 500)
        cross = [t for t in self.plan.all_transfers() if "sc-13" in t.tags]
        self.assertEqual(len(cross), 12)

    def test_sc11_deactivated_entities_stop_trading(self):
        inactive = [x for x in self.md.products + self.md.partners if x.deactivate_on]
        deactivations = [k for day in self.plan.days.values() for k in day.deactivations]
        self.assertEqual(sorted(deactivations), sorted(x.key for x in inactive))
        product = next(p for p in self.md.products if p.deactivate_on)
        self.assertTrue([s for s in self.posted if any(l.product == product.key for l in s.lines)])

    def test_sc16_stock_out_of_the_top_split_ac(self):
        product = min((p for p in self.md.of("products", "A")
                       if self.categories[p.category].code == "AC-SPL" and not p.tags), key=lambda p: (p.popularity, p.key))
        sold = defaultdict(Decimal)
        for s in self.posted:
            for line in s.lines:
                if line.product == product.key:
                    sold[s.date] += line.quantity
        peak_2025 = sum(q for d, q in sold.items() if date(2025, 6, 20) <= d <= date(2025, 7, 30))
        peak_2024 = sum(q for d, q in sold.items() if date(2024, 6, 20) <= d <= date(2024, 7, 30))
        self.assertLess(peak_2025, peak_2024 / 3)

    def test_sc18_edge_dates_have_posted_sales(self):
        days_with_sales = defaultdict(set)
        for s in self.plan.all_sales():
            if s.status == "posted":
                days_with_sales[s.company].add(s.date)
        for d in (date(2024, 2, 29), date(2024, 12, 31), date(2025, 12, 31), date(2025, 3, 31), date(2026, 11, 15)):
            for company in ("A", "B"):
                self.assertIn(d, days_with_sales[company], f"{company} {d}")

    def test_labeled_anomalies(self):
        kinds = Counter((a.kind, a.company) for a in self.plan.anomalies)
        self.assertEqual(kinds[("large_invoice", "A")], 4)
        self.assertEqual(kinds[("large_invoice", "B")], 2)
        self.assertEqual(kinds[("spike_day", "A")], 2)
        self.assertEqual(kinds[("duplicate_payment", "A")], 2)

    def test_late_payers_leave_open_balances(self):
        paid = defaultdict(Decimal)
        for p in self.plan.all_payments():
            if p.status == "posted" and not p.cancel_on:
                for a in p.allocations:
                    paid[a.invoice] += a.amount
        old_open = [s for s in self.posted if s.date < self.md.config.fixed_today - timedelta(days=180)
                    and paid[s.key] < s.total and "cash_customer" not in self.partners[s.customer].tags]
        self.assertTrue(old_open)  # defaulters (SC-07)
        open_suppliers = [p for p in self.plan.all_purchases() if p.status == "posted" and paid[p.key] < p.total]
        self.assertTrue(open_suppliers)


class LandedCostTests(SimpleTestCase):
    def test_same_arithmetic_as_purchase_service(self):
        rng = random.Random(3)
        for _ in range(300):
            lines = [(Decimal(rng.randint(1, 40)), Decimal(rng.randint(100, 500000)) / 100) for _ in range(rng.randint(1, 4))]
            line_sum = sum((q * p).quantize(Decimal("0.01")) for q, p in lines)
            total = line_sum + Decimal(rng.randint(0, 20000)) / 100
            items = [SimpleNamespace(id=i, quantity=q, unit_price=p, line_total=(q * p).quantize(Decimal("0.01")))
                     for i, (q, p) in enumerate(lines)]
            expected = PurchaseService._allocated_unit_costs(items, total)
            self.assertEqual(allocated_unit_costs(lines, total), [expected[i] for i in range(len(lines))])
            self.assertEqual(stock_value(lines, allocated_unit_costs(lines, total)),
                             PurchaseService._stock_value_from_allocated_costs(items, expected))

    def test_order_dependence_is_detected(self):
        # Accepted by PurchaseService in one line order and refused in the other (F-18).
        lines = [(Decimal(1), Decimal("3.78")), (Decimal(2), Decimal("1.81"))]
        total = Decimal("9.25")
        self.assertEqual(stock_value(lines, allocated_unit_costs(lines, total)), total)
        self.assertNotEqual(stock_value(lines[::-1], allocated_unit_costs(lines[::-1], total)), total)
        self.assertFalse(is_order_independent(lines, total))
        self.assertTrue(is_order_independent([(Decimal(1), Decimal("10.00"))], Decimal("10.50")))
