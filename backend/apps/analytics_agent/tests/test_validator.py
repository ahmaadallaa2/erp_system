"""What the model writes is untrusted: each test is a plan that must not do what it says."""

import time

from apps.analytics_agent.agent.validator import Notes, Repairable, Terminal, Valid, validate
from apps.analytics_agent.conf import get_config
from apps.analytics_agent.contracts.context import build_context
from apps.analytics_agent.tests.base import AgentTestCase, call, plan, sales

LAST_MONTH_AR = "مبيعات الشهر اللي فات"


class ValidatorTests(AgentTestCase):
    def check(self, raw, question=LAST_MONTH_AR, user=None, **options):
        self.notes = Notes()
        options = {"calls_left": 3, "deadline": time.monotonic() + 10} | options
        return validate(raw, question=question, ctx=build_context(user or self.owner, get_config()), notes=self.notes, **options)

    def test_a_right_plan(self):
        result = self.check(plan(sales()))
        self.assertIsInstance(result, Valid)
        self.assertEqual([str(result.calls[0].params[k]) for k in ("start_date", "end_date")], ["2026-10-01", "2026-10-31"])

    def test_what_cannot_be_read_goes_back_to_the_model(self):
        for name, raw in {
            "text": "SELECT * FROM sales",
            "list": "[]",
            "unknown tool": plan(call("run_sql", query="DROP TABLE x")),
            "unknown parameter": plan(sales(sql="1")),
            "wrong type": plan(sales(top_n="5")),
            "too many rows": plan(sales(top_n=5000)),
            "dates in the wrong order": plan(sales(period={"start_date": "2026-10-31", "end_date": "2026-10-01"})),
            "no call": plan(),
            "answer without facts": plan(action="answer"),
            "extra key in the call": plan({**sales(), "note": "x"}),
        }.items():
            with self.subTest(name):
                self.assertIsInstance(self.check(raw), Repairable)

    def test_the_scope_of_the_model_is_removed(self):
        raw = plan(sales(company_id=str(self.other_company.pk), branch_id=str(self.other_branch.pk)))
        result = self.check(raw, user=self.seller)
        self.assertIsInstance(result, Valid)
        self.assertNotIn("company_id", result.calls[0].params)
        self.assertEqual({i["kind"] for i in self.notes.items}, {"scope_key_removed"})

    def test_a_record_of_another_company_does_not_exist(self):
        result = self.check(plan(sales(customer_id={"id": str(self.other_customer.pk)})))
        self.assertEqual((result.outcome, result.code), ("clarification", "entity_not_found"))

    def test_two_matches_are_the_choice_of_the_user(self):
        result = self.check(plan(sales(customer_id={"name": "النور"})))
        self.assertEqual((result.code, len(result.candidates), result.where), ("ambiguous_entity", 2, {"call": 0, "param": "customer_id"}))

    def test_an_invented_period_is_dropped(self):
        result = self.check(plan(sales(period={"relative": "this_month"})), question="المبيعات كانت كام؟")
        self.assertEqual((result.outcome, result.code), ("clarification", "missing_period"))
        self.assertEqual(self.notes.items[0]["kind"], "invented_period")

    def test_a_follow_up_may_take_the_period_from_before(self):
        self.assertIsInstance(self.check(plan(sales()), question="وفي جدة؟", has_context=True), Valid)

    def test_permission_comes_before_the_parameters(self):
        for raw in (plan(call("income_statement", period={"relative": "last_month"})), plan(call("income_statement", nonsense=1))):
            result = self.check(raw, user=self.seller)
            self.assertIsInstance(result, Terminal)
            self.assertEqual((result.outcome, result.code), ("refused", "permission_denied"))

    def test_one_refused_call_stops_the_whole_plan(self):
        raw = plan(sales(), call("payments_summary", period={"relative": "last_month"}, payment_type=None, group_by="none", partner_id=None, top_n=None))
        self.assertEqual(self.check(raw, user=self.seller).code, "permission_denied")

    def test_profit_of_a_product_is_not_its_revenue(self):
        result = self.check(plan(sales(group_by="product")), question="What was the profit margin of each product last month?")
        self.assertEqual(result.outcome, "not_available")

    def test_the_future_is_not_the_past(self):
        self.assertEqual(self.check(plan(sales()), question="ما المبيعات المتوقعة الشهر القادم؟").outcome, "not_available")

    def test_a_branch_written_as_a_product_becomes_the_answer_by_branch(self):
        result = self.check(plan(sales(product_id={"name": "جدة"})), question="مبيعات فرع جدة الشهر اللي فات")
        self.assertEqual((result.calls[0].params["group_by"], result.calls[0].params["product_id"]), ("branch", None))

    def test_a_ledger_of_everything_asks_for_less(self):
        raw = plan(call("general_ledger", period={"relative": "this_year"}, account_id=None, partner_id=None))
        self.assertEqual(self.check(raw, question="دفتر الأستاذ السنة دي").code, "too_broad")

    def test_more_calls_than_are_left(self):
        self.assertEqual(self.check(plan(sales(), sales()), calls_left=1).code, "budget_exceeded")
