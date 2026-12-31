"""Serial numbers and batches with an expiry date, through every document that moves stock (FEAT-007)."""

from datetime import date
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.test import override_settings

from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.inventory.models import LotBalance, MovementLot, Product, StockBalance, StockLot, StockMovement, Warehouse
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
        self.assertIn("is already in 'Main'", self.buy(self.phone, "1", names("A"), 400, warehouse=self.store))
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
        self.assertIn("Only 4.00 of the batch 'M2'", self.sell(self.milk, "5", [batch("M2", "5")], 400))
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
        self.assertIn("Only 98.00", str(self.send("post", LOTS + "name-stock/", {**body, "lots": many}, 400)))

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
        for change in ({"tracking": "none"}, {"tracking": "batch"}, {"tracked_on": "in"}):
            self.assertIn("tracking", self.send("patch", path, change, 400))
        self.send("patch", path, {"name": "Phone 2", "tracking": "serial"})
        service = self.new_product("Repair", kind="service")
        self.assertIn("tracking", self.send("patch", f"/api/inventory/products/{service.pk}/", {"tracking": "serial"}, 400))

    def test_a_product_that_is_not_tracked_moves_as_before(self):
        self.sell(self.product, "2", names("A"))
        self.assertFalse(StockLot.objects.exists() or MovementLot.objects.exists())
        self.assertEqual(self.stock_of(), D("98"))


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
        for state, expected in (("in_stock", ["OLD", "SOON"]), ("expired", ["OLD"]), ("expiring", ["SOON"]), ("gone", ["LATE"])):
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
