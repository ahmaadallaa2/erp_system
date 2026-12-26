from datetime import date
from decimal import Decimal

from django.test import override_settings

from apps.core.tests.erp import ErpTestCase
from apps.sales.models import SalesInvoice
from apps.users.roles import ROLE_SALES_MANAGER, ROLE_SALES_USER

INVOICES = "/api/sales/invoices/"


class CreditLimitTests(ErpTestCase):
    def setUp(self):
        super().setUp()
        self.customer.credit_limit = Decimal("100")
        self.customer.save()

    def enforce(self):
        reply = self.client.patch("/api/company/", {"enforce_credit_limit": True}, format="json")
        self.assertTrue(reply.data["enforce_credit_limit"], reply.data)
        self.company.refresh_from_db()

    def post(self, invoice):
        return self.client.post(f"{INVOICES}{invoice.pk}/post/")

    def test_a_company_that_does_not_ask_for_it_sells_over_the_limit(self):
        self.assertEqual(self.sale((self.product, "10", "20")).status, "posted")

    def test_the_limit_counts_what_the_customer_already_owes(self):
        self.enforce()
        self.sale((self.product, "4", "20"))
        refused = self.sale((self.product, "2", "20"), post=False)
        reply = self.post(refused)
        self.assertEqual(reply.status_code, 400)
        self.assertIn("Limit: 100.00, Owed: 80.00, Invoice: 40.00", str(reply.data))
        refused.refresh_from_db()
        self.assertEqual((refused.status, self.stock_of()), ("draft", Decimal("96.00")))
        self.assertEqual(self.sale((self.product, "1", "20")).status, "posted")  # exactly at the limit

    def test_zero_is_no_limit(self):
        self.enforce()
        self.customer.credit_limit = 0
        self.customer.save()
        self.assertEqual(self.sale((self.product, "50", "20")).status, "posted")

    def test_who_may_change_the_limit(self):
        url = f"/api/partners/partners/{self.customer.pk}/"
        rep, manager = self.person("rep", ROLE_SALES_USER), self.person("manager", ROLE_SALES_MANAGER)
        self.assertEqual(self.as_user(rep).patch(url, {"credit_limit": "500"}).status_code, 400)
        self.assertEqual(self.client.patch(url, {"credit_limit": "100.00", "city": "Riyadh"}).status_code, 200)
        self.assertEqual(self.as_user(manager).patch(url, {"credit_limit": "500"}).data["credit_limit"], "500.00")


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class DueDateTests(ErpTestCase):
    def create(self, **fields):
        body = {"customer": self.customer.pk, "warehouse": self.warehouse.pk, "branch": self.branch.pk}
        return self.client.post(INVOICES, {**body, "date": "2026-10-10", **fields}, format="json")

    def test_a_new_invoice_takes_the_payment_days_of_the_customer(self):
        self.assertIsNone(self.create().data["due_date"])
        self.customer.payment_days = 30
        self.customer.save()
        self.assertEqual(self.create().data["due_date"], "2026-11-09")
        self.assertIsNone(self.create(due_date=None).data["due_date"])
        self.assertEqual(self.create(due_date="2026-10-12").data["due_date"], "2026-10-12")

    def test_it_is_not_before_the_invoice(self):
        self.assertIn("due_date", self.create(due_date="2026-10-09").data)
        pk = self.create(due_date="2026-10-20").data["id"]
        self.assertEqual(self.client.patch(f"{INVOICES}{pk}/", {"date": "2026-10-21"}).status_code, 400)

    def test_what_is_overdue(self):
        late = self.sale(due_date=date(2026, 11, 14))
        self.sale(due_date=date(2026, 11, 15))
        self.sale()
        self.sale(due_date=date(2026, 11, 1), post=False)
        paid = self.sale(due_date=date(2026, 11, 1))
        SalesInvoice.objects.filter(pk=paid.pk).update(amount_paid=paid.total_amount)
        reply = self.client.get(INVOICES, {"overdue": "true"})
        self.assertEqual([(row["id"], row["is_overdue"]) for row in reply.data], [(str(late.pk), True)])

    def test_a_purchase_has_one_too(self):
        self.supplier.payment_days = 0
        self.supplier.save()
        reply = self.client.post(
            "/api/purchases/invoices/",
            {"supplier": self.supplier.pk, "warehouse": self.warehouse.pk, "branch": self.branch.pk, "invoice_date": "2026-10-10"},
            format="json",
        )
        self.assertEqual((reply.status_code, reply.data["due_date"]), (201, "2026-10-10"))
        self.purchase(due_date=date(2026, 10, 10))
        self.assertEqual(len(self.client.get("/api/purchases/invoices/", {"overdue": "true"}).data), 1)
