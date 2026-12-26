from decimal import Decimal

from django.test import override_settings

from apps.core.models.company import Branch
from apps.core.tests.erp import ErpTestCase
from apps.inventory.models import Warehouse
from apps.orders.models import Order
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_PURCHASE_MANAGER, ROLE_PURCHASE_USER, ROLE_SALES_USER

D = Decimal


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class OrderTests(ErpTestCase):
    def body(self, kind="sales", *lines, **fields):
        return {
            "kind": kind,
            "branch": str(self.branch.pk),
            "partner": str((self.customer if kind == "sales" else self.supplier).pk),
            "warehouse": str(self.warehouse.pk),
            "date": "2026-11-01",
            "lines": [
                {"product": str(p.pk), "quantity": q, "unit_price": price}
                for p, q, price in lines or [(self.product, "10", "20")]
            ],
            **fields,
        }

    def order(self, kind="sales", *lines, opened=True, **fields):
        made = self.client.post("/api/orders/", self.body(kind, *lines, **fields), format="json")
        self.assertEqual(made.status_code, 201, made.data)
        if opened:
            self.act(made.data["id"], "open")
        return self.read(made.data["id"])

    def read(self, pk):
        return self.client.get(f"/api/orders/{pk}/").data

    def act(self, pk, step, body=None, code=200):
        reply = self.client.post(f"/api/orders/{pk}/{step}/", body or {}, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def invoice(self, order, *quantities, code=201):
        lines = [{"line": line["id"], "quantity": q} for line, q in zip(order["lines"], quantities, strict=False) if q]
        return self.act(order["id"], "invoice", {"lines": lines}, code)

    def test_a_quotation_moves_nothing(self):
        order = self.order()
        self.assertEqual((order["number"], order["status"], order["progress"]), ("QT-00001", "open", "none"))
        self.assertEqual((order["total_amount"], self.stock_of()), ("200.00", D("100")))
        self.assertFalse(SalesInvoice.objects.exists())

    def test_a_quotation_becomes_an_invoice(self):
        order = self.order("sales", (self.product, "10", "18.50"), notes="Delivery in a week")
        made = self.invoice(order, "10")
        invoice = SalesInvoice.objects.get(pk=made["invoice"])
        self.assertEqual((invoice.status, invoice.total_amount, invoice.customer), ("draft", D("185.00"), self.customer))
        self.assertEqual((str(invoice.date), invoice.notes, invoice.created_by), ("2026-11-15", "Delivery in a week", self.admin))
        order = self.read(order["id"])
        self.assertEqual((order["progress"], order["lines"][0]["left"]), ("all", "0.00"))
        self.assertEqual(order["invoices"][0]["number"], invoice.invoice_number)
        self.assertEqual(self.client.post(f"/api/sales/invoices/{invoice.pk}/post/").status_code, 200)
        self.assertEqual(self.stock_of(), D("90"))

    def test_an_order_arrives_in_pieces(self):
        order = self.order("purchases", (self.product, "10", "10"))
        first = self.invoice(order, "4")
        order = self.read(order["id"])
        self.assertEqual((order["progress"], order["lines"][0]["invoiced"], order["lines"][0]["left"]), ("some", "4.00", "6.00"))
        self.assertIn("Only 6.00", str(self.invoice(order, "7", code=400)))
        self.client.post(f"/api/purchases/invoices/{first['invoice']}/post/")
        self.assertEqual(self.stock_of(), D("104"))
        self.invoice(order, "6")
        self.assertEqual(self.read(order["id"])["progress"], "all")

    def test_the_order_follows_its_invoices(self):
        order = self.order()
        made = self.invoice(order, "10")
        item = SalesInvoice.objects.get(pk=made["invoice"]).items.get()
        self.client.patch(f"/api/sales/invoice-items/{item.pk}/", {"quantity": "7"}, format="json")
        self.assertEqual(self.read(order["id"])["lines"][0]["left"], "3.00")
        self.assertEqual(self.client.delete(f"/api/sales/invoices/{made['invoice']}/").status_code, 204)
        order = self.read(order["id"])
        self.assertEqual((order["lines"][0]["left"], order["invoices"]), ("10.00", []))
        again = self.invoice(order, "10")
        self.client.post(f"/api/sales/invoices/{again['invoice']}/post/")
        self.client.post(f"/api/sales/invoices/{again['invoice']}/cancel/", {"reason": "x"}, format="json")
        order = self.read(order["id"])
        self.assertEqual((order["lines"][0]["left"], order["invoices"][0]["status"]), ("10.00", "cancelled"))

    def test_discounts_and_vat_add_up_over_the_invoices(self):
        self.company.vat_registered = True
        self.company.save()
        other = self.new_product("Valve")
        order = self.order(
            "sales", (self.product, "3", "33.33"), (other, "7", "9.99"), discount_amount="10", notes="",
        )  # fmt: skip
        whole = D(order["net_amount"])
        self.assertEqual(whole, D("159.92"))
        made = [self.invoice(order, "1", "2"), self.invoice(order, "1", None), self.invoice(order, "1", "5")]
        invoices = [SalesInvoice.objects.get(pk=m["invoice"]) for m in made]
        self.assertEqual(sum(i.discount_amount for i in invoices), D("10.00"))
        self.assertEqual(sum(i.net_amount for i in invoices), whole)
        self.assertEqual(self.read(order["id"])["progress"], "all")

    def test_changing_what_was_sent(self):
        order = self.order()
        url = f"/api/orders/{order['id']}/"
        self.assertEqual(self.client.put(url, self.body(), format="json").status_code, 409)
        self.act(order["id"], "draft")
        changed = self.client.put(url, self.body("sales", (self.product, "5", "20")), format="json")
        self.assertEqual((changed.data["total_amount"], changed.data["number"]), ("100.00", "QT-00001"))
        self.act(order["id"], "open")
        self.invoice(self.read(order["id"]), "1")
        self.assertIn("cannot be changed", str(self.act(order["id"], "draft", code=400)))
        self.assertEqual(self.client.delete(url).status_code, 409)

    def test_closing(self):
        order = self.order()
        closed = self.act(order["id"], "close", {"reason": "Too expensive"})
        self.assertEqual((closed["status"], closed["closing_reason"]), ("closed", "Too expensive"))
        self.invoice(order, "1", code=409)

    def test_the_list(self):
        self.order(opened=False)
        late = self.order(until="2026-11-10")
        self.invoice(self.order(), "10")
        self.act(self.order()["id"], "close")
        count = {}
        for state in ("draft", "open", "done", "closed"):
            rows = self.client.get("/api/orders/", {"kind": "sales", "state": state}).data["results"]
            count[state] = [(r["number"], r["is_past"]) for r in rows]
        self.assertEqual(
            count, {"draft": [("QT-00001", False)], "open": [(late["number"], True)], "done": [("QT-00003", False)], "closed": [("QT-00004", False)]},
        )  # fmt: skip
        self.assertEqual(self.client.get("/api/orders/", {"kind": "purchases"}).data["count"], 0)
        with self.assertNumQueries(5):
            self.client.get("/api/orders/", {"kind": "sales"})

    def test_what_is_refused(self):
        def refused(**fields):
            return self.client.post("/api/orders/", self.body(**fields), format="json").status_code == 400

        self.assertTrue(refused(until="2026-10-01"))
        self.assertTrue(refused(partner=str(self.supplier.pk)))
        self.assertTrue(refused(discount_amount="201"))
        self.assertTrue(refused(lines=[]))
        twice = {"product": str(self.product.pk), "quantity": "1", "unit_price": "1"}
        self.assertTrue(refused(lines=[twice, twice]))
        self.assertFalse(Order.objects.exists())

    def test_who(self):
        order = self.order("purchases", opened=False)
        self.as_user(self.person("buyer", ROLE_PURCHASE_USER))
        self.act(order["id"], "open", code=403)
        self.as_user(self.person("head", ROLE_PURCHASE_MANAGER))
        self.act(order["id"], "open")
        self.as_user(self.person("rep", ROLE_SALES_USER))
        self.assertEqual(self.client.get(f"/api/orders/{order['id']}/").status_code, 403)
        self.order("sales")  # sends their own quotation
        self.as_user(self.person("books", ROLE_ACCOUNTANT))
        self.act(order["id"], "invoice", {"lines": []}, code=403)
        self.assertEqual(self.client.get("/api/orders/", {"kind": "purchases"}).status_code, 200)
        self.assertEqual(self.client.get("/api/orders/").status_code, 403)

    def test_another_branch(self):
        order = self.order()
        jeddah = Branch.objects.create(company=self.company, name="Jeddah")
        there = Warehouse.objects.create(company=self.company, branch=jeddah, name="West")
        body = {"warehouse": str(there.pk), "lines": [{"line": order["lines"][0]["id"], "quantity": "1"}]}
        self.act(order["id"], "invoice", body, code=400)
        self.as_user(self.person("west", ROLE_SALES_USER, branch=jeddah))
        self.assertEqual(self.client.get(f"/api/orders/{order['id']}/").status_code, 404)

    def test_a_purchase_needs_a_warehouse(self):
        order = self.order("purchases", warehouse=None)
        self.assertIn("warehouse", self.invoice(order, "1", code=400))
        self.assertFalse(PurchaseInvoice.objects.exists())
