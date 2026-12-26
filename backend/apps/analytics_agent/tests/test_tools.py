import time
from decimal import Decimal

from django.db import connection
from django.test import TransactionTestCase

from apps.analytics_agent.conf import get_config
from apps.analytics_agent.contracts.context import build_context
from apps.analytics_agent.contracts.facts import Facts
from apps.analytics_agent.db import read_only_transaction
from apps.analytics_agent.errors import NoDataScope, ToolError, ToolTimeout
from apps.analytics_agent.tests.base import AgentTestCase
from apps.analytics_agent.tools import entities
from apps.analytics_agent.tools.executor import ResolvedCall, run_tool
from apps.analytics_agent.tools.periods import resolve_period
from apps.analytics_agent.tools.registry import TOOLS
from apps.core.models.company import Company


class ToolTests(AgentTestCase):
    def run_tool(self, name, user=None, period="last_month", **params):
        ctx = build_context(user or self.owner, get_config())
        tool = TOOLS[name]
        fields = {f: info.default for f, info in tool.llm_params.model_fields.items()} | params
        if "period" in fields:
            del fields["period"]
            fields["start_date"], fields["end_date"] = resolve_period({"relative": period}, ctx.today)
        return run_tool(ctx, ResolvedCall(tool, {}, fields), time.monotonic() + 10)

    def test_sales_total_leaves_out_drafts_cancelled_and_other_companies(self):
        facts = self.run_tool("sales_summary")
        self.assertEqual(facts.values, {"total": "1500.00"})
        self.assertEqual(facts.document_count, 3)
        self.assertEqual(facts.previous, {"total": "800.00", "label": "month"})

    def test_branch_user_gets_the_figures_of_the_branch(self):
        self.assertEqual(self.run_tool("sales_summary", user=self.seller).values["total"], "1200.00")
        self.assertEqual([r["label"] for r in self.run_tool("sales_summary", user=self.seller, group_by="branch").rows], ["Riyadh HQ"])
        self.assertEqual(self.run_tool("warehouse_balances", user=self.seller).values["quantity"], "3.00")

    def test_invoices_with_two_products_are_counted_once_in_the_total(self):
        facts = self.run_tool("sales_summary", metric="invoice_count", group_by="product")
        self.assertEqual({r["label"]: r["value"] for r in facts.rows}, {"Fan": 2, "Fridge 500 L": 2})
        self.assertEqual(facts.values["total"], 3)

    def test_categories_are_added_up_at_the_top_level(self):
        facts = self.run_tool("sales_summary", group_by="category")
        self.assertEqual({r["label"]: r["value"] for r in facts.rows}, {"Appliances": "1100.00", "uncategorized": "400.00"})

    def test_a_month_without_sales_is_a_row_with_zero(self):
        facts = self.run_tool("sales_summary", period="this_year", group_by="month")
        self.assertEqual(len(facts.rows), 11)
        self.assertEqual({r["label"]: r["value"] for r in facts.rows if r["value"] != "0.00"}, {"2026-09": "800.00", "2026-10": "1500.00"})

    def test_top_n_cuts_the_rows_and_not_the_total(self):
        facts = self.run_tool("sales_summary", group_by="customer", top_n=1)
        self.assertEqual([(r["label"], r["value"]) for r in facts.rows], [("مؤسسة النور", "1000.00")])
        self.assertEqual((facts.row_count, facts.truncated, facts.values["total"]), (2, True, "1500.00"))

    def test_filter_by_customer(self):
        noor = entities.by_id("customer", self.company, self.noor.pk)
        self.assertEqual(self.run_tool("sales_summary", customer_id=noor).values["total"], "1000.00")

    def test_open_receivables(self):
        facts = self.run_tool("open_receivables")
        self.assertEqual(facts.values, {"total": "2300.00", "invoice_count": 4})
        self.assertEqual(facts.rows[0]["oldest_invoice_date"], "2026-09-10")

    def test_payments_are_not_added_across_directions(self):
        self.assertEqual(self.run_tool("payments_summary").values, {"inbound": "150.00", "outbound": "0.00", "net": "150.00"})

    def test_low_stock(self):
        facts = self.run_tool("warehouse_balances", low_stock=True)
        self.assertEqual([r["label"] for r in facts.rows], ["Fridge 500 L"])

    def test_dashboard_equals_the_dashboard_of_the_erp(self):
        from apps.core.services.dashboard import dashboard_summary

        self.assertEqual(self.run_tool("dashboard_summary").values["total_sales"], str(dashboard_summary(self.owner)["total_sales"]))

    def test_a_branch_income_statement_says_what_it_leaves_out(self):
        self.assertEqual(self.run_tool("income_statement", user=self.accountant).note, "branch_excludes_company_expenses")
        self.assertIsNone(self.run_tool("income_statement").note)

    def test_user_without_branch_or_company_role_has_no_scope(self):
        lost = self.make_user("lost", None, "AIUser", "SalesUser")
        with self.assertRaises(NoDataScope):
            build_context(lost, get_config())

    def test_every_tool_runs_on_an_empty_company(self):
        empty = Company.objects.create(name="Empty")
        user = self.make_user("empty", None, "AIUser", "CompanyAdmin", company=empty)
        for name in TOOLS:
            params = {"entity_type": "customer", "query": "x"} if name == "lookup_entity" else {}
            with self.subTest(tool=name):
                self.assertIsInstance(self.run_tool(name, user=user, **params), Facts)

    def test_lookup_prefers_an_exact_name(self):
        def names(query):
            return [e.name for e in entities.search("customer", self.company, query)]

        self.assertEqual(names("مؤسسه النور"), ["مؤسسة النور"])
        self.assertCountEqual(names("النور"), ["مؤسسة النور", "النور للتجارة"])
        self.assertEqual(names("GULF"), ["Gulf Cooling"])
        self.assertEqual(names("ـ"), [])


class ReadOnlyTests(TransactionTestCase):
    """Outside a test transaction, so that PostgreSQL sees the statements as it will in production."""

    def test_a_tool_cannot_write(self):
        class Writer:
            name = "writer"

            def run(self, ctx, params):
                Company.objects.create(name="Written")

        with self.assertRaises(ToolError):
            run_tool(None, ResolvedCall(Writer(), {}, {}), time.monotonic() + 5)
        self.assertFalse(Company.objects.filter(name="Written").exists())
        Company.objects.create(name="After")  # the limit ends with the transaction

    def test_a_slow_statement_is_stopped(self):
        class Sleeper:
            name = "sleeper"

            def run(self, ctx, params):
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_sleep(5)")

        started = time.monotonic()
        with self.assertRaises(ToolTimeout):
            run_tool(None, ResolvedCall(Sleeper(), {}, {}), started + 0.3)
        self.assertLess(time.monotonic() - started, 2)

    def test_the_time_limit_does_not_stay(self):
        with read_only_transaction(time.monotonic() + 5):
            Company.objects.count()
        with connection.cursor() as cursor:
            cursor.execute("SHOW statement_timeout")
            self.assertEqual(cursor.fetchone()[0], "0")

    def test_amounts_are_text_with_two_decimals(self):
        from apps.analytics_agent.contracts.facts import dec

        self.assertEqual([dec(None), dec(Decimal("1.005")), dec(-2)], ["0.00", "1.01", "-2.00"])
