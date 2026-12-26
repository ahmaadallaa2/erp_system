from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import Account, Payment
from apps.core.models.company import Branch
from apps.core.tests.erp import ErpTestCase
from apps.users.roles import ROLE_INVENTORY_USER, ROLE_SALES_USER

AGEING = "/api/partners/ageing/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class StatementTests(ErpTestCase):
    def statement(self, partner=None, code=200, **params):
        partner = partner or self.customer
        reply = self.client.get(f"/api/partners/partners/{partner.pk}/statement/", params)
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def receipt(self, amount, invoice=None, date="2026-10-20"):
        payment = Payment.objects.create(
            company=self.company, branch=self.branch, partner=self.customer, payment_type="inbound",
            amount=Decimal(amount), payment_method="cash", date=date,
            account=Account.objects.get(company=self.company, code="1002"),
        )  # fmt: skip
        self.assertEqual(self.client.post(f"/api/accounting/payments/{payment.pk}/post/").status_code, 200)
        if invoice:
            body = {"invoice_id": str(invoice.pk), "invoice_type": "sales", "amount": amount}
            reply = self.client.post(f"/api/accounting/payments/{payment.pk}/allocate/", body, format="json")
            self.assertEqual(reply.status_code, 201, reply.data)
        return payment

    def test_a_customer(self):
        self.customer.initial_balance = Decimal("5")
        self.customer.save()
        september = self.sale(date="2026-09-10")  # 40
        self.sale((self.product, "3", "20"), date="2026-10-10")  # 60
        self.receipt("30", september)
        whole = self.statement()
        self.assertEqual((whole["opening"], whole["closing"], whole["branch_only"]), ("5.00", "75.00", False))
        self.assertEqual([row["balance"] for row in whole["rows"]], ["45.00", "105.00", "75.00"])
        self.assertEqual(whole["rows"][0]["source"], {"type": "sales_invoice", "id": str(september.pk)})
        self.assertEqual(Decimal(whole["closing"]), self.customer.current_balance)
        october = self.statement(date_from="2026-10-01", date_to="2026-10-15")
        self.assertEqual(
            (october["opening"], october["debit"], october["credit"], october["closing"]),
            ("45.00", "60.00", "0.00", "105.00"),
        )
        self.statement(date_from="2026-10-15", date_to="2026-10-01", code=400)

    def test_a_supplier_is_owed(self):
        self.purchase()
        self.assertEqual(self.statement(self.supplier)["closing"], "100.00")

    def test_a_cancelled_invoice_shows_both_entries(self):
        invoice = self.sale()
        self.client.post(f"/api/sales/invoices/{invoice.pk}/cancel/", {}, format="json")
        read = self.statement()
        self.assertEqual((len(read["rows"]), read["closing"]), (2, "0.00"))

    def test_one_branch(self):
        self.sale()
        other = Branch.objects.create(company=self.company, name="Jeddah")
        self.as_user(self.person("rep", ROLE_SALES_USER, branch=other))
        read = self.statement()
        self.assertEqual((read["branch_only"], read["rows"], read["closing"]), (True, [], "0.00"))
        self.as_user(self.person("keeper", ROLE_INVENTORY_USER))
        self.statement(code=403)

    def test_ages(self):
        self.sale(date="2026-11-10", due_date="2026-11-30")  # 40 not due
        self.sale(date="2026-09-01", due_date="2026-11-01")  # 40 late by 14 days
        half = self.sale(date="2026-08-20")  # no due date: 87 days since its own date
        self.sale(date="2026-01-01")
        self.receipt("10", half)
        self.receipt("7")
        report = self.client.get(AGEING, {"side": "customer"}).data
        row = report["rows"][0]
        self.assertEqual(
            [row[k] for k in ("not_due", "d30", "d60", "d90", "older", "total", "unallocated")],
            ["40.00", "40.00", "0.00", "30.00", "40.00", "150.00", "7.00"],
        )
        self.assertEqual((row["name"], report["totals"]["total"]), ("Customer", "150.00"))
        self.assertEqual(self.client.get(AGEING, {"side": "supplier"}).data["rows"], [])
        self.assertEqual(self.client.get(AGEING).status_code, 400)

    def test_overdue_in_the_list_and_on_the_dashboard(self):
        late = self.sale(date="2026-09-01", due_date="2026-11-01")
        self.sale(date="2026-11-10", due_date="2026-11-30")
        summary = self.client.get("/api/sales/invoices/summary/").data
        self.assertEqual(dict(summary["overdue"]), {"count": 1, "total": "40.00"})
        self.assertEqual(self.client.get("/api/dashboard/").data["sales"]["overdue_count"], 1)
        self.receipt("40", late)
        self.assertEqual(self.client.get("/api/dashboard/").data["sales"]["overdue_count"], 0)
