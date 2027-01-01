"""Details of products and customers, a customer the company stopped selling to, and reports on the stock (FEAT-006)."""

from decimal import Decimal

from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.exceptions import ValidationError

from apps.core.models.audit import AuditLog
from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpTestCase
from apps.inventory.api.serializers.master_data import ProductSerializer
from apps.inventory.models import Product, ProductAttribute, StockBalance, StockTransaction, Warehouse
from apps.inventory.services.stock_service import StockService
from apps.partners.models import DeliveryPlace, Partner, PartnerCategory
from apps.sales.models import PriceChange, SalesInvoice
from apps.users.roles import ROLE_AUDITOR, ROLE_INVENTORY_MANAGER, ROLE_INVENTORY_USER, ROLE_SALES_MANAGER, ROLE_SALES_USER

D = Decimal
PRODUCTS, REPORTS = "/api/inventory/products/", "/api/inventory/reports/"
PARTNERS = "/api/partners/partners/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-20")
class Case(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.seller = cls.person("seller", ROLE_SALES_USER)
        cls.head = cls.person("head", ROLE_SALES_MANAGER)
        cls.other = Company.objects.create(name="Other")

    def send(self, method, path, body=None, status=200, by=None):
        reply = getattr(self.as_user(by or self.admin), method)(path, body, format="json")
        self.client.force_authenticate(self.admin)
        self.assertEqual(reply.status_code, status, getattr(reply, "data", ""))
        return getattr(reply, "data", None)

    def read(self, path, by=None, status=200, **params):
        reply = self.as_user(by or self.admin).get(path, params)
        self.client.force_authenticate(self.admin)
        self.assertEqual(reply.status_code, status, reply.data)
        return reply.data


class ProductDetailTests(Case):
    def test_details_and_their_filters(self):
        volts = self.send("post", "/api/inventory/product-attributes/", {"name": "Voltage"}, 201)
        path = f"{PRODUCTS}{self.product.pk}/"
        body = {
            "part_number": "PN-77", "brand": "Bosch", "origin_country": "Germany", "size": "L", "color": "Blue",
            "main_supplier": str(self.supplier.pk), "maximum_stock": "50", "attributes": {volts["id"]: "220"},
        }  # fmt: skip
        saved = self.send("patch", path, body)
        self.assertEqual((saved["main_supplier_name"], saved["attributes"]), (self.supplier.name, {volts["id"]: "220"}))
        self.new_product("Tape")
        for query in (
            {"search": "pn-77"}, {"search": "bosch"}, {"brand": "Bosch"}, {"color": "Blue", "size": "L"},
            {"main_supplier": str(self.supplier.pk)}, {"attribute": f"{volts['id']}:220"},
        ):  # fmt: skip
            with self.subTest(query=query):
                self.assertEqual([row["id"] for row in self.read(PRODUCTS, **query)], [str(self.product.pk)])
        self.assertEqual(self.read(PRODUCTS, attribute=f"{volts['id']}:110"), [])
        self.read(PRODUCTS, attribute="x", status=400)
        values = self.read(PRODUCTS + "values/")
        self.assertEqual([row["value"] for name in ("brand", volts["id"]) for row in values[name]], ["Bosch", "220"])
        self.assertEqual(self.send("patch", path, {"name": "Pump"})["attributes"], {volts["id"]: "220"})
        self.assertEqual(self.send("patch", path, {"attributes": {volts["id"]: ""}})["attributes"], {})

    def test_what_belongs_to_another_company(self):
        strange = ProductAttribute.objects.create(company=self.other, name="Theirs")
        far = Partner.objects.create(company=self.other, name="Far", partner_type="supplier")
        path = f"{PRODUCTS}{self.product.pk}/"
        self.assertIn("attributes", self.send("patch", path, {"attributes": {str(strange.pk): "1"}}, 400))
        self.assertIn("main_supplier", self.send("patch", path, {"main_supplier": str(far.pk)}, 400))
        self.assertIn("main_supplier", self.send("patch", path, {"main_supplier": str(self.customer.pk)}, 400))
        self.read(f"/api/inventory/product-attributes/{strange.pk}/", status=404)
        category = PartnerCategory.objects.create(company=self.other, name="Theirs")
        self.assertIn("category", self.send("patch", f"{PARTNERS}{self.customer.pk}/", {"category": str(category.pk)}, 400))
        self.assertIn("partner", self.send("post", "/api/partners/places/", {"partner": str(far.pk), "name": "X"}, 400))

    def test_who_writes_them(self):
        self.send("post", "/api/inventory/product-attributes/", {"name": "Voltage"}, 403, by=self.seller)
        self.read("/api/inventory/product-attributes/", by=self.seller)

    def test_the_list_of_products_asks_the_same_number_of_queries(self):
        counts = []
        for n in range(2):
            with CaptureQueriesContext(connection) as asked:
                self.read(PRODUCTS, page=1)
            counts.append(len(asked))
            for m in range(3):
                self.new_product(f"Product {n}{m}")
        self.assertEqual(*counts)


class CustomerTests(Case):
    def draft(self, status=201, by=None, **fields):
        body = {"customer": str(self.customer.pk), "warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk), **fields}
        return self.send("post", "/api/sales/invoices/", body, status, by)

    def stop(self, reason="Three unpaid invoices"):
        self.send("patch", f"{PARTNERS}{self.customer.pk}/", {"sales_stopped": True, "sales_stopped_reason": reason}, by=self.head)

    def test_no_sale_to_a_customer_who_is_stopped(self):
        open_draft = self.sale(post=False)
        quote = {
            "kind": "sales", "partner": str(self.customer.pk), "branch": str(self.branch.pk), "date": "2026-11-20",
            "warehouse": str(self.warehouse.pk), "lines": [{"product": str(self.product.pk), "quantity": "1", "unit_price": "9"}],
        }  # fmt: skip
        sent = self.send("post", "/api/orders/", quote, 201)
        self.send("post", f"/api/orders/{sent['id']}/open/")
        written = self.send("post", "/api/orders/", quote, 201)
        self.stop()
        self.assertIn("Three unpaid", str(self.draft(400)["customer"]))
        self.assertIn("stopped", str(self.send("post", f"/api/sales/invoices/{open_draft.pk}/post/", None, 400)))
        self.send("post", "/api/orders/", quote, 400)
        self.send("post", f"/api/orders/{written['id']}/open/", None, 400)
        lines = {"lines": [{"line": sent["lines"][0]["id"], "quantity": "1"}]}
        self.send("post", f"/api/orders/{sent['id']}/invoice/", lines, 400)
        # The draft can still be changed, and given to somebody else.
        self.send("patch", f"/api/sales/invoices/{open_draft.pk}/", {"notes": "x", "customer": str(self.customer.pk)})
        self.assertEqual(SalesInvoice.objects.filter(status="posted").count(), 0)

    def test_an_old_sale_can_be_paid_and_returned(self):
        invoice = self.sale()
        self.stop()
        body = {
            "kind": "sales", "invoice": str(invoice.pk), "date": "2026-11-20", "reason": "x", "warehouse": str(self.warehouse.pk),
            "lines": [{"item": str(invoice.items.get().pk), "quantity": "1"}],
        }  # fmt: skip
        self.send("post", f"/api/returns/{self.send('post', '/api/returns/', body, 201)['id']}/post/")

    def test_who_stops_a_customer(self):
        path = f"{PARTNERS}{self.customer.pk}/"
        self.assertIn("sales_stopped", self.send("patch", path, {"sales_stopped": True}, 400, by=self.seller))
        self.stop()
        self.assertIn("sales_stopped", self.send("patch", path, {"sales_stopped": False}, 400, by=self.seller))
        self.assertTrue(self.send("patch", path, {"sales_stopped": True, "phone": "1"}, by=self.seller)["sales_stopped"])
        self.assertEqual(len(self.read(PARTNERS, sales_stopped="true")), 1)

    def test_categories_and_places(self):
        made = self.send("post", "/api/partners/categories/", {"name": "Hospitals"}, 201, by=self.seller)
        path = f"{PARTNERS}{self.customer.pk}/"
        self.assertEqual(self.send("patch", path, {"category": made["id"]}, by=self.seller)["category_name"], "Hospitals")
        self.assertEqual([row["id"] for row in self.read(PARTNERS, category=made["id"])], [str(self.customer.pk)])
        self.assertIn("Close", str(self.send("delete", f"/api/partners/categories/{made['id']}/", None, 400)))
        place = {"partner": str(self.customer.pk), "name": "North branch", "address": "King Rd", "phone": "0500000000"}
        self.send("post", "/api/partners/places/", place, 201, by=self.seller)
        self.assertIn("name", self.send("post", "/api/partners/places/", place, 400))
        self.assertEqual(len(self.read("/api/partners/places/", partner=str(self.customer.pk))), 1)
        self.assertIn("partner", self.send("post", "/api/partners/places/", {**place, "partner": str(self.supplier.pk)}, 400))
        self.assertEqual(DeliveryPlace.objects.count(), 1)

    def test_what_a_customer_bought(self):
        first = self.sale((self.product, "2", "20"), date="2026-10-01")
        last = self.sale((self.product, "3", "25"), date="2026-10-15")
        self.sale(date="2026-10-16", post=False)
        body = {
            "kind": "sales", "invoice": str(last.pk), "date": "2026-11-20", "reason": "x", "warehouse": None,
            "lines": [{"item": str(last.items.get().pk), "quantity": "1"}],
        }  # fmt: skip
        self.send("post", f"/api/returns/{self.send('post', '/api/returns/', body, 201)['id']}/post/")
        path = f"{PARTNERS}{self.customer.pk}/bought/"
        rows = self.read(path, by=self.seller)["results"]
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual((row["quantity"], row["total"], row["last_price"], str(row["last_date"])), ("4.00", "90.00", "25.00", "2026-10-15"))
        self.assertNotEqual(str(first.pk), row["last_invoice"])
        far = Branch.objects.create(company=self.company, name="Far")
        self.assertEqual(self.read(path, by=self.person("far", ROLE_SALES_USER, branch=far))["count"], 0)
        self.read(path, by=self.person("keeper", ROLE_INVENTORY_USER), status=403)


class StockReportTests(Case):
    def document(self, kind, quantity, date, product=None, to=None, cost="10", reference=""):
        document = StockTransaction.objects.create(
            company=self.company, transaction_type=kind, source_warehouse=self.warehouse, destination_warehouse=to, date=date, reference=reference
        )
        StockService.create_movement(document, product or self.goods, D(quantity), D(cost))
        StockService.post_transaction(document, user=self.admin)
        return document

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.goods = cls.new_product("Goods")
        cls.second = Warehouse.objects.create(company=cls.company, branch=cls.branch, name="Second")

    def rows(self, report, by=None, **params):
        rows = self.read(f"{REPORTS}{report}/", by=by, **params)["results"]
        return [row for row in rows if row["product"] == str(self.goods.pk)]

    def test_over_the_maximum(self):
        self.document("IN", "60", "2026-10-01")
        self.assertEqual(self.rows("over-maximum"), [])
        Product.objects.filter(pk=self.goods.pk).update(maximum_stock=50)
        row = self.rows("over-maximum")[0]
        self.assertEqual((row["excess"], row["value"]), ("10.00", "100.00"))
        self.assertIsNone(self.rows("over-maximum", by=self.seller, ordering="value")[0]["value"])

    def test_the_stock_of_a_past_day(self):
        self.document("IN", "10", "2026-10-01")
        self.document("OUT", "3", "2026-10-05")
        self.document("TRANSFER", "2", "2026-10-07", to=self.second)

        def at(day):
            return {row["warehouse_name"]: row["quantity"] for row in self.rows("stock-at", date=day)}

        self.assertEqual(at("2026-09-30"), {})
        self.assertEqual(at("2026-10-04"), {self.warehouse.name: "10.00"})
        self.assertEqual(at("2026-10-07"), {self.warehouse.name: "5.00", "Second": "2.00"})
        self.read(f"{REPORTS}stock-at/", status=400)
        self.read(f"{REPORTS}stock-at/", date="2026-11-21", status=400)

    def test_the_age_of_the_stock(self):
        """13 came in and 5 left: the oldest 5 are taken to be the ones that left."""
        self.document("IN", "6", "2026-03-01")
        self.document("IN", "7", "2026-11-01")
        self.document("OUT", "5", "2026-11-02")
        row = self.rows("stock-age")[0]
        self.assertEqual((row["quantity"], row["d30"], row["older"], row["oldest"]), ("8.00", "7.00", "1.00", "2026-03-01"))
        self.assertEqual((row["value"], row["old_value"]), ("80.00", "10.00"))
        self.document("TRANSFER", "4", "2026-10-01", to=self.second)
        moved = next(row for row in self.rows("stock-age") if row["warehouse_name"] == "Second")
        self.assertEqual((moved["d60"], moved["oldest"]), ("4.00", "2026-10-01"))

    def test_goods_that_nobody_bought(self):
        self.document("IN", "9", "2026-01-01")
        self.assertEqual(self.rows("not-sold")[0]["last_sale"], None)
        self.sale((self.goods, "1", "20"), date="2026-10-01")
        self.assertEqual(self.rows("not-sold"), [])
        row = self.rows("not-sold", days="30")[0]
        self.assertEqual((row["last_sale"], row["idle_days"], row["quantity"]), ("2026-10-01", 50, "8.00"))
        self.read(f"{REPORTS}not-sold/", days="0", status=400)

    def test_moving_idle_goods_in_the_branch_does_not_hide_them(self):
        self.document("IN", "10", "2026-01-01")
        self.document("TRANSFER", "10", "2026-11-10", to=self.second)
        self.assertEqual([row["warehouse_name"] for row in self.rows("not-sold")], ["Second"])

    def test_goods_that_went_back_to_the_supplier_make_nothing_new(self):
        self.document("IN", "100", "2026-01-01")
        bill = self.purchase((self.goods, "30", "10"), invoice_date="2026-11-10")
        for quantity, recent in (("20", "10.00"), ("10", "0.00")):
            body = {"kind": "purchases", "invoice": str(bill.pk), "date": "2026-11-12", "reason": "x", "warehouse": str(self.warehouse.pk), "lines": [{"item": str(bill.items.get().pk), "quantity": quantity}]}
            made = self.send("post", "/api/returns/", body, 201)
            self.send("post", f"/api/returns/{made['id']}/post/")
            row = self.rows("stock-age")[0]
            self.assertEqual((row["d30"], row["older"]), (recent, "100.00"))

    def test_a_reference_that_a_person_wrote_is_no_cancellation(self):
        self.document("IN", "5", "2026-11-10", reference="REV-2026/7")
        self.assertEqual(self.rows("stock-age")[0]["d30"], "5.00")

    def test_a_detail_that_was_deleted_meanwhile(self):
        detail = self.send("post", "/api/inventory/product-attributes/", {"name": "Voltage"}, 201)["id"]
        write = ProductSerializer._with_details
        ProductAttribute.objects.filter(pk=detail).delete()
        with self.assertRaises(ValidationError):
            write(self.goods, {detail: "220"})

    def test_a_balance_that_is_not_its_movements(self):
        self.document("IN", "9", "2026-01-01")
        self.assertEqual(self.rows("differences"), [])
        StockBalance.objects.filter(product=self.goods).update(quantity=D("7"))
        row = self.rows("differences")[0]
        self.assertEqual((row["quantity"], row["moved"], row["difference"]), ("7.00", "9.00", "-2.00"))
        self.read(f"{REPORTS}differences/", by=self.seller, status=403)

    def test_another_branch_and_another_company(self):
        self.document("IN", "60", "2026-01-01")
        Product.objects.filter(pk=self.goods.pk).update(maximum_stock=1)
        StockBalance.objects.filter(product=self.goods).update(quantity=D("59"))
        far = Branch.objects.create(company=self.company, name="Far")
        near, away = self.person("near", ROLE_AUDITOR), self.person("away", ROLE_INVENTORY_USER, branch=far)
        stranger = self.person("stranger", ROLE_AUDITOR)
        type(stranger).objects.filter(pk=stranger.pk).update(company=self.other, branch=None)
        stranger = type(stranger).objects.get(pk=stranger.pk)
        for report, params in (
            ("over-maximum", {}), ("stock-at", {"date": "2026-11-01"}), ("stock-age", {}), ("not-sold", {}), ("differences", {}),
        ):  # fmt: skip
            with self.subTest(report=report):
                self.assertTrue(self.rows(report, by=near, **params))
                self.assertEqual(self.rows(report, by=away, **params), [])
                self.assertEqual(self.read(f"{REPORTS}{report}/", by=stranger, **params)["count"], 0)
                self.read(f"{REPORTS}{report}/", by=away, status=400, warehouse=str(self.warehouse.pk), **params)


class SecurityTests(Case):
    """What the security review of FEAT-006 found."""

    def test_who_is_told_who_supplies_a_product(self):
        Product.objects.filter(pk=self.product.pk).update(main_supplier=self.supplier)
        seller = self.person("vendor", ROLE_SALES_USER)
        path = f"{PRODUCTS}{self.product.pk}/"
        self.assertEqual(self.read(path)["main_supplier_name"], "Supplier")
        seen = self.read(path, by=seller)
        self.assertEqual((seen["main_supplier"], seen["main_supplier_name"]), (None, None))
        self.assertNotIn("main_supplier", self.read(PRODUCTS + "values/", by=seller))
        self.new_product("Tape")
        self.assertEqual(len(self.read(PRODUCTS, by=seller, main_supplier=str(self.supplier.pk))), 2)

    def test_a_customer_who_was_stopped_and_deleted(self):
        draft = self.sale(post=False)
        Partner.objects.filter(pk=self.customer.pk).update(sales_stopped=True, is_deleted=True)
        self.assertEqual(self.client.post(f"/api/sales/invoices/{draft.pk}/post/").status_code, 400)

    def test_a_supplier_who_was_deleted_does_not_block_the_product(self):
        Product.objects.filter(pk=self.product.pk).update(main_supplier=self.supplier)
        Partner.objects.filter(pk=self.supplier.pk).update(is_deleted=True)
        path, body = f"{PRODUCTS}{self.product.pk}/", {"name": "Pump 2", "main_supplier": str(self.supplier.pk)}
        self.assertEqual(self.client.patch(path, body, format="json").status_code, 200)
        other = self.new_product("Other")
        self.assertEqual(self.client.patch(f"{PRODUCTS}{other.pk}/", body, format="json").status_code, 400)

    def test_a_value_with_a_nul(self):
        for name in ("brand", "size", "color", "origin_country"):
            self.assertEqual(self.client.get(f"{PRODUCTS}?{name}=a%00b").status_code, 200)

    def test_details_are_in_the_activity_log(self):
        detail = self.client.post("/api/inventory/product-attributes/", {"name": "Voltage"}).data["id"]
        path = f"{PRODUCTS}{self.product.pk}/"
        self.client.patch(path, {"attributes": {detail: "220"}}, format="json")
        self.client.patch(path, {"attributes": {detail: "220"}}, format="json")
        self.client.delete(f"/api/inventory/product-attributes/{detail}/")
        place = self.client.post("/api/partners/places/", {"partner": str(self.customer.pk), "name": "Olaya"}).data["id"]
        self.client.delete(f"/api/partners/places/{place}/")
        rows = {row["kind"]: row for row in self.read("/api/activity/")["rows"]}
        self.assertEqual((rows["product_attribute"]["name"], rows["delivery_place"]["name"]), ("Voltage", "Olaya"))
        told = AuditLog.objects.filter(object_id=str(self.product.pk), changes__has_key="detail:Voltage")
        self.assertEqual([row.changes["detail:Voltage"] for row in told], [{"old": "", "new": "220"}])


class ReviewTests(Case):
    """What the code review of FEAT-006 found."""

    def age(self, product):
        rows = {row["product"]: row for row in self.read(REPORTS + "stock-age/")["results"]}
        return rows[str(product.pk)]["d30"], rows[str(product.pk)]["older"]

    def old_stock(self, name="Tube"):
        """Ten pieces that came in on the first day of the year."""
        product = self.new_product(name, cost="10")
        self.purchase((product, "10", "10"), invoice_date="2026-01-01")
        return product

    def test_a_cancelled_document_does_not_make_old_stock_new(self):
        product = self.old_stock()
        self.assertEqual(self.age(product), ("0.00", "10.00"))
        purchase = self.purchase((product, "10", "10"), invoice_date="2026-11-10")
        self.assertEqual(self.age(product), ("10.00", "10.00"))
        self.send("post", f"/api/purchases/invoices/{purchase.pk}/cancel/", {})
        sale = self.sale((product, "10", "20"), date="2026-11-11")
        self.send("post", f"/api/sales/invoices/{sale.pk}/cancel/", {})
        self.assertEqual(self.age(product), ("0.00", "10.00"))
        issue = StockTransaction.objects.create(company=self.company, transaction_type="OUT", source_warehouse=self.warehouse, date="2026-11-12")
        StockService.create_movement(issue, product, D("10"))
        self.send("post", f"/api/inventory/stock-transactions/{issue.pk}/post/")
        self.send("post", f"/api/inventory/stock-transactions/{issue.pk}/cancel/", {}, 201)
        self.assertEqual(self.age(product), ("0.00", "10.00"))

    def test_goods_that_a_customer_brought_back_are_not_new(self):
        product = self.old_stock()
        sale = self.sale((product, "4", "20"), date="2026-11-11")
        body = {"kind": "sales", "invoice": str(sale.pk), "date": "2026-11-12", "reason": "x", "warehouse": str(self.warehouse.pk), "lines": [{"item": str(sale.items.get().pk), "quantity": "4"}]}
        pk = self.send("post", "/api/returns/", body, 201)["id"]
        self.assertEqual(len(self.read(f"{PARTNERS}{self.customer.pk}/bought/")["results"]), 1)
        self.send("post", f"/api/returns/{pk}/post/")
        self.assertEqual(self.age(product), ("0.00", "10.00"))
        # And they were not bought.
        self.assertEqual(self.read(f"{PARTNERS}{self.customer.pk}/bought/")["results"], [])

    def test_search_in_what_a_customer_bought(self):
        self.sale()
        path = f"{PARTNERS}{self.customer.pk}/bought/"
        self.assertEqual([len(self.read(path, search=text)["results"]) for text in ("pump", "Customer")], [1, 0])

    def test_new_goods_are_not_idle(self):
        old, new = self.old_stock(), self.new_product("Fresh")
        self.purchase((new, "5", "1"), invoice_date="2026-11-15")
        rows = {row["name"]: row["last_receipt"] for row in self.read(REPORTS + "not-sold/", days="90")["results"]}
        self.assertEqual((rows.get(old.name), "Fresh" in rows), ("2026-01-01", False))

    def test_the_past_does_not_change_when_a_product_is_deleted(self):
        product = self.old_stock()
        self.sale((product, "10", "20"), date="2026-11-01")
        Product.objects.filter(pk=product.pk).update(is_deleted=True)
        self.assertIn(product.name, [row["name"] for row in self.read(REPORTS + "stock-at/", date="2026-10-15")["results"]])

    def test_who_changes_products_chooses_the_supplier(self):
        keeper = self.person("keeper", ROLE_INVENTORY_MANAGER)
        self.assertEqual([row["name"] for row in self.read(PRODUCTS + "suppliers/", by=keeper, search="supp")], ["Supplier"])
        self.assertEqual(self.read(PRODUCTS + "suppliers/", by=keeper, search="Customer"), [])
        self.read(PRODUCTS + "suppliers/", by=self.seller, status=403)

    def test_deleted_partners_hold_no_category(self):
        shops = PartnerCategory.objects.create(company=self.company, name="Shops")
        Partner.objects.filter(pk=self.customer.pk).update(category=shops, is_deleted=True)
        self.send("delete", f"/api/partners/categories/{shops.pk}/", None, 204)


class NamesOfDetailsTests(Case):
    """A company names its details freely: also like a field of the product."""

    def test_they_hide_nothing_in_the_activity_log(self):
        path = f"{PRODUCTS}{self.product.pk}/"
        # A record from long ago, so that its changes are told.
        AuditLog.objects.filter(object_id=str(self.product.pk)).delete()
        names = {name: self.send("post", "/api/inventory/product-attributes/", {"name": name}, 201)["id"] for name in ("sale_price", "unit_id", "average_cost", "label")}
        self.send("patch", path, {"sale_price": "1.00", "attributes": {names["sale_price"]: "20.00", names["unit_id"]: "220", names["average_cost"]: "5", names["label"]: "x"}})
        row = next(row for row in self.read("/api/activity/", kind="product")["rows"])
        told = {(change["field"], change["label"]): change["new"] for change in row["changes"]}
        self.assertEqual(told[("sale_price", str(Product._meta.get_field("sale_price").verbose_name))], "1.00")
        self.assertEqual({label for field, label in told if field.startswith("detail:")}, set(names))

    def test_the_supplier_of_a_change_of_prices(self):
        change = PriceChange.objects.create(company=self.company, supplier_name="Supplier", method="percent", value=1, rounding=1)
        path = "/api/sales/price-changes/"
        self.assertEqual(self.read(path, search="supplier")["results"][0]["supplier_name"], "Supplier")
        self.assertIsNone(self.read(f"{path}{change.pk}/", by=self.seller)["supplier_name"])
        self.assertEqual(self.read(path, by=self.seller, search="supplier")["count"], 0)
        # Also in the reply of the change itself, and when one is opened.
        Product.objects.filter(pk=self.product.pk).update(main_supplier=self.supplier)
        body = {"supplier": str(self.supplier.pk), "method": "percent", "value": "5", "rounding": "0.01"}
        seen = self.send("post", path + "preview/", body)
        made = self.send("post", path, {**body, "token": seen["token"]}, 201)
        self.assertEqual(made["supplier_name"], self.supplier.name)
        self.assertEqual(self.read(f"{path}{made['id']}/")["supplier_name"], self.supplier.name)
