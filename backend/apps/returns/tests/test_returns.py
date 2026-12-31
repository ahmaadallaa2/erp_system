from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import Account, Payment
from apps.core.models.company import Branch
from apps.core.tests.erp import ErpTestCase
from apps.inventory.models import StockTransaction
from apps.returns.models import InvoiceReturn
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_PURCHASE_USER, ROLE_SALES_USER

D = Decimal
RETURNS = "/api/returns/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class ReturnTests(ErpTestCase):
    def register(self):
        self.client.patch("/api/company/", {"vat_registered": True}, format="json")
        self.company.refresh_from_db()

    def role(self, name):
        return Account.objects.get(company=self.company, system_role=name).code

    def write(self, invoice, *quantities, kind="sales", code=201, warehouse="own", **fields):
        items = list(invoice.items.order_by("created_at"))
        body = {
            "kind": kind, "invoice": str(invoice.pk), "date": "2026-11-02", "reason": "Broken",
            "warehouse": str(self.warehouse.pk) if warehouse == "own" else warehouse,
            "lines": [{"item": str(i.pk), "quantity": q} for i, q in zip(items, quantities) if q],
            **fields,
        }  # fmt: skip
        reply = self.client.post(RETURNS, body, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def post(self, document, code=200):
        reply = self.client.post(f"{RETURNS}{document['id']}/post/")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def entry_of(self, posted):
        return self.entry(posted["journal_entry"])

    def pay(self, invoice, amount):
        payment = Payment.objects.create(
            company=self.company, branch=self.branch, partner=self.customer, payment_type="inbound", amount=D(amount),
            payment_method="cash", account=Account.objects.get(company=self.company, code="1002"), date="2026-10-20",
        )  # fmt: skip
        self.client.post(f"/api/accounting/payments/{payment.pk}/post/")
        body = {"invoice_id": str(invoice.pk), "invoice_type": "sales", "amount": amount}
        reply = self.client.post(f"/api/accounting/payments/{payment.pk}/allocate/", body, format="json")
        self.assertEqual(reply.status_code, 201, reply.data)
        return payment

    # --- Sales ---

    def test_part_of_a_sale(self):
        self.register()
        sale = self.sale((self.product, "10", "20"))  # 200 + 30
        posted = self.post(self.write(sale, "4"))
        self.assertEqual((posted["number"], posted["net_amount"], posted["tax_amount"]), ("CN-00001", "80.00", "12.00"))
        self.assertEqual(
            self.entry_of(posted),
            {self.role("sales_returns"): "80.00", "1003": "-92.00", self.role("vat_output"): "12.00", "1004": "40.00", "5001": "-40.00"},
        )
        self.assertEqual(self.stock_of(), D("94"))
        read = self.client.get(f"/api/sales/invoices/{sale.pk}/").data
        self.assertEqual((read["returned_amount"], read["amount_due"], read["payment_status"]), ("92.00", "138.00", "unpaid"))
        self.assertEqual(self.customer.current_balance, D("138"))

    def test_the_pieces_add_up_to_the_invoice(self):
        self.register()
        sale = self.sale((self.product, "3", "3.33"), (self.product, "7", "0.33"))  # 9.99 + 2.31, VAT 1.85
        for quantities in (("1", "2"), ("1", "4"), ("1", "1")):
            self.post(self.write(sale, *quantities))
        sale.refresh_from_db()
        self.assertEqual((sale.returned_amount, sale.returned_tax), (sale.total_amount, sale.tax_amount))
        self.assertEqual((sale.amount_due, sale.payment_status), (D("0"), "paid"))
        self.assertEqual(self.customer.current_balance, D("0"))
        returned = InvoiceReturn.objects.filter(sales_invoice=sale)
        self.assertEqual(sum(r["tax"] for d in returned for r in d.tax_lines()), sale.tax_amount)

    def test_no_more_than_was_sold(self):
        sale = self.sale((self.product, "5", "20"))
        self.assertIn("Only 5.00", str(self.write(sale, "6", code=400)))
        first, second = self.write(sale, "3"), self.write(sale, "3")
        self.post(first)
        self.assertIn("Only 2.00", str(self.post(second, 400)))
        lines = self.client.get(f"{RETURNS}returnable/", {"kind": "sales", "invoice": str(sale.pk)}).data
        self.assertEqual((lines[0]["quantity"], lines[0]["left"]), ("5.00", "2.00"))

    def test_after_the_discounts(self):
        sale = self.sale((self.product, "10", "20"), post=False)
        self.client.patch(f"/api/sales/invoices/{sale.pk}/", {"discount_amount": "50"}, format="json")
        self.client.post(f"/api/sales/invoices/{sale.pk}/post/")
        self.assertEqual(self.write(sale, "2")["total_amount"], "30.00")  # 150 / 10 x 2

    def test_damaged_goods_do_not_come_back_to_the_stock(self):
        sale = self.sale((self.product, "10", "20"))
        posted = self.post(self.write(sale, "4", warehouse=None))
        self.assertEqual(self.stock_of(), D("90"))
        self.assertEqual(self.entry_of(posted), {self.role("sales_returns"): "80.00", "1003": "-80.00"})

    def test_an_invoice_that_was_paid_frees_the_payment(self):
        sale = self.sale((self.product, "10", "20"))
        payment = self.pay(sale, "200")
        self.assertEqual(self.post(self.write(sale, "4"))["refundable"], "80.00")
        sale.refresh_from_db()
        self.assertEqual((sale.amount_paid, sale.amount_due), (D("120"), D("0")))
        self.assertEqual(Payment.objects.get(pk=payment.pk).unallocated_amount, D("80"))
        self.assertEqual(self.customer.current_balance, D("-80"))
        return sale

    def test_a_refund(self):
        self.test_an_invoice_that_was_paid_frees_the_payment()
        body = {
            "branch": str(self.branch.pk), "partner": str(self.customer.pk), "payment_type": "outbound", "is_refund": True,
            "payment_method": "cash", "amount": "90", "date": "2026-11-03",
            "account": str(Account.objects.get(company=self.company, code="1002").pk),
        }  # fmt: skip
        made = self.client.post("/api/accounting/payments/", body, format="json").data
        self.assertIn("80", str(self.client.post(f"/api/accounting/payments/{made['id']}/post/").data))
        self.client.patch(f"/api/accounting/payments/{made['id']}/", {"amount": "80"}, format="json")
        posted = self.client.post(f"/api/accounting/payments/{made['id']}/post/")
        self.assertEqual(self.entry(posted.data["journal_entry"]), {"1003": "80.00", "1002": "-80.00"})
        self.assertEqual(self.customer.current_balance, D("0"))
        self.assertEqual(self.client.get("/api/partners/ageing/", {"side": "customer"}).data["rows"], [])
        self.assertEqual(D(self.client.get("/api/dashboard/").data["payments"]["customers_receivable"]), D("0"))
        without = {**body, "is_refund": False}
        self.assertEqual(self.client.post("/api/accounting/payments/", without, format="json").status_code, 400)

    def test_sales_as_a_measure_are_after_returns(self):
        sale = self.sale((self.product, "10", "20"))
        self.post(self.write(sale, "4"))
        self.assertEqual(D(self.client.get("/api/dashboard/").data["sales"]["posted_total"]), D("120"))
        view = self.client.get("/api/dashboard/sales/", {"start_date": "2026-10-01", "end_date": "2026-10-31"}).data
        self.assertEqual((D(view["revenue"]["value"]), D(view["unpaid"])), (D("120"), D("120")))
        self.assertEqual((D(view["top_products"][0]["quantity"]), D(view["top_products"][0]["total"])), (D("6"), D("120")))

    def test_the_vat_return_goes_by_the_day_of_the_return(self):
        self.register()
        sale = self.sale((self.product, "10", "20"))
        self.post(self.write(sale, "4"))
        url = "/api/accounting/reports/vat/"
        october = self.client.get(url, {"start_date": "2026-10-01", "end_date": "2026-10-31"}).data
        november = self.client.get(url, {"start_date": "2026-11-01", "end_date": "2026-11-30"}).data
        self.assertEqual((october["output_tax"], november["output_tax"]), ("30.00", "-12.00"))
        self.assertTrue(october["matches_ledger"] and november["matches_ledger"])
        self.assertEqual(november["sales_returns"][0]["taxable"], "80.00")

    def test_what_a_return_closes(self):
        sale = self.sale()
        document = self.write(sale, "1")
        self.post(document)
        cancel = self.client.post(f"/api/sales/invoices/{sale.pk}/cancel/", {}, format="json")
        self.assertIn("returned", str(cancel.data))
        self.post(document, 409)
        self.assertEqual(self.client.delete(f"{RETURNS}{document['id']}/").status_code, 409)
        stock = StockTransaction.objects.get(invoice_return=document["id"])
        self.assertEqual(self.client.post(f"/api/inventory/stock-transactions/{stock.pk}/cancel/", {}, format="json").status_code, 400)

    def test_drafts(self):
        sale = self.sale((self.product, "5", "20"))
        document = self.write(sale, "3")
        body = {
            "kind": "sales", "invoice": str(sale.pk), "date": "2026-11-02", "reason": "Wrong size", "warehouse": None,
            "lines": [{"item": str(sale.items.get().pk), "quantity": "1"}],
        }  # fmt: skip
        changed = self.client.put(f"{RETURNS}{document['id']}/", body, format="json").data
        self.assertEqual((changed["total_amount"], changed["reason"], len(changed["lines"])), ("20.00", "Wrong size", 1))
        self.assertEqual(self.client.delete(f"{RETURNS}{document['id']}/").status_code, 204)
        self.write(sale, "1", date="2026-01-01", code=400)
        self.write(self.sale(post=False), "1", code=400)

    # --- Purchases ---

    def test_goods_go_back_to_the_supplier(self):
        self.register()
        self.supplier.tax_number = "300000000000003"
        self.supplier.save()
        purchase = self.purchase((self.product, "10", "12"), shipping_cost=D("30"))  # 120 + 30, average becomes 10.45
        self.product.refresh_from_db()
        average = self.product.average_cost
        posted = self.post(self.write(purchase, "4", kind="purchases"))
        self.assertEqual((posted["number"], posted["net_amount"], posted["tax_amount"]), ("DN-00001", "48.00", "7.20"))
        cost = (4 * average).quantize(D("0.01"))
        lines = self.entry_of(posted)
        self.assertEqual((lines["2001"], lines["1004"], lines[self.role("vat_input")]), ("55.20", f"-{cost}", "-7.20"))
        self.assertEqual(self.stock_of(), D("106"))
        purchase.refresh_from_db()
        self.assertEqual(purchase.amount_due, D("172.50") - D("55.20"))

    # --- Who ---

    def test_roles_and_branches(self):
        sale = self.sale()
        document = self.write(sale, "1")
        self.as_user(self.person("rep", ROLE_SALES_USER))
        self.write(sale, "1")
        self.post(document, 403)
        self.as_user(self.person("buyer", ROLE_PURCHASE_USER))
        self.assertEqual(self.client.get(RETURNS, {"kind": "sales"}).status_code, 403)
        self.assertEqual(self.client.get(f"{RETURNS}{document['id']}/").status_code, 403)
        self.write(sale, "1", code=403)
        self.as_user(self.person("accountant", ROLE_ACCOUNTANT))
        listed = self.client.get(RETURNS, {"kind": "sales", "invoice": str(sale.pk), "search": "customer"}).data
        self.assertEqual(listed["count"], 2)
        other = Branch.objects.create(company=self.company, name="Jeddah")
        self.as_user(self.person("far", ROLE_SALES_USER, branch=other))
        self.write(sale, "1", code=400)
        self.assertEqual(self.client.get(f"{RETURNS}{document['id']}/").status_code, 404)


class KindTests(ErpTestCase):
    def test_the_kind_that_is_written_decides(self):
        purchase = self.purchase()
        body = {
            "kind": "purchases", "invoice": str(purchase.pk), "date": "2026-10-20", "reason": "x",
            "warehouse": str(self.warehouse.pk), "lines": [{"item": str(purchase.items.get().pk), "quantity": "1"}],
        }  # fmt: skip
        client = self.as_user(self.person("vendor", ROLE_SALES_USER))
        for path in ("/api/returns/?kind=sales", "/api/returns/"):
            self.assertEqual(client.post(path, body, format="json").status_code, 403)
