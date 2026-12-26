from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import Account, JournalEntry
from apps.core.tests.erp import ErpTestCase
from apps.sales.models import SalesInvoice, SalesInvoiceItem

D = Decimal
REPORT = "/api/accounting/reports/vat/"
OCTOBER = {"start_date": "2026-10-01", "end_date": "2026-10-31"}


class Money(ErpTestCase):
    def register(self, rate="15"):
        reply = self.client.patch("/api/company/", {"vat_registered": True, "vat_rate": rate}, format="json")
        self.assertEqual(reply.status_code, 200, reply.data)
        self.company.refresh_from_db()

    def role(self, name):
        return Account.objects.get(company=self.company, system_role=name)

    def draft(self, *lines, **fields):
        """A draft of (product, quantity, price, discount percent) lines, made through the API as the page does."""
        body = {"customer": str(self.customer.pk), "branch": str(self.branch.pk), "warehouse": str(self.warehouse.pk)}
        invoice = self.client.post("/api/sales/invoices/", {**body, "date": "2026-10-10", **fields}, format="json")
        self.assertEqual(invoice.status_code, 201, invoice.data)
        for product, quantity, price, percent in lines:
            line = {
                "invoice": invoice.data["id"], "product": str(product.pk), "quantity": quantity, "unit_price": price,
                "discount_percent": percent,
            }  # fmt: skip
            reply = self.client.post("/api/sales/invoice-items/", line, format="json")
            self.assertEqual(reply.status_code, 201, reply.data)
        return self.read(invoice.data["id"])

    def read(self, pk):
        return self.client.get(f"/api/sales/invoices/{pk}/").data

    def post(self, pk, code=200):
        reply = self.client.post(f"/api/sales/invoices/{pk}/post/")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply


