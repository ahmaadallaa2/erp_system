from decimal import Decimal
from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from apps.analytics_agent.services.forecasting import (
    check_data_sufficiency,
    forecasting_enabled,
)
from apps.analytics_agent.services.intent_router import propose_intent, route_with_rules
from apps.analytics_agent.services.pipeline import run_analytics_ask
from apps.analytics_agent.tools.registry import ToolRegistry
from apps.core.models.company import Branch, Company
from apps.sales.models.sales_invoice import SalesInvoice
from apps.partners.models import Partner
from apps.users.models import User
from apps.users.roles import ROLE_COMPANY_ADMIN, assign_role, sync_role_groups


class IntentRouterTestCase(TestCase):
    def test_dashboard_keywords(self):
        result = route_with_rules("How are sales and stock looking on the dashboard?")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["tool"], "dashboard_summary")

    def test_top_customers(self):
        result = route_with_rules("Top customers by posted sales")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["tool"], "sales_invoices_summary")
        self.assertEqual(result["params"].get("group_by"), "customer")

    def test_refuses_write_requests(self):
        result = route_with_rules("Please post a sales invoice for customer X")
        self.assertEqual(result["status"], "refuse")
        self.assertIsNone(result["tool"])

    def test_income_statement_with_quarter(self):
        result = route_with_rules("What was net income in Q1 2025?")
        self.assertEqual(result["tool"], "financial_income_statement")
        self.assertEqual(result["params"].get("start_date"), "2025-01-01")
        self.assertEqual(result["params"].get("end_date"), "2025-03-31")


class ForecastingGateTestCase(TestCase):
    def test_disabled_by_default(self):
        self.assertFalse(forecasting_enabled())

    def test_sufficiency_requires_min_months(self):
        history = [{"month": f"2025-{m:02d}-01", "total": "100"} for m in range(1, 7)]
        ok, message = check_data_sufficiency(history)
        self.assertFalse(ok)
        self.assertIn("6 point", message)


@override_settings(ANALYTICS_USE_OLLAMA_EXPLANATION=False)
class AnalyticsPipelineAPITestCase(APITestCase):
    def setUp(self):
        sync_role_groups()
        self.company = Company.objects.create(name="Analytics Co")
        self.branch = Branch.objects.create(company=self.company, name="Main")
        self.other = Company.objects.create(name="Other Co")
        self.user = User.objects.create_user(
            email="analytics@example.com",
            password="pass12345",
            full_name="Analytics User",
            user_type="company_admin",
            company=self.company,
            branch=self.branch,
        )
        assign_role(self.user, ROLE_COMPANY_ADMIN)
        self.customer = Partner.objects.create(
            company=self.company,
            name="Acme",
            partner_type=Partner.PartnerType.CUSTOMER,
        )
        SalesInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            customer=self.customer,
            status="posted",
            total_amount=Decimal("500.00"),
        )
        SalesInvoice.objects.create(
            company=self.other,
            branch=Branch.objects.create(company=self.other, name="Other"),
            customer=Partner.objects.create(
                company=self.other,
                name="Other Cust",
                partner_type=Partner.PartnerType.CUSTOMER,
            ),
            status="posted",
            total_amount=Decimal("9999.00"),
        )
        self.client.force_authenticate(self.user)

    def test_tools_catalog(self):
        response = self.client.get("/api/analytics/tools/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        names = {tool["name"] for tool in response.data}
        self.assertIn("dashboard_summary", names)
        self.assertIn("sales_invoices_summary", names)
        self.assertIn("sales_forecast", names)

    def test_ask_sales_summary_company_scoped(self):
        response = self.client.post(
            "/api/analytics/ask/",
            {"question": "Show total posted sales"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["answered"])
        self.assertEqual(response.data["intent"]["tool"], "sales_invoices_summary")
        self.assertEqual(response.data["result"]["total_sales"], "500.00")
        self.assertEqual(response.data["provenance"]["no_free_sql"], True)
        self.assertIn("visualization", response.data)

    def test_ask_refuses_mutation(self):
        response = self.client.post(
            "/api/analytics/ask/",
            {"question": "Cancel the sales invoice and delete the journal"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data["answered"])
        self.assertEqual(response.data["status"], "refuse")

    def test_rejects_llm_supplied_company_id(self):
        with self.assertRaises(Exception):
            ToolRegistry.invoke(
                self.user,
                "dashboard_summary",
                {"company_id": str(self.other.id)},
            )

    def test_forecast_unavailable_when_disabled(self):
        response = self.client.post(
            "/api/analytics/ask/",
            {"question": "Forecast next quarter sales"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data["answered"])
        self.assertEqual(response.data["result"]["status"], "unavailable")
        self.assertFalse(response.data["result"]["production_ready"])

    @patch("apps.analytics_agent.services.explanation._call_ollama")
    def test_ollama_fallback_path(self, mock_ollama):
        mock_ollama.side_effect = RuntimeError("ollama down")
        with override_settings(ANALYTICS_USE_OLLAMA_EXPLANATION=True):
            payload = run_analytics_ask(self.user, "dashboard overview KPIs")
        self.assertTrue(payload["answered"])
        self.assertTrue(payload["explanation_meta"]["llm_fallback"])
        self.assertIn("Structured answer", payload["explanation"])

    def test_propose_intent_public_api(self):
        proposal = propose_intent("warehouse balance low stock")
        self.assertEqual(proposal["tool"], "inventory_warehouse_balances")
        self.assertTrue(proposal["params"].get("low_stock"))
