"""Serial numbers and batches with an expiry date, through every document that moves stock (FEAT-007)."""

from datetime import date
from decimal import Decimal
from importlib import import_module
from io import StringIO

from django.core.management import call_command
from django.db import IntegrityError, connection, transaction
from django.test import override_settings
from django.test.utils import CaptureQueriesContext

from apps.core.models.audit import AuditLog
from apps.core.models.company import Branch, Company
from apps.core.services import activity
from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.inventory.models import LotBalance, MovementLot, Product, StockBalance, StockLot, StockMovement, StockTransaction, Warehouse
from apps.inventory.services import lots
from apps.notifications import daily
from apps.notifications.models import Notification
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice
from apps.users.roles import ROLE_INVENTORY_MANAGER, ROLE_INVENTORY_USER, ROLE_SALES_MANAGER, ROLE_SALES_USER

D = Decimal
LOTS, STOCK, LINES = "/api/inventory/lots/", "/api/inventory/stock-transactions/", "/api/inventory/stock-movements/"
SERIAL, BATCH = {"tracking": "serial"}, {"tracking": "batch"}
TODAY = "2026-11-20"


def names(*numbers, **dates):
    return [{"number": number, "quantity": "1", **dates} for number in numbers]


def batch(number, quantity, expires=None, made=None):
    return {"number": number, "quantity": quantity, "expires_on": expires, "made_on": made}


class Helpers:
    def send(self, method, path, body=None, status=200, by=None):
        reply = getattr(self.as_user(by or self.admin), method)(path, body, format="json")
        self.client.force_authenticate(self.admin)
        self.assertEqual(reply.status_code, status, getattr(reply, "data", ""))
        return getattr(reply, "data", None)

    def invoice(self, kind, product, quantity, named, status=200, price="20", warehouse=None):
        """A sale or a purchase through the API, posted. Returns the record, or the refusal of the posting."""
        warehouse = warehouse or self.warehouse
        head = {"warehouse": str(warehouse.pk), "branch": str(warehouse.branch_id)}
        head |= {"customer": str(self.customer.pk), "date": TODAY} if kind == "sales" else {"supplier": str(self.supplier.pk), "invoice_date": TODAY}
        pk = self.send("post", f"/api/{kind}/invoices/", head, 201)["id"]
        self.send("post", f"/api/{kind}/invoice-items/", {"invoice": pk, "product": str(product.pk), "quantity": quantity, "unit_price": price, "lots": named}, 201)
        said = self.send("post", f"/api/{kind}/invoices/{pk}/post/", None, status)
        return (SalesInvoice if kind == "sales" else PurchaseInvoice).objects.get(pk=pk) if status == 200 else str(said)

    def buy(self, product, quantity, named, status=200, **more):
        return self.invoice("purchases", product, quantity, named, status, price="10", **more)

    def sell(self, product, quantity, named, status=200, **more):
        return self.invoice("sales", product, quantity, named, status, **more)

    def document(self, kind, product, quantity, named, status=200, to=None, reason=""):
        body = {"transaction_type": kind, "source_warehouse": str(self.warehouse.pk), "date": TODAY, "reason": reason}
        pk = self.send("post", STOCK, {**body, **({"destination_warehouse": str(to.pk)} if to else {})}, 201)["id"]
        self.send("post", LINES, {"transaction": pk, "product": str(product.pk), "quantity": quantity, "unit_cost": "10", "lots": named}, 201)
        said = self.send("post", f"{STOCK}{pk}/post/", None, status)
        return pk if status == 200 else str(said)

    def where(self, product):
        rows = LotBalance.objects.filter(lot__product=product, quantity__gt=0).order_by("lot__number")
        return {row.lot.number: (row.warehouse.name, row.quantity) for row in rows.select_related("lot", "warehouse")}

    def agrees(self, product):
        """Every piece that a warehouse holds has a number."""
        for place in Warehouse.objects.filter(company=self.company):
            self.assertEqual(lots.unnamed(product, place), 0)


