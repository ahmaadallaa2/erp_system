from datetime import date
from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import Account, Payment
from apps.core.models import FiscalYear
from apps.core.tests.erp import ErpTestCase
from apps.inventory.models import StockMovement, StockTransaction
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER

URL = "/api/accounting/closing/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class ClosedPeriodTests(ErpTestCase):
    def close(self, day, code=200):
        reply = self.client.post(URL, {"closed_until": day}, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply

    def refused(self, url):
        reply = self.client.post(url)
        self.assertEqual(reply.status_code, 400, reply.data)
        self.assertIn("closed until 2026-10-31", str(reply.data))

    def test_nothing_is_posted_into_a_closed_period(self):
        self.close("2026-10-31")
        sale, purchase = self.sale(post=False, date="2026-10-31"), self.purchase(post=False)
        payment = Payment.objects.create(
            company=self.company, branch=self.branch, partner=self.customer, payment_type="inbound", amount=Decimal("5"),
            payment_method="cash", account=Account.objects.get(company=self.company, code="1002"), date="2026-10-31",
        )  # fmt: skip
        stock = StockTransaction.objects.create(
            company=self.company, transaction_type="OUT", source_warehouse=self.warehouse, date="2026-10-31"
        )
        StockMovement.objects.create(transaction=stock, product=self.product, quantity=1)
        self.refused(f"/api/sales/invoices/{sale.pk}/post/")
        self.refused(f"/api/purchases/invoices/{purchase.pk}/post/")
        self.refused(f"/api/accounting/payments/{payment.pk}/post/")
        self.refused(f"/api/inventory/stock-transactions/{stock.pk}/post/")
        self.assertEqual(self.stock_of(), Decimal("100.00"))
        self.assertEqual(self.sale(date="2026-11-01").status, "posted")

    def test_an_invoice_of_a_closed_period_is_cancelled_with_an_entry_of_today(self):
        sale = self.sale(date="2026-10-10")
        self.close("2026-10-31")
        reply = self.client.post(f"/api/sales/invoices/{sale.pk}/cancel/", {"cancellation_reason": "x"}, format="json")
        self.assertEqual(reply.data["status"], "cancelled")

    def test_a_closed_fiscal_year_closes_its_days(self):
        FiscalYear.objects.create(
            company=self.company, name="2025", start_date=date(2025, 1, 1), end_date=date(2025, 12, 31), is_closed=True
        )
        sale = self.sale(post=False, date="2025-06-01")
        self.assertIn("2025-12-31", str(self.client.post(f"/api/sales/invoices/{sale.pk}/post/").data))

    def test_who_closes_and_who_opens(self):
        accountant, manager = self.person("acc", ROLE_ACCOUNTANT), self.person("chief", ROLE_ACCOUNTING_MANAGER)
        self.as_user(accountant)
        self.assertEqual(self.client.get(URL).data["closed_until"], None)
        self.close("2026-09-30", 403)
        self.as_user(manager)
        self.close("2026-10-31")
        self.close("2026-09-30", 403)
        self.close(None, 403)
        self.as_user(self.admin)
        self.assertEqual(self.close("2026-09-30").data["closed_until"], "2026-09-30")
        self.assertIsNone(self.close(None).data["closed_until"])
        self.close("2026-11-16", 400)

    def test_the_drafts_that_would_be_left_behind(self):
        self.sale(post=False)
        self.sale(post=False, date="2026-11-10")
        self.purchase(post=False)
        drafts = self.client.get(URL, {"until": "2026-10-31"}).data["drafts"]
        self.assertEqual((drafts["sales"], drafts["purchases"], drafts["payments"]), (1, 1, 0))
        self.assertEqual(self.client.get(URL, {"until": "soon"}).status_code, 400)