class DiscountTests(Money):
    def test_on_a_line_and_on_the_invoice(self):
        valve = self.new_product("Valve", stock="50", cost="5")
        invoice = self.draft((self.product, "3", "33.33", "10"), (valve, "1", "10", "0"), discount_amount="9.99")
        # 99.99 - 10.00 = 89.99, and 10.00; the 9.99 is shared 8.99 and 1.00
        lines = {line["product_name"]: line for line in invoice["items"]}
        self.assertEqual((lines["Pump"]["discount_share"], lines["Pump"]["line_total"]), ("8.99", "81.00"))
        self.assertEqual((lines["Valve"]["discount_share"], lines["Valve"]["line_total"]), ("1.00", "9.00"))
        self.assertEqual((invoice["net_amount"], invoice["tax_amount"], invoice["total_amount"]), ("90.00", "0.00", "90.00"))
        self.post(invoice["id"])
        entry = JournalEntry.objects.get(sales_invoice=invoice["id"])
        self.assertEqual(self.entry(entry)["4001"], "-90.00")

    def test_changing_the_discount_of_the_invoice(self):
        invoice = self.draft((self.product, "1", "100", "0"), discount_amount="30")
        self.client.patch(f"/api/sales/invoices/{invoice['id']}/", {"discount_amount": "0"}, format="json")
        read = self.read(invoice["id"])
        self.assertEqual((read["total_amount"], read["items"][0]["line_total"]), ("100.00", "100.00"))

    def test_more_than_the_invoice(self):
        invoice = self.draft((self.product, "1", "100", "0"), discount_amount="130")
        self.assertIn("discount", str(self.post(invoice["id"], 400).data))
        self.assertEqual(
            self.client.patch(f"/api/sales/invoices/{invoice['id']}/", {"discount_amount": "-1"}, format="json").status_code,
            400,
        )

    def test_a_discounted_purchase_costs_less(self):
        purchase = self.purchase(post=False)  # 10 x 10
        self.client.patch(f"/api/purchases/invoices/{purchase.pk}/", {"discount_amount": "20"}, format="json")
        self.client.post(f"/api/purchases/invoices/{purchase.pk}/post/")
        purchase.refresh_from_db()
        self.assertEqual(self.entry(purchase.journal_entry), {"1004": "80.00", "2001": "-80.00"})
        self.product.refresh_from_db()
        self.assertEqual(self.product.average_cost, D("9.82"))  # (100 x 10 + 10 x 8) / 110


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class VatTests(Money):
    def test_nothing_changes_for_a_company_that_is_not_registered(self):
        sale = self.sale()
        self.assertEqual((sale.total_amount, sale.tax_amount, sale.items.get().tax_category), (D("40"), D("0"), ""))
        self.assertFalse(Account.objects.filter(system_role__startswith="vat").exists())

    def test_a_sale(self):
        self.register()
        sale = self.sale()
        self.assertEqual((sale.net_amount, sale.tax_amount, sale.total_amount), (D("40"), D("6"), D("46")))
        lines = self.entry(sale.journal_entry)
        self.assertEqual((lines["1003"], lines["4001"], lines[self.role("vat_output").code]), ("46.00", "-40.00", "-6.00"))
        self.assertEqual(self.customer.current_balance, D("46"))

    def test_the_vat_is_worked_out_on_the_sum(self):
        self.register()
        # 3 lines of 0.30: 0.045 each would round to 0.05 x 3 = 0.15; the sum gives 0.90 x 15% = 0.14
        sale = self.sale(*[(self.product, "1", "0.30")] * 3)
        self.assertEqual(sale.tax_amount, D("0.14"))

    def test_zero_rated_and_exempt(self):
        self.register()
        export = self.new_product("Export", stock="10", cost="1", tax_category="Z")
        service = self.new_product("Lease", kind="service", tax_category="E")
        sale = self.sale((self.product, "1", "100"), (export, "1", "50"), (service, "1", "30"))
        self.assertEqual((sale.tax_amount, sale.total_amount), (D("15"), D("195")))

    def test_a_purchase_keeps_the_vat_out_of_the_cost(self):
        self.register()
        self.supplier.tax_number = "300000000000003"
        self.supplier.save()
        purchase = self.purchase(shipping_cost=D("20"))
        self.assertEqual((purchase.tax_amount, purchase.total_amount), (D("18"), D("138")))
        lines = self.entry(purchase.journal_entry)
        self.assertEqual((lines["1004"], lines[self.role("vat_input").code], lines["2001"]), ("120.00", "18.00", "-138.00"))

    def test_a_supplier_without_a_tax_number(self):
        self.register()
        body = {
            "supplier": str(self.supplier.pk), "branch": str(self.branch.pk), "warehouse": str(self.warehouse.pk),
            "invoice_date": "2026-10-01",
        }  # fmt: skip
        made = self.client.post("/api/purchases/invoices/", body, format="json").data
        self.assertFalse(made["has_vat"])
        line = {"invoice": made["id"], "product": str(self.product.pk), "quantity": "1", "unit_price": "100"}
        self.client.post("/api/purchases/invoice-items/", line, format="json")
        url = f"/api/purchases/invoices/{made['id']}/"
        self.assertEqual(self.client.get(url).data["total_amount"], "100.00")
        self.client.patch(url, {"has_vat": True}, format="json")
        self.assertEqual(self.client.get(url).data["total_amount"], "115.00")

    def test_drafts_follow_the_registration_and_posted_invoices_do_not(self):
        draft, posted = self.sale(post=False), self.sale()
        self.register("5")
        draft.refresh_from_db(), posted.refresh_from_db()
        self.assertEqual((draft.total_amount, posted.total_amount), (D("42"), D("40")))

    def test_the_payment_covers_the_vat(self):
        self.register()
        sale = self.sale()
        self.assertEqual(self.read(sale.pk)["amount_due"], "46.00")

    def test_sales_as_a_measure_are_without_vat(self):
        self.register()
        self.sale(discount_amount=D("0"))
        dashboard = self.client.get("/api/dashboard/").data
        self.assertEqual(D(dashboard["sales"]["posted_total"]), D("40"))
        view = self.client.get("/api/dashboard/sales/", OCTOBER).data
        self.assertEqual(D(view["revenue"]["value"]), D("40"))
        self.assertEqual(D(view["unpaid"]), D("46"))

    def test_an_expense_with_vat(self):
        self.register()
        accounts = {a.code: a for a in Account.objects.filter(company=self.company)}
        items = [{"account": str(accounts["1002"].pk), "debit": "500"}, {"account": str(accounts["3001"].pk), "credit": "500"}]
        entry = self.client.post(
            "/api/accounting/journal-entries/", {"date": "2026-10-01", "description": "Cash", "items": items}, format="json"
        ).data
        self.client.post(f"/api/accounting/journal-entries/{entry['id']}/post/")
        body = {
            "date": "2026-10-05", "branch": str(self.branch.pk), "account": str(accounts["5002"].pk),
            "paid_from": str(accounts["1002"].pk), "amount": "115", "has_vat": True,
        }  # fmt: skip
        made = self.client.post("/api/accounting/expenses/", body, format="json").data
        self.assertEqual(made["tax_amount"], "15.00")
        posted = self.client.post(f"/api/accounting/expenses/{made['id']}/post/").data
        lines = self.entry(posted["journal_entry"])
        self.assertEqual((lines["5002"], lines[self.role("vat_input").code]), ("100.00", "15.00"))
        report = self.client.get(REPORT, OCTOBER).data
        self.assertEqual((report["expenses"]["taxable"], report["net_tax"], report["matches_ledger"]), ("100.00", "-15.00", True))

    def test_the_return(self):
        self.register()
        self.sale((self.product, "10", "20"))
        zero = self.new_product("Export", stock="10", cost="1", tax_category="Z")
        self.sale((zero, "1", "50"))
        cancelled = self.sale()
        self.purchase()
        self.sale(date="2026-11-01")  # another month
        report = self.client.get(REPORT, OCTOBER).data
        self.assertEqual([row["taxable"] for row in report["sales"]], ["240.00", "50.00", "0.00"])
        self.assertEqual((report["output_tax"], report["input_tax"], report["net_tax"]), ("36.00", "15.00", "21.00"))
        self.assertTrue(report["matches_ledger"])
        # Cancelled later: October stays as it was sent, and the month of the cancellation takes it off.
        self.client.post(f"/api/sales/invoices/{cancelled.pk}/cancel/", {}, format="json")
        self.assertEqual(self.client.get(REPORT, OCTOBER).data["output_tax"], "36.00")
        cancelled.refresh_from_db()
        day = cancelled.cancelled_at.date().isoformat()
        later = self.client.get(REPORT, {"start_date": day, "end_date": day}).data
        self.assertEqual((later["output_tax"], later["matches_ledger"]), ("-6.00", True))

    def test_lines_and_invoice_always_add_up(self):
        self.register()
        invoice = self.draft(
            (self.product, "3", "19.99", "7.5"), (self.product, "7", "0.33", "0"), (self.product, "1", "5", "33.33"),
            discount_amount="4.44",
        )  # fmt: skip
        self.assertEqual(sum(D(line["line_total"]) for line in invoice["items"]), D(invoice["net_amount"]))
        self.assertEqual(D(invoice["net_amount"]) + D(invoice["tax_amount"]), D(invoice["total_amount"]))
        item = SalesInvoiceItem.objects.filter(invoice=invoice["id"]).first()
        item.quantity = D("9")
        item.save()
        fresh = SalesInvoice.objects.get(pk=invoice["id"])
        self.assertEqual(sum(i.line_total for i in fresh.items.all()), fresh.net_amount)