@override_settings(ANALYTICS_FIXED_TODAY=TODAY)
class Case(Helpers, ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.phone = cls.new_product("Phone", **SERIAL)
        cls.milk = cls.new_product("Milk", **BATCH)
        cls.store = Warehouse.objects.create(company=cls.company, branch=cls.branch, name="Store")


class SerialTests(Case):
    def test_a_number_from_the_purchase_to_the_sale_and_back(self):
        self.assertIn("serial numbers of 'Phone' are for 2", self.buy(self.phone, "3", names("A", "B"), 400))
        purchase = self.buy(self.phone, "3", names("A", "B", "C"))
        sale = self.sell(self.phone, "2", names("A", "B"))
        self.assertEqual(self.where(self.phone), {"C": ("Main", D("1"))})
        self.assertIn("'A' of 'Phone' is not in 'Main'", self.sell(self.phone, "1", names("A"), 400))
        # The purchase cannot be taken back while two of its goods are sold.
        self.send("post", f"/api/purchases/invoices/{purchase.pk}/cancel/", {}, 400)
        self.send("post", f"/api/sales/invoices/{sale.pk}/cancel/", {})
        self.assertEqual(set(self.where(self.phone)), {"A", "B", "C"})
        self.send("post", f"/api/purchases/invoices/{purchase.pk}/cancel/", {})
        self.assertEqual((self.where(self.phone), self.stock_of(self.phone)), ({}, D("0")))
        self.agrees(self.phone)

    def test_a_number_that_is_in_stock_is_not_received_again(self):
        self.buy(self.phone, "1", names("A"))
        self.assertIn("is in stock already", self.buy(self.phone, "1", names("A"), 400, warehouse=self.store))
        self.assertIn("is not known", self.sell(self.phone, "1", names("X"), 400))
        self.assertIn("is for one piece", self.buy(self.phone, "2", [batch("B", "2")], 400))
        self.assertEqual(self.stock_of(self.phone), D("1"))

    def test_the_database_refuses_a_number_in_two_places(self):
        self.buy(self.phone, "1", names("A"))
        with self.assertRaises(IntegrityError), transaction.atomic():
            LotBalance.objects.create(lot=StockLot.objects.get(number="A"), warehouse=self.store, is_serial=True, quantity=1)

    def test_a_transfer_moves_the_number(self):
        self.buy(self.phone, "2", names("A", "B"))
        self.assertIn("are for 0", self.document("TRANSFER", self.phone, "1", [], 400, to=self.store))
        moved = self.document("TRANSFER", self.phone, "1", names("A"), to=self.store)
        self.assertEqual(self.where(self.phone), {"A": ("Store", D("1")), "B": ("Main", D("1"))})
        self.assertIn("is not in 'Main'", self.sell(self.phone, "1", names("A"), 400))
        self.send("post", f"{STOCK}{moved}/cancel/", {}, 201)
        self.assertEqual(self.where(self.phone)["A"], ("Main", D("1")))
        self.agrees(self.phone)

    def test_a_return_brings_back_what_was_sold(self):
        self.buy(self.phone, "3", names("A", "B", "C"))
        sale = self.sell(self.phone, "2", names("A", "B"))
        item = str(sale.items.get().pk)
        left = self.send("get", f"/api/returns/returnable/?kind=sales&invoice={sale.pk}")[0]
        self.assertEqual([row["number"] for row in left["lots"]], ["A", "B"])

        def back(named, status):
            body = {"kind": "sales", "invoice": str(sale.pk), "date": TODAY, "reason": "x", "warehouse": str(self.warehouse.pk), "lines": [{"item": item, "quantity": "1", "lots": named}]}
            pk = self.send("post", "/api/returns/", body, 201)["id"]
            return str(self.send("post", f"/api/returns/{pk}/post/", None, status))

        self.assertIn("is not on the invoice", back(names("C"), 400))
        self.assertIn("Name the numbers", back([], 400))
        back(names("A"), 200)
        self.assertIn("came back already", back(names("A"), 400))
        self.assertEqual(set(self.where(self.phone)), {"A", "C"})
        left = self.send("get", f"/api/returns/returnable/?kind=sales&invoice={sale.pk}")[0]
        self.assertEqual([row["number"] for row in left["lots"]], ["B"])
        # And it can be sold again.
        self.sell(self.phone, "1", names("A"))
        self.agrees(self.phone)

    def test_goods_go_back_to_the_supplier(self):
        purchase = self.buy(self.phone, "2", names("A", "B"))
        self.sell(self.phone, "1", names("A"))
        body = {"kind": "purchases", "invoice": str(purchase.pk), "date": TODAY, "reason": "x", "warehouse": str(self.warehouse.pk)}
        line = {"item": str(purchase.items.get().pk), "quantity": "1"}
        for number, status in (("A", 400), ("B", 200)):
            pk = self.send("post", "/api/returns/", {**body, "lines": [{**line, "lots": names(number)}]}, 201)["id"]
            self.send("post", f"/api/returns/{pk}/post/", None, status)
        self.assertEqual(self.where(self.phone), {})

    def test_a_count(self):
        self.buy(self.phone, "2", names("A", "B"))
        count = self.send("post", "/api/inventory/stock-counts/", {"warehouse": str(self.warehouse.pk), "date": TODAY}, 201)["id"]
        path = f"/api/inventory/stock-counts/{count}/"
        self.send("put", path + "lines/", {"lines": [{"product": str(self.phone.pk), "counted": "1"}]})
        self.send("post", path + "post/", None, 400)
        self.send("put", path + "lines/", {"lines": [{"product": str(self.phone.pk), "counted": "1", "lots": names("B")}]})
        self.send("post", path + "post/")
        self.assertEqual(set(self.where(self.phone)), {"A"})
        self.agrees(self.phone)

    def test_a_transfer_request_names_them_when_it_is_approved(self):
        self.buy(self.phone, "1", names("A"))
        clerk = self.person("clerk", ROLE_SALES_USER)
        body = {"source_warehouse": str(self.warehouse.pk), "destination_warehouse": str(self.store.pk), "lines": [{"product": str(self.phone.pk), "quantity": "1"}]}
        asked = self.send("post", "/api/inventory/transfer-requests/", body, 201, by=clerk)
        path = f"/api/inventory/transfer-requests/{asked['id']}/approve/"
        self.send("post", path, {}, 400)
        self.send("post", path, {"lines": [{"line": asked["lines"][0]["id"], "lots": names("A")}]})
        self.assertEqual(self.where(self.phone)["A"], ("Store", D("1")))


class OnlyOneWayTests(Case):
    def test_numbers_only_when_goods_leave(self):
        """The company writes the number for the guarantee. No warehouse is known to hold it."""
        drill = self.new_product("Drill", tracking="serial", tracked_on="out")
        self.buy(drill, "3", [])
        self.sell(drill, "1", [], 400)
        sale = self.sell(drill, "1", names("A"))
        self.assertIn("has left already", self.sell(drill, "1", names("A"), 400))
        self.send("post", f"/api/sales/invoices/{sale.pk}/cancel/", {})
        self.sell(drill, "1", names("A"))
        self.assertEqual((self.where(drill), self.stock_of(drill)), ({}, D("2")))

    def test_batches_only_when_goods_come(self):
        """Nobody writes the batch on a sale: the one that expires first goes, and never an expired one."""
        juice = self.new_product("Juice", tracking="batch", tracked_on="in")
        self.buy(juice, "5", [batch("OLD", "5", "2026-11-01")])
        self.buy(juice, "5", [batch("LATE", "5", "2027-05-01")])
        self.buy(juice, "5", [batch("SOON", "5", "2026-12-01")])
        self.sell(juice, "6", [])
        self.assertEqual({n: q for n, (_, q) in self.where(juice).items()}, {"OLD": D("5"), "LATE": D("4")})


class BatchTests(Case):
    def test_dates_and_quantities(self):
        self.buy(self.milk, "10", [batch("M1", "6", "2026-12-10", "2026-11-01"), batch("M2", "4", "2026-12-01")])
        self.assertIn("is known with another date", self.buy(self.milk, "1", [batch("M1", "1", "2027-01-01")], 400))
        self.buy(self.milk, "1", [batch("M1", "1")])
        self.assertIn("Only 4 of the batch 'M2'", self.sell(self.milk, "5", [batch("M2", "5")], 400))
        self.sell(self.milk, "5", [batch("M2", "4"), batch("M1", "1")])
        self.assertEqual(self.where(self.milk), {"M1": ("Main", D("6"))})
        self.agrees(self.milk)

    def test_an_expired_batch_is_not_sold(self):
        self.buy(self.milk, "2", [batch("M", "2", "2026-11-19")])
        self.assertIn("expired on 2026-11-19", self.sell(self.milk, "1", [batch("M", "1")], 400))
        # It leaves as damaged.
        self.document("OUT", self.milk, "2", [batch("M", "2")], reason="damage")
        self.assertEqual(self.where(self.milk), {})

    def test_what_to_take_first(self):
        self.buy(self.milk, "9", [batch("LATE", "3", "2027-01-01"), batch("SOON", "3", "2026-12-01"), batch("NONE", "3")])
        path = f"{LOTS}available/?product={self.milk.pk}&warehouse={self.warehouse.pk}&quantity=4"
        self.assertEqual([(r["number"], r["suggested"]) for r in self.send("get", path)], [("SOON", "3.00"), ("LATE", "1.00"), ("NONE", "0.00")])
        self.assertEqual([r["number"] for r in self.send("get", path + "&fresh_on=2026-12-15")], ["LATE", "NONE"])

    def test_wrong_lines(self):
        invoice = self.sale(post=False)
        body = {"invoice": str(invoice.pk), "product": str(self.milk.pk), "quantity": "2", "unit_price": "1"}
        for wrong in (names("A", "A"), [batch("", "1")], [batch("A", "0")], [batch("A", "1", "2026-01-01", "2026-02-01")], [{"quantity": "1"}], "x"):
            self.assertIn("lots", self.send("post", "/api/sales/invoice-items/", {**body, "lots": wrong}, 400))

    def test_people_are_told_once(self):
        keeper = self.person("keeper", ROLE_INVENTORY_USER)
        away = self.person("away", ROLE_INVENTORY_USER, branch=Branch.objects.create(company=self.company, name="Far"))
        self.buy(self.milk, "4", [batch("SOON", "2", "2026-12-10"), batch("LATE", "2", "2027-06-01")])
        for _ in range(2):
            self.send("get", "/api/notifications/", by=keeper)
        mine = Notification.objects.filter(user=keeper, kind="lots_expire")
        self.assertEqual([(row.number, row.detail) for row in mine], [("1", "Main: Milk, 2026-12-10")])
        self.assertFalse(Notification.objects.filter(user=away).exists())
        self.assertTrue(daily.run(self.company, date(2026, 11, 21)))
        self.assertEqual(mine.count(), 1)
        self.assertFalse(daily.run(self.company, date(2026, 11, 21)))


class TrackingTests(Case):
    def test_stock_from_before_gets_its_numbers(self):
        """The company starts to track a product that it has in stock."""
        self.send("patch", f"/api/inventory/products/{self.product.pk}/", {"tracking": "serial"})
        self.assertIn("are for 0", self.sell(self.product, "1", [], 400))
        body = {"product": str(self.product.pk), "warehouse": str(self.warehouse.pk), "lots": names("A", "B")}
        self.send("post", LOTS + "name-stock/", body, 204)
        self.send("post", LOTS + "name-stock/", body, 400)
        where = f"product={self.product.pk}&warehouse={self.warehouse.pk}"
        self.assertEqual(self.send("get", f"{LOTS}unnamed/?{where}")["quantity"], "98.00")
        self.sell(self.product, "1", names("A"))
        self.assertEqual((self.stock_of(), StockMovement.objects.count()), (D("99"), 1))
        many = [batch(f"N{n}", "1") for n in range(99)]
        self.assertIn("Only 98", str(self.send("post", LOTS + "name-stock/", {**body, "lots": many}, 400)))

    def test_a_purchase_from_before_cannot_take_numbered_goods_back(self):
        pump = self.new_product("Tube")
        purchase = self.buy(pump, "2", [])
        self.send("patch", f"/api/inventory/products/{pump.pk}/", {"tracking": "serial"})
        self.send("post", LOTS + "name-stock/", {"product": str(pump.pk), "warehouse": str(self.warehouse.pk), "lots": names("A", "B")}, 204)
        self.assertIn("Name the numbers", str(self.send("post", f"/api/purchases/invoices/{purchase.pk}/cancel/", {}, 400)))

    def test_when_the_way_of_tracking_changes(self):
        path = f"/api/inventory/products/{self.phone.pk}/"
        self.send("patch", path, {"tracked_on": "out"})
        self.send("patch", path, {"tracked_on": "both"})
        self.buy(self.phone, "1", names("A"))
        for change in ({"tracking": "none"}, {"tracking": "batch"}, {"tracked_on": "in"}, {"tracked_on": "out"}):
            self.assertRegex(str(self.send("patch", path, change, 400)), "track")
        self.send("patch", path, {"name": "Phone 2", "tracking": "serial"})
        service = self.new_product("Repair", kind="service")
        self.assertIn("tracking", self.send("patch", f"/api/inventory/products/{service.pk}/", {"tracking": "serial"}, 400))

    def test_a_product_that_is_not_tracked_moves_as_before(self):
        self.sell(self.product, "2", names("A"))
        self.assertFalse(StockLot.objects.exists() or MovementLot.objects.exists())
        self.assertEqual(self.stock_of(), D("98"))



class FromTheReviewTests(Case):
    """Each of these went wrong in the first version."""

    def product_path(self, product):
        return f"/api/inventory/products/{product.pk}/"

    def lines(self, kind, *rows, status=200):
        """An invoice with more than one line."""
        head = {"warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk)}
        head |= {"customer": str(self.customer.pk), "date": TODAY} if kind == "sales" else {"supplier": str(self.supplier.pk), "invoice_date": TODAY}
        pk = self.send("post", f"/api/{kind}/invoices/", head, 201)["id"]
        for product, quantity, named in rows:
            self.send("post", f"/api/{kind}/invoice-items/", {"invoice": pk, "product": str(product.pk), "quantity": quantity, "unit_price": "10", "lots": named}, 201)
        return pk, str(self.send("post", f"/api/{kind}/invoices/{pk}/post/", None, status))

    def test_what_is_missing_is_not_taken_from_expired_goods(self):
        juice = self.new_product("Juice", tracking="batch", tracked_on="in")
        self.buy(juice, "10", [batch("OLD", "5", "2026-11-01"), batch("LATE", "5", "2027-05-01")])
        self.assertIn("What is left of 'Juice' in 'Main' has expired", self.sell(juice, "8", [], 400))
        self.assertEqual(self.stock_of(juice), D("10"))
        self.agrees(juice)

    def test_a_serial_number_is_written_when_it_leaves(self):
        reply = self.send("patch", self.product_path(self.phone), {"tracked_on": "in"}, 400)
        self.assertIn("tracked_on", reply)
        self.assertIn("tracked_on", self.send("patch", self.product_path(self.product), {"tracking": "serial", "tracked_on": "in"}, 400))

    def test_one_batch_on_two_lines(self):
        """Two pieces that are paid for, and one that is free."""
        self.lines("purchases", (self.milk, "3", [batch("M", "3", "2027-01-01")]), (self.milk, "1", [batch("M", "1")]))
        self.lines("sales", (self.milk, "2", [batch("M", "2")]), (self.milk, "1", [batch("M", "1")]))
        self.assertEqual(self.where(self.milk), {"M": ("Main", D("1"))})
        _, said = self.lines("sales", (self.milk, "1", [batch("M", "1")]), (self.milk, "1", [batch("M", "1")]), status=400)
        self.assertIn("Insufficient stock", said)
        self.buy(self.phone, "2", names("A", "B"))
        self.assertIn("twice", self.lines("sales", (self.phone, "1", names("A")), (self.phone, "1", names("a")), status=400)[1])

    def test_the_batch_that_was_taken_is_on_the_invoice(self):
        juice = self.new_product("Juice", tracking="batch", tracked_on="in")
        self.buy(juice, "5", [batch("J", "5", "2027-05-01")])
        sale = self.sell(juice, "2", [])
        self.assertEqual([(lot["number"], lot["quantity"]) for lot in sale.items.get().lots], [("J", "2.00")])
        rows = self.send("get", "/api/sales/invoices/")
        self.assertNotIn("lots", rows[0]["items"][0])

    def test_the_kind_of_tracking_stays_with_its_history(self):
        self.buy(self.milk, "2", [batch("1", "2")])
        self.sell(self.milk, "2", [batch("1", "2")])
        self.assertIn("other kind", str(self.send("patch", self.product_path(self.milk), {"tracking": "serial"}, 400)))
        self.buy(self.phone, "1", names("A"))
        self.sell(self.phone, "1", names("A"))
        self.assertIn("written on receipt", str(self.send("patch", self.product_path(self.phone), {"tracked_on": "out"}, 400)))
        # Also in two steps.
        self.send("patch", self.product_path(self.phone), {"tracking": "none"})
        self.send("patch", self.product_path(self.phone), {"tracked_on": "out"}, 400)
        self.send("patch", self.product_path(self.phone), {"tracking": "serial"})

    def test_a_number_that_was_sold_is_not_named_into_stock(self):
        self.buy(self.phone, "1", names("A"))
        self.sell(self.phone, "1", names("A"))
        self.send("patch", self.product_path(self.phone), {"tracking": "none"})
        self.buy(self.phone, "2", [])
        self.send("patch", self.product_path(self.phone), {"tracking": "serial"})
        body = {"product": str(self.phone.pk), "warehouse": str(self.warehouse.pk)}
        self.assertIn("moved with a document", str(self.send("post", LOTS + "name-stock/", {**body, "lots": names("a")}, 400)))
        self.send("post", LOTS + "name-stock/", {**body, "lots": names("B", "C")}, 204)
        row = AuditLog.objects.filter(object_id=str(self.phone.pk)).order_by("-pk").first()
        self.assertEqual(row.changes["numbered_stock"]["new"], "Main: B, C")

    def test_a_reference_that_a_person_wrote_is_not_the_invoice(self):
        self.buy(self.phone, "2", names("A", "B"))
        sale = self.sell(self.phone, "1", names("A"))
        issue = self.document("OUT", self.phone, "1", names("B"), reason="use")
        StockTransaction.objects.filter(pk=issue).update(reference=sale.invoice_number)
        left = self.send("get", f"/api/returns/returnable/?kind=sales&invoice={sale.pk}")[0]
        self.assertEqual([row["number"] for row in left["lots"]], ["A"])
        lot = StockLot.objects.get(number="B")
        self.assertEqual(self.send("get", f"{LOTS}{lot.pk}/")["history"][0]["source"]["type"], "stock_transaction")
        self.send("post", f"/api/sales/invoices/{sale.pk}/cancel/", {})
        self.assertEqual(set(self.where(self.phone)), {"A"})

    def test_a_branch_is_not_told_about_the_invoices_of_another(self):
        self.buy(self.phone, "1", names("A"))
        sale = self.sell(self.phone, "1", names("A"))
        far = Branch.objects.create(company=self.company, name="Far")
        shed = Warehouse.objects.create(company=self.company, branch=far, name="Shed")
        body = {"kind": "sales", "invoice": str(sale.pk), "date": TODAY, "reason": "x", "warehouse": str(shed.pk), "lines": [{"item": str(sale.items.get().pk), "quantity": "1", "lots": names("A")}]}
        self.send("post", f"/api/returns/{self.send('post', '/api/returns/', body, 201)['id']}/post/")
        seller = self.person("far", ROLE_SALES_USER, branch=far)
        steps = self.send("get", f"{LOTS}{StockLot.objects.get().pk}/", by=seller)["history"]
        self.assertEqual([(s["source"]["type"], s["source"]["partner_name"]) for s in steps], [("stock_transaction", None)])
        # A refusal does not name the warehouse of the other branch, and neither does the filter.
        self.assertNotIn("Shed", self.buy(self.phone, "1", names("A"), 400))
        self.assertEqual(self.send("get", f"{LOTS}?warehouse={self.warehouse.pk}", by=seller)["count"], 0)

    def test_the_dates_of_a_batch_that_another_branch_holds(self):
        shed = Warehouse.objects.create(company=self.company, branch=Branch.objects.create(company=self.company, name="Far"), name="Shed")
        self.buy(self.milk, "2", [batch("M", "2", "2027-01-01")])
        manager = self.person("manager", ROLE_INVENTORY_MANAGER)
        self.document("TRANSFER", self.milk, "1", [batch("M", "1")], to=shed)
        path = f"{LOTS}{StockLot.objects.get().pk}/"
        self.assertIn("Another branch", str(self.send("patch", path, {"expires_on": "2026-01-01"}, 400, by=manager)))
        self.send("patch", path, {"expires_on": "2027-02-01"})

    def test_a_keeper_of_another_branch_sees_what_to_send(self):
        keeper = self.person("keeper", ROLE_INVENTORY_USER, branch=Branch.objects.create(company=self.company, name="Far"))
        Warehouse.objects.filter(pk=self.warehouse.pk).update(keeper=keeper)
        self.buy(self.phone, "1", names("A"))
        rows = self.send("get", f"{LOTS}available/?product={self.phone.pk}&warehouse={self.warehouse.pk}&search=a", by=keeper)
        self.assertEqual([row["number"] for row in rows], ["A"])

    def test_a_message_that_nobody_read_is_not_lost(self):
        self.buy(self.milk, "2", [batch("M1", "1", "2026-12-10"), batch("M2", "1", "2026-12-21")])
        keeper = self.person("keeper", ROLE_INVENTORY_USER)
        mine = Notification.objects.filter(user=keeper, kind="lots_expire")
        daily.run(self.company, date(2026, 11, 20))
        daily.run(self.company, date(2026, 11, 21))
        self.assertEqual([(row.number, row.detail) for row in mine], [("2", "Main: Milk, 2026-12-10")])
        # Another warehouse is told when the batch comes to it.
        self.document("TRANSFER", self.milk, "1", [batch("M1", "1")], to=self.store)
        daily.run(self.company, date(2026, 11, 22))
        self.assertEqual({row.detail.split(":")[0] for row in mine.all()}, {"Main", "Store"})

    def test_numbers_that_look_the_same(self):
        self.buy(self.phone, "1", names("SN-1"))
        self.assertIn("in stock already", self.buy(self.phone, "1", names("sn-1"), 400))
        self.buy(self.phone, "1", names("\u0661\u0662"))
        self.assertIn("12", self.where(self.phone))
        body = {"invoice": str(self.sale(post=False).pk), "product": str(self.phone.pk), "quantity": "1", "unit_price": "1"}
        for number in ("SN\u200b1", "SN\u202e1", "S\nN", "SN1\u3164", "SN1\ufe0f", "SN\u034f1"):
            self.assertIn("lots", self.send("post", "/api/sales/invoice-items/", {**body, "lots": names(number)}, 400))

    def test_letters_whose_capitals_are_written_in_two_ways(self):
        self.buy(self.phone, "2", names("stra\u00dfe", "\u01f0"))
        self.sell(self.phone, "1", names("STRA\u00dfE"))
        self.assertEqual(set(self.where(self.phone)), {"\u01f0"})
        self.buy(self.phone, "1", names("S N2"))
        self.assertIn("in stock already", self.buy(self.phone, "1", names("s  n2"), 400))

    def test_the_date_on_the_line_of_a_sale(self):
        """Where numbers are written only when goods leave, nobody wrote the date before."""
        juice = self.new_product("Juice", "9", "5")
        self.send("patch", self.product_path(juice), {"tracking": "batch", "tracked_on": "out"})
        self.sell(juice, "1", [batch("B", "1")])
        self.assertIn("expired", self.sell(juice, "1", [batch("B", "1", "2026-01-01")], 400))

    def test_a_return_in_other_letters(self):
        self.buy(self.phone, "1", names("SN-1"))
        sale = self.sell(self.phone, "1", names("SN-1"))
        body = {"kind": "sales", "invoice": str(sale.pk), "date": TODAY, "reason": "x", "warehouse": str(self.warehouse.pk), "lines": [{"item": str(sale.items.get().pk), "quantity": "1", "lots": names("sn-1")}]}
        self.send("post", f"/api/returns/{self.send('post', '/api/returns/', body, 201)['id']}/post/")
        self.assertEqual(set(self.where(self.phone)), {"SN-1"})

    def test_invoices_from_before_the_link_get_it(self):
        sale = self.sale((self.new_product("Lamp", "9", "5"), "2", "10"))
        document = StockTransaction.objects.get(sales_invoice=sale)
        typed = self.document("OUT", sale.items.get().product, "1", [], reason="use")
        StockTransaction.objects.filter(pk=typed).update(reference=sale.invoice_number)
        StockTransaction.objects.filter(pk=document.pk).update(sales_invoice=None)
        with connection.schema_editor() as editor:
            import_module("apps.inventory.migrations.0012_link_older_documents").link(None, editor)
        self.assertEqual(list(StockTransaction.objects.filter(sales_invoice=sale).values_list("pk", flat=True)), [document.pk])

    def test_dates_that_do_not_fit(self):
        self.buy(self.milk, "1", [batch("M", "1", "2026-12-01")])
        self.assertIn("before its production date", self.buy(self.milk, "1", [batch("M", "1", None, "2026-12-15")], 400))

    def test_a_return_of_a_line_that_is_not_tracked_any_more(self):
        self.buy(self.phone, "1", names("A"))
        self.buy(self.milk, "1", [batch("M", "1", "2027-01-01")])
        pk, _ = self.lines("sales", (self.phone, "1", names("A")), (self.milk, "1", [batch("M", "1")]))
        self.send("patch", self.product_path(self.phone), {"tracking": "none"})
        lines = [
            {"item": str(item.pk), "quantity": "1", "lots": [] if item.product_id == self.phone.pk else [batch("M", "1")]}
            for item in SalesInvoice.objects.get(pk=pk).items.all()
        ]
        body = {"kind": "sales", "invoice": pk, "date": TODAY, "reason": "x", "warehouse": str(self.warehouse.pk), "lines": lines}
        self.send("post", f"/api/returns/{self.send('post', '/api/returns/', body, 201)['id']}/post/")

    def test_the_queries_of_many_numbers(self):
        """The same for ten numbers and for two hundred."""

        def queries(first, count):
            with CaptureQueriesContext(connection) as seen:
                self.document("IN", self.phone, str(count), names(*(f"N{first + n}" for n in range(count))))
            with CaptureQueriesContext(connection) as left:
                self.document("OUT", self.phone, str(count), names(*(f"N{first + n}" for n in range(count))), reason="use")
            return len(seen.captured_queries), len(left.captured_queries)

        few, many = queries(0, 10), queries(1000, 200)
        self.assertLessEqual(many, few)
        self.assertEqual(self.where(self.phone), {})


    # --- What QA found --------------------------------------------------------

    def test_the_numbers_of_a_saved_draft_change(self):
        """A page sends only the numbers and the quantities, and the framework adds no defaults to a part of a line."""
        phone = self.new_product("Phone", **SERIAL)
        for kind, lines in (("purchases", "/api/purchases/invoice-items/"), ("sales", "/api/sales/invoice-items/")):
            head = {"warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk)}
            head |= {"customer": str(self.customer.pk), "date": TODAY} if kind == "sales" else {"supplier": str(self.supplier.pk), "invoice_date": TODAY}
            pk = self.send("post", f"/api/{kind}/invoices/", head, 201)["id"]
            line = self.send("post", lines, {"invoice": pk, "product": str(phone.pk), "quantity": "2", "unit_price": "9", "lots": names("A")}, 201)["id"]
            saved = self.send("patch", f"{lines}{line}/", {"lots": [{"number": "A"}, {"number": "B", "quantity": "1"}]})["lots"]
            self.assertEqual([(e["number"], e["quantity"], e["expires_on"]) for e in saved], [("A", "1.00", None), ("B", "1.00", None)])
            self.send("patch", f"{lines}{line}/", {"lots": [{"quantity": "1"}]}, 400)
        draft = self.send("post", STOCK, {"transaction_type": "IN", "source_warehouse": str(self.warehouse.pk), "date": TODAY}, 201)["id"]
        line = self.send("post", LINES, {"transaction": draft, "product": str(phone.pk), "quantity": "1", "unit_cost": "9", "lots": names("A")}, 201)["id"]
        self.assertEqual(self.send("patch", f"{LINES}{line}/", {"lots": [{"number": "C"}]})["lots"][0]["number"], "C")

    def test_the_command_of_the_day(self):
        out = StringIO()
        call_command("daily_checks", stdout=out)
        self.assertEqual(out.getvalue(), f"{Company.objects.count()} companies checked.\n")

    def test_what_can_come_back_has_its_date(self):
        milk = self.new_product("Milk", **BATCH)
        self.buy(milk, "3", [batch("M1", "3", "2027-02-01")])
        sale = self.sell(milk, "2", [batch("M1", "2")])
        row = self.send("get", f"/api/returns/returnable/?kind=sales&invoice={sale.pk}")[0]
        self.assertEqual(row["lots"], [{"number": "M1", "quantity": "2.00", "expires_on": "2027-02-01"}])

    def test_numbers_written_twice_are_both_in_the_log(self):
        lamp = self.new_product("Lamp", "3", "10")
        Product.objects.filter(pk=lamp.pk).update(**SERIAL)
        AuditLog.objects.all().delete()  # a record that is new tells only that
        for number in "AB":
            lamp.refresh_from_db()
            lots.name_stock(lamp, self.warehouse, names(number))
        steps, _ = activity.read(activity.rows_of_record(lamp))
        told = [change["new"] for step in steps for change in step.changes if change["field"] == "numbered_stock"]
        self.assertEqual(told, ["Main: A; Main: B"])


class AccessTests(Case):
    def test_the_history_of_a_number(self):
        self.buy(self.phone, "1", names("A"))
        sale = self.sell(self.phone, "1", names("A"))
        pk = StockLot.objects.get(number="A").pk
        steps = self.send("get", f"{LOTS}{pk}/")["history"]
        self.assertEqual([(s["kind"], s["source"]["type"], s["source"]["partner_name"]) for s in steps], [("OUT", "sales_invoice", "Customer"), ("IN", "purchase_invoice", "Supplier")])
        self.assertEqual(steps[0]["source"]["number"], sale.invoice_number)
        # Who does not read purchases is not told who supplied it.
        seller = self.person("seller", ROLE_SALES_USER)
        self.assertEqual([s["source"]["partner_name"] for s in self.send("get", f"{LOTS}{pk}/", by=seller)["history"]], ["Customer", None])

    def test_lists_and_states(self):
        self.buy(self.milk, "6", [batch("OLD", "2", "2026-11-01"), batch("SOON", "2", "2026-12-01"), batch("LATE", "2", "2027-12-01")])
        self.document("OUT", self.milk, "2", [batch("LATE", "2")], reason="use")
        for state, expected in (("in_stock", ["OLD", "SOON"]), ("expired", ["OLD"]), ("expiring", ["OLD", "SOON"]), ("gone", ["LATE"])):
            rows = self.send("get", f"{LOTS}?state={state}&ordering=expires_on")["results"]
            self.assertEqual([row["number"] for row in rows], expected)
        self.assertEqual(self.send("get", f"{LOTS}?search=soon")["count"], 1)
        with self.assertNumQueries(5):
            self.send("get", LOTS)

    def test_another_company_and_another_branch(self):
        self.buy(self.phone, "1", names("A"))
        pk = StockLot.objects.get(number="A").pk
        far = Branch.objects.create(company=self.company, name="Far")
        shed = Warehouse.objects.create(company=self.company, branch=far, name="Shed")
        clerk = self.person("clerk", ROLE_INVENTORY_USER, branch=far)
        self.assertEqual(self.send("get", LOTS, by=clerk)["count"], 0)
        self.send("get", f"{LOTS}{pk}/", None, 404, by=clerk)
        where = f"product={self.phone.pk}&warehouse={self.warehouse.pk}"
        self.assertIn("warehouse", self.send("get", f"{LOTS}available/?{where}", None, 400, by=clerk))
        self.document("TRANSFER", self.phone, "1", names("A"), to=shed)
        self.assertEqual(self.send("get", LOTS, by=clerk)["results"][0]["places"][0]["warehouse_name"], "Shed")
        other = Company.objects.create(name="Other")
        stranger = self.person("stranger", ROLE_INVENTORY_MANAGER)
        type(stranger).objects.filter(pk=stranger.pk).update(company=other, branch=Branch.objects.create(company=other, name="There"))
        stranger.refresh_from_db()
        self.send("get", f"{LOTS}{pk}/", None, 404, by=stranger)
        self.assertIn("product", self.send("get", f"{LOTS}available/?{where}", None, 400, by=stranger))

    def test_who_corrects_dates_and_names_stock(self):
        self.buy(self.milk, "1", [batch("M", "1", "2026-12-01")])
        lot = StockLot.objects.get(number="M")
        body = {"product": str(self.milk.pk), "warehouse": str(self.warehouse.pk), "lots": names("Z")}
        for role in (ROLE_SALES_MANAGER, ROLE_INVENTORY_USER):
            someone = self.person(role, role)
            self.send("patch", f"{LOTS}{lot.pk}/", {"expires_on": "2027-01-01"}, 403, by=someone)
            self.send("post", LOTS + "name-stock/", body, 403, by=someone)
        manager = self.person("manager", ROLE_INVENTORY_MANAGER)
        changed = self.send("patch", f"{LOTS}{lot.pk}/", {"expires_on": "2027-01-01", "number": "N", "product": str(self.phone.pk)}, by=manager)
        self.assertEqual((changed["expires_on"], changed["number"], changed["product_name"]), ("2027-01-01", "M", "Milk"))
        self.assertIn("expires_on", self.send("patch", f"{LOTS}{lot.pk}/", {"made_on": "2028-01-01"}, 400, by=manager))


@override_settings(ANALYTICS_FIXED_TODAY=TODAY)
class AtOnceTests(Helpers, ErpAtOnceTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.phone = cls.new_product("Phone", **SERIAL)
        cls.store = Warehouse.objects.create(company=cls.company, branch=cls.branch, name="Store")

    def drafts(self, kind, warehouses):
        """The same number on a draft in each warehouse."""
        paths = []
        for warehouse in warehouses:
            head = {"warehouse": str(warehouse.pk), "branch": str(self.branch.pk)}
            head |= {"customer": str(self.customer.pk), "date": TODAY} if kind == "sales" else {"supplier": str(self.supplier.pk), "invoice_date": TODAY}
            pk = self.send("post", f"/api/{kind}/invoices/", head, 201)["id"]
            self.send("post", f"/api/{kind}/invoice-items/", {"invoice": pk, "product": str(self.phone.pk), "quantity": "1", "unit_price": "10", "lots": names("A")}, 201)
            paths.append(("post", f"/api/{kind}/invoices/{pk}/post/"))
        return paths

    def test_one_number_is_sold_once(self):
        self.buy(self.phone, "2", names("A", "B"))
        replies = self.at_once(*self.drafts("sales", [self.warehouse, self.warehouse]), hold=[StockBalance.objects.get(product=self.phone)])
        self.assertEqual(sorted(r.status_code for r in replies), [200, 400], [r.data for r in replies])
        self.assertEqual(self.where(self.phone), {"B": ("Main", D("1"))})

    def test_one_number_is_received_once(self):
        replies = self.at_once(*self.drafts("purchases", [self.warehouse, self.store]), hold=[Product.objects.get(pk=self.phone.pk)])
        self.assertEqual(replies[0].status_code, 200, replies[0].data)
        self.assertIn(replies[1].status_code, (400, 409), replies[1].data)
        self.assertEqual((len(self.where(self.phone)), Partner.objects.count()), (1, 2))

    def test_the_tracking_does_not_change_while_goods_come(self):
        """The product is read again after the lock, on both sides."""
        change = ("patch", f"/api/inventory/products/{self.phone.pk}/", {"tracking": "none"})
        replies = self.at_once(*self.drafts("purchases", [self.warehouse]), change, hold=[Product.objects.get(pk=self.phone.pk)])
        codes = [reply.status_code for reply in replies]
        self.phone.refresh_from_db()
        # Either the goods came first, and the tracking stays, or they came to a product without numbers.
        self.assertIn((*codes, self.phone.tracking, len(self.where(self.phone))), [(200, 400, "serial", 1), (200, 200, "none", 0)])
