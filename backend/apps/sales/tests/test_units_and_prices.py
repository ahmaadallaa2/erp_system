"""Products in several units, the price a sale starts with, who may change it, and many prices at once (FEAT-005)."""

from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import JournalEntry
from apps.core.models.company import Company
from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.inventory.models import Category, Product, ProductUnit, StockMovement, StockTransaction, Unit
from apps.orders.models import Order
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import CustomerPrice, PriceChange, PriceLevel, ProductPrice, SalesInvoice
from apps.sales.services.profit import add_up, sale_lines
from apps.users.models import User
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_BRANCH_MANAGER, ROLE_PURCHASE_USER, ROLE_SALES_MANAGER, ROLE_SALES_USER

D = Decimal
INVOICES, ITEMS = "/api/sales/invoices/", "/api/sales/invoice-items/"
UNITS, CHANGES = "/api/inventory/product-units/", "/api/sales/price-changes/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-20")
class Case(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.box = Unit.objects.create(name="Carton", short_name="ctn")
        cls.half = Unit.objects.create(name="Half", short_name="hf")
        Product.objects.filter(pk=cls.product.pk).update(sale_price=D("10"))
        cls.product.refresh_from_db()
        cls.carton = ProductUnit.objects.create(product=cls.product, unit=cls.box, factor=D("12"), barcode="CTN-1")
        cls.seller = cls.person("seller", ROLE_SALES_USER)
        cls.head = cls.person("head", ROLE_SALES_MANAGER)
        cls.other = Company.objects.create(name="Other")

    def send(self, method, path, body=None, status=200, by=None):
        reply = getattr(self.as_user(by or self.admin), method)(path, body, format="json")
        self.client.force_authenticate(self.admin)
        self.assertEqual(reply.status_code, status, getattr(reply, "data", ""))
        return getattr(reply, "data", None)

    def draft(self, by=None, **fields):
        body = {"customer": str(self.customer.pk), "warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk), **fields}
        return self.send("post", INVOICES, body, 201, by)["id"]

    def line(self, invoice, status=201, by=None, **fields):
        return self.send("post", ITEMS, {"invoice": invoice, "product": str(self.product.pk), **fields}, status, by)

    def cartons(self, invoice, quantity="2", price="100", status=201, by=None, **more):
        fields = {"unit": str(self.carton.pk), "entered_quantity": quantity, "entered_price": price, **more}
        return self.line(invoice, status, by, **fields)


class UnitTests(Case):
    def test_a_line_keeps_what_was_typed_and_counts_in_the_unit_of_the_product(self):
        line = self.cartons(self.draft())
        self.assertEqual((line["quantity"], line["unit_price"], line["line_total"]), ("24.00", "8.33", "200.00"))
        self.assertEqual(
            (line["entered_unit_name"], line["unit_factor"], line["entered_quantity"], line["entered_price"]),
            ("Carton", "12.00", "2.00", "100.00"),
        )

    def test_a_sale_in_cartons_moves_pieces(self):
        stock = self.stock_of()
        invoice = self.draft()
        self.cartons(invoice)
        self.send("post", f"{INVOICES}{invoice}/post/")
        self.assertEqual(self.stock_of(), stock - 24)
        sale = SalesInvoice.objects.get(pk=invoice)
        movement = StockMovement.objects.get(transaction__reference=sale.invoice_number)
        self.assertEqual((movement.quantity, movement.unit), (D("24"), None))
        entry = self.entry(sale.journal_entry)
        self.assertEqual((entry["4001"], entry["5001"]), ("-200.00", str(24 * self.product.average_cost)))
        totals = add_up(sale_lines(self.company, sale.date, sale.date))
        self.assertEqual((totals["sales"], totals["cost"], totals["quantity"]), (D("200"), 24 * self.product.average_cost, D("24")))

        self.send("post", f"{INVOICES}{invoice}/cancel/")
        self.assertEqual(self.stock_of(), stock)

    def test_part_of_a_carton_comes_back_in_pieces(self):
        invoice = self.draft(date="2026-11-01")
        self.cartons(invoice, "1")
        self.send("post", f"{INVOICES}{invoice}/post/")
        item = SalesInvoice.objects.get(pk=invoice).items.get()
        values = []
        for quantity in ("5", "7"):
            body = {
                "kind": "sales", "invoice": invoice, "date": "2026-11-20", "reason": "x", "warehouse": str(self.warehouse.pk),
                "lines": [{"item": str(item.pk), "quantity": quantity}],
            }  # fmt: skip
            document = self.send("post", "/api/returns/", body, 201)
            values.append(D(self.send("post", f"/api/returns/{document['id']}/post/")["net_amount"]))
        self.assertEqual(sum(values), D("100"))

    def test_a_purchase_in_cartons_costs_by_the_piece(self):
        product = self.new_product("Tape")
        carton = ProductUnit.objects.create(product=product, unit=self.box, factor=D("12"))
        purchase = PurchaseInvoice.objects.create(
            company=self.company, branch=self.branch, supplier=self.supplier, warehouse=self.warehouse, invoice_date="2026-10-01"
        )
        body = {
            "invoice": str(purchase.pk), "product": str(product.pk), "unit": str(carton.pk), "entered_quantity": "10", "entered_price": "50",
        }  # fmt: skip
        self.send("post", "/api/purchases/invoice-items/", body, 201)
        self.send("post", f"/api/purchases/invoices/{purchase.pk}/post/")
        product.refresh_from_db()
        purchase.refresh_from_db()
        self.assertEqual((purchase.total_amount, self.stock_of(product), product.average_cost), (D("500"), D("120"), D("4.17")))
        entry = JournalEntry.objects.get(pk=purchase.journal_entry_id)
        self.assertEqual(sum(D(value) for value in self.entry(entry).values()), 0)

    def test_a_conversion_that_does_not_fit_is_refused(self):
        third = ProductUnit.objects.create(product=self.product, unit=self.half, factor=D("0.33"))
        invoice = self.draft()
        reply = self.line(invoice, 400, unit=str(third.pk), entered_quantity="0.5", entered_price="4")
        self.assertIn("two decimals", str(reply["entered_quantity"]))
        self.assertIn("too large", str(self.cartons(invoice, "99999999", status=400)["entered_quantity"]))
        self.assertIn("required", str(self.line(invoice, 400, unit=str(third.pk))["entered_quantity"]))
        self.assertIn("required", str(self.line(invoice, 400)["quantity"]))

    def test_a_line_keeps_its_factor_and_changes_its_unit(self):
        line = self.cartons(self.draft())
        ProductUnit.objects.filter(pk=self.carton.pk).update(factor=D("10"))
        path = f"{ITEMS}{line['id']}/"
        self.assertEqual(self.send("patch", path, {"entered_quantity": "3"})["quantity"], "36.00")
        self.send("patch", path, {"quantity": "5"}, 400)
        self.assertIn("required", str(self.send("patch", path, {"unit": None, "quantity": "5"}, 400)["unit_price"]))
        plain = self.send("patch", path, {"unit": None, "quantity": "5", "unit_price": "9"})
        self.assertEqual((plain["unit"], plain["entered_price"], plain["line_total"]), (None, None, "45.00"))
        again = self.send("patch", path, {"unit": str(self.carton.pk), "entered_quantity": "1", "entered_price": "90"})
        self.assertEqual((again["quantity"], again["line_total"]), ("10.00", "90.00"))

    def test_discounts_and_vat_start_from_what_was_typed(self):
        Company.objects.filter(pk=self.company.pk).update(vat_registered=True, tax_number="300000000000003")
        invoice = self.draft(discount_amount="10")
        self.cartons(invoice, "3", "99.99", discount_percent="10")
        reply = self.send("get", f"{INVOICES}{invoice}/")
        # 299.97 less 30.00 is 269.97, less 10 is 259.97.
        self.assertEqual((reply["net_amount"], reply["tax_amount"]), ("259.97", "39.00"))

    def test_a_quotation_in_cartons_and_its_invoices(self):
        body = {
            "kind": "sales", "partner": str(self.customer.pk), "branch": str(self.branch.pk), "warehouse": str(self.warehouse.pk),
            "date": "2026-11-20",
            "lines": [{"product": str(self.product.pk), "unit": str(self.carton.pk), "entered_quantity": "3", "entered_price": "100"}],
        }  # fmt: skip
        order = self.send("post", "/api/orders/", body, 201)
        line = order["lines"][0]
        self.assertEqual((line["quantity"], line["entered_unit_name"], order["total_amount"]), ("36.00", "Carton", "300.00"))
        self.send("post", f"/api/orders/{order['id']}/open/")
        ProductUnit.objects.filter(pk=self.carton.pk).update(factor=D("10"))
        made = self.send("post", f"/api/orders/{order['id']}/invoice/", {"lines": [{"line": line["id"], "quantity": "24"}]}, 201)
        item = SalesInvoice.objects.get(pk=made["invoice"]).items.get()
        self.assertEqual((item.quantity, item.entered_quantity, item.line_total), (D("24"), D("2"), D("200")))
        refused = self.send("post", f"/api/orders/{order['id']}/invoice/", {"lines": [{"line": line["id"], "quantity": "1"}]}, 400)
        self.assertIn("Carton", str(refused))
        self.assertEqual(Order.objects.get(pk=order["id"]).lines.with_invoiced().get().left, D("12"))

    def test_a_stock_document_in_cartons(self):
        stock = self.stock_of()
        document = StockTransaction.objects.create(
            company=self.company, transaction_type="IN", source_warehouse=self.warehouse, date="2026-11-01"
        )
        body = {
            "transaction": str(document.pk), "product": str(self.product.pk), "unit": str(self.carton.pk), "entered_quantity": "2",
            "unit_cost": "3",
        }  # fmt: skip
        line = self.send("post", "/api/inventory/stock-movements/", body, 201)
        self.assertEqual((line["quantity"], line["entered_unit_name"]), ("24.00", "Carton"))
        self.send("post", f"/api/inventory/stock-transactions/{document.pk}/post/")
        self.assertEqual(self.stock_of(), stock + 24)

    def test_the_units_of_a_product(self):
        body = {"product": str(self.product.pk), "unit": str(self.half.pk), "factor": "6", "barcode": "HF-1"}
        made = self.send("post", UNITS, body, 201)
        self.assertEqual([unit["unit_name"] for unit in self.send("get", f"/api/inventory/products/{self.product.pk}/")["units"]], ["Half", "Carton"])
        found = self.send("get", "/api/inventory/products/?search=hf-1&page=1")
        self.assertEqual((found["count"], found["results"][0]["id"]), (1, str(self.product.pk)))
        self.assertIn("already", str(self.send("post", UNITS, body, 400)["unit"]))
        own = {**body, "unit": str(self.product.unit_id)}
        self.assertIn("itself", str(self.send("post", UNITS, own, 400)["unit"]))
        self.assertIn("barcode", self.send("patch", f"{UNITS}{made['id']}/", {"barcode": "CTN-1"}, 400))
        self.assertIn("barcode", self.send("patch", f"/api/inventory/products/{self.product.pk}/", {"barcode": "HF-1"}, 400))
        self.assertIn("unit", self.send("patch", f"/api/inventory/products/{self.product.pk}/", {"unit": str(self.half.pk)}, 400))
        self.cartons(self.draft())
        self.assertIn("on documents", str(self.send("delete", f"{UNITS}{self.carton.pk}/", None, 400)))
        self.send("patch", f"{UNITS}{self.carton.pk}/", {"is_active": False})
        self.assertIn("closed", str(self.cartons(self.draft(), status=400)["unit"]))
        self.send("post", UNITS, body, 403, by=self.seller)

    def test_a_unit_of_another_product_or_company(self):
        tape = self.new_product("Tape")
        unit = ProductUnit.objects.create(product=tape, unit=self.box, factor=D("2"))
        far = Product.objects.create(company=self.other, unit=self.product.unit, name="Far")
        strange = ProductUnit.objects.create(product=far, unit=self.box, factor=D("2"))
        invoice = self.draft()
        self.assertIn("another product", str(self.line(invoice, 400, unit=str(unit.pk), entered_quantity="1", entered_price="1")["unit"]))
        self.assertIn("does not exist", str(self.line(invoice, 400, unit=str(strange.pk), entered_quantity="1", entered_price="1")["unit"]))
        self.send("get", f"{UNITS}{strange.pk}/", None, 404)
        self.assertIn("product", self.send("post", UNITS, {"product": str(far.pk), "unit": str(self.half.pk), "factor": "2"}, 400))


class PriceCase(Case):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.wholesale = PriceLevel.objects.create(company=cls.company, name="Wholesale")

    def suggest(self, customer=None, by=None):
        query = f"?products={self.product.pk}" + (f"&customer={customer.pk}" if customer else "")
        units = self.send("get", "/api/sales/prices/" + query, by=by)[0]["units"]
        return {("carton" if row["unit"] else "piece"): (row["price"], row["source"]) for row in units}

    def level(self, price="8", unit=None):
        Partner.objects.filter(pk=self.customer.pk).update(price_level=self.wholesale)
        self.customer.refresh_from_db()
        return ProductPrice.objects.create(level=self.wholesale, product=self.product, unit=unit, price=D(price))

    def lock(self):
        Company.objects.filter(pk=self.company.pk).update(lock_prices=True)
        # As the next request of each person reads it.
        self.seller, self.head = User.objects.get(pk=self.seller.pk), User.objects.get(pk=self.head.pk)

    def least(self, price):
        Product.objects.filter(pk=self.product.pk).update(minimum_price=D(price))


class PriceTests(PriceCase):
    def test_which_price_a_sale_starts_with(self):
        self.assertEqual(self.suggest(self.customer), {"piece": ("10.00", "product"), "carton": ("120.00", "product")})
        ProductUnit.objects.filter(pk=self.carton.pk).update(sale_price=D("110"))
        self.assertEqual(self.suggest()["carton"], ("110.00", "product"))
        self.level("8")
        self.assertEqual(self.suggest(self.customer), {"piece": ("8.00", "level"), "carton": ("96.00", "level")})
        self.level("90", self.carton)
        self.assertEqual(self.suggest(self.customer)["carton"], ("90.00", "level"))
        CustomerPrice.objects.create(customer=self.customer, product=self.product, price=D("7.5"))
        self.assertEqual(self.suggest(self.customer, by=self.seller), {"piece": ("7.50", "customer"), "carton": ("90.00", "customer")})
        self.assertEqual(self.suggest()["piece"], ("10.00", "product"))
        PriceLevel.objects.update(is_active=False)
        CustomerPrice.objects.all().delete()
        self.assertEqual(self.suggest(self.customer)["piece"], ("10.00", "product"))

    def test_without_the_rules_everyone_writes_the_price(self):
        invoice = self.draft(by=self.seller, discount_amount="1")
        self.line(invoice, by=self.seller, quantity="1", unit_price="3", discount_percent="5")

    def test_locked_prices(self):
        self.lock()
        self.level("8")
        invoice = self.draft(by=self.seller)
        refused = self.line(invoice, 400, by=self.seller, quantity="1", unit_price="7")
        self.assertIn("is 8.00", str(refused))
        self.line(invoice, 400, by=self.seller, quantity="1", unit_price="8", discount_percent="1")
        line = self.line(invoice, by=self.seller, quantity="1", unit_price="8")
        self.cartons(invoice, "1", "96", by=self.seller)
        self.assertIn("discount", str(self.send("patch", f"{INVOICES}{invoice}/", {"discount_amount": "1"}, 400, by=self.seller)))
        # What the manager gave stays when the seller goes on, and is not changed by them.
        self.send("patch", f"{ITEMS}{line['id']}/", {"unit_price": "6"}, by=self.head)
        self.send("patch", f"{ITEMS}{line['id']}/", {"quantity": "4"}, by=self.seller)
        self.send("patch", f"{ITEMS}{line['id']}/", {"unit_price": "5"}, 400, by=self.seller)
        self.assertEqual(SalesInvoice.objects.get(pk=invoice).items.get(pk=line["id"]).line_total, D("24"))

    def test_locked_prices_follow_a_new_customer(self):
        self.lock()
        cheap = Partner.objects.create(company=self.company, name="Cheap", partner_type="customer", price_level=self.wholesale)
        ProductPrice.objects.create(level=self.wholesale, product=self.product, price=D("8"))
        invoice = self.draft(by=self.seller)
        self.line(invoice, by=self.seller, quantity="2", unit_price="10")
        reply = self.send("patch", f"{INVOICES}{invoice}/", {"customer": str(cheap.pk)}, by=self.seller)
        self.assertEqual((reply["items"][0]["unit_price"], reply["total_amount"]), ("8.00", "16.00"))

    def test_the_lowest_price(self):
        self.least("8")
        invoice = self.draft(by=self.seller)
        self.assertIn("lowest", str(self.line(invoice, 400, by=self.seller, quantity="1", unit_price="7.99")))
        self.assertIn("lowest", str(self.line(invoice, 400, by=self.seller, quantity="1", unit_price="8", discount_percent="1")))
        self.assertIn("lowest", str(self.cartons(invoice, "1", "95.99", 400, by=self.seller)))
        self.cartons(invoice, "1", "96", by=self.seller)
        self.assertIn("lowest", str(self.send("patch", f"{INVOICES}{invoice}/", {"discount_amount": "1"}, 400, by=self.seller)))
        self.send("patch", f"{INVOICES}{invoice}/", {"discount_amount": "1"}, by=self.head)
        # The seller goes on with it, and may not lower it more.
        self.send("patch", f"{INVOICES}{invoice}/", {"notes": "x"}, by=self.seller)
        self.send("patch", f"{INVOICES}{invoice}/", {"discount_amount": "2"}, 400, by=self.seller)

    def test_a_line_that_goes_puts_the_discount_on_the_others(self):
        self.least("8")
        tape = self.new_product("Tape", stock="5", cost="1")
        invoice = self.draft(by=self.seller)
        self.line(invoice, by=self.seller, quantity="1", unit_price="10")
        tape_line = self.line(invoice, by=self.seller, product=str(tape.pk), quantity="1", unit_price="90")
        self.send("patch", f"{INVOICES}{invoice}/", {"discount_amount": "5"}, by=self.seller)
        self.send("delete", f"{ITEMS}{tape_line['id']}/", None, 400, by=self.seller)

    def test_the_rules_hold_for_a_quotation(self):
        self.lock()
        line = {"product": str(self.product.pk), "quantity": "1", "unit_price": "9"}
        body = {
            "kind": "sales", "partner": str(self.customer.pk), "branch": str(self.branch.pk), "date": "2026-11-20", "lines": [line],
        }  # fmt: skip
        self.send("post", "/api/orders/", body, 400, by=self.seller)
        self.assertFalse(Order.objects.exists())
        order = self.send("post", "/api/orders/", body, 201, by=self.head)
        kept = {**body, "notes": "x", "lines": [{**line, "quantity": "3"}]}
        self.send("put", f"/api/orders/{order['id']}/", kept, by=self.seller)
        self.send("put", f"/api/orders/{order['id']}/", {**body, "lines": [{**line, "unit_price": "8"}]}, 400, by=self.seller)

    def test_who_gives_a_customer_a_level(self):
        path = f"/api/partners/partners/{self.customer.pk}/"
        self.assertIn("price_level", self.send("patch", path, {"price_level": str(self.wholesale.pk)}, 400, by=self.seller))
        self.assertEqual(self.send("patch", path, {"price_level": str(self.wholesale.pk)}, by=self.head)["price_level_name"], "Wholesale")
        self.send("patch", path, {"price_level": str(self.wholesale.pk), "phone": "0500000000"}, by=self.seller)
        self.assertIn("price_level", self.send("patch", f"/api/partners/partners/{self.supplier.pk}/", {"price_level": str(self.wholesale.pk)}, 400))
        self.assertIn("Close", str(self.send("delete", f"/api/sales/price-levels/{self.wholesale.pk}/", None, 400)))

    def test_levels_and_their_prices(self):
        levels, prices = "/api/sales/price-levels/", "/api/sales/product-prices/"
        self.assertIn("name", self.send("post", levels, {"name": "Wholesale"}, 400))
        body = {"level": str(self.wholesale.pk), "product": str(self.product.pk), "price": "8"}
        made = self.send("post", prices, body, 201)
        self.assertEqual((made["unit_name"], made["usual_price"]), ("Piece", "10.00"))
        self.assertIn("already", str(self.send("post", prices, body, 400)))
        self.send("post", prices, {**body, "unit": str(self.carton.pk)}, 201)
        self.send("patch", f"{prices}{made['id']}/", {"price": "-1"}, 400)
        self.assertEqual(self.send("get", f"{prices}?level={self.wholesale.pk}&search=pump")["count"], 2)
        self.send("get", f"{prices}?level=x", None, 400)
        special = {"customer": str(self.customer.pk), "product": str(self.product.pk), "price": "7"}
        self.send("post", "/api/sales/customer-prices/", special, 201)
        self.assertIn("customer", self.send("post", "/api/sales/customer-prices/", {**special, "customer": str(self.supplier.pk)}, 400))
        for path, body in ((levels, {"name": "X"}), (prices, body), ("/api/sales/customer-prices/", special)):
            self.send("post", path, body, 403, by=self.seller)
            self.send("get", path, by=self.seller)

    def test_the_prices_of_another_company(self):
        strange = PriceLevel.objects.create(company=self.other, name="Theirs")
        far = Partner.objects.create(company=self.other, name="Far", partner_type="customer")
        self.send("get", f"/api/sales/price-levels/{strange.pk}/", None, 404)
        body = {"level": str(strange.pk), "product": str(self.product.pk), "price": "8"}
        self.assertIn("level", self.send("post", "/api/sales/product-prices/", body, 400))
        self.assertIn("price_level", self.send("patch", f"/api/partners/partners/{self.customer.pk}/", {"price_level": str(strange.pk)}, 400))
        self.assertIn("customer", self.send("get", f"/api/sales/prices/?products={self.product.pk}&customer={far.pk}", None, 400))
        self.assertIn("level", self.send("post", f"{CHANGES}preview/", {"level": str(strange.pk), "method": "percent", "value": "5"}, 400))
        change = PriceChange.objects.create(company=self.other, method="percent", value=1, rounding=1)
        self.send("get", f"{CHANGES}{change.pk}/", None, 404)

    # Many at once.

    def test_a_preview_changes_nothing_and_applying_does_what_it_showed(self):
        ProductUnit.objects.filter(pk=self.carton.pk).update(sale_price=D("115"))
        body = {"method": "percent", "value": "7", "rounding": "0.50"}
        shown = self.send("post", f"{CHANGES}preview/", body, by=self.head)
        self.assertEqual(
            [(row["unit_name"], row["old_price"], row["new_price"]) for row in shown["rows"]],
            [("Piece", "10.00", "10.50"), ("Carton", "115.00", "123.00")],
        )
        self.product.refresh_from_db()
        self.assertEqual(self.product.sale_price, D("10"))
        change = self.send("post", CHANGES, {**body, "token": shown["token"]}, 201, by=self.head)
        self.product.refresh_from_db()
        self.carton.refresh_from_db()
        self.assertEqual((self.product.sale_price, self.carton.sale_price, change["count"]), (D("10.50"), D("123"), 2))
        lines = self.send("get", f"{CHANGES}{change['id']}/")["lines"]
        self.assertEqual([(line["old_price"], line["new_price"]) for line in lines], [("10.00", "10.50"), ("115.00", "123.00")])
        self.send("delete", f"{CHANGES}{change['id']}/", None, 405)

    def test_a_price_that_changed_since_the_preview(self):
        body = {"method": "amount", "value": "1"}
        shown = self.send("post", f"{CHANGES}preview/", body)
        Product.objects.filter(pk=self.product.pk).update(sale_price=D("20"))
        self.send("post", CHANGES, {**body, "token": shown["token"]}, 409)
        self.assertFalse(PriceChange.objects.exists())

    def test_the_prices_of_a_level_from_the_usual_ones(self):
        body = {"level": str(self.wholesale.pk), "from_sale_price": True, "method": "percent", "value": "-20"}
        shown = self.send("post", f"{CHANGES}preview/", body)
        self.assertEqual([(row["old_price"], row["new_price"]) for row in shown["rows"]], [(None, "8.00")])
        self.send("post", CHANGES, {**body, "token": shown["token"]}, 201)
        self.assertEqual(ProductPrice.objects.get(level=self.wholesale).price, D("8"))
        again = {"level": str(self.wholesale.pk), "method": "amount", "value": "0.25"}
        self.assertEqual(self.send("post", f"{CHANGES}preview/", again)["rows"][0]["new_price"], "8.25")

    def test_only_a_category_or_a_supplier(self):
        child = Category.objects.create(company=self.company, name="Small pumps", parent=self.category)
        inside = self.new_product("Inside")
        outside = self.new_product("Outside")
        Product.objects.filter(pk=inside.pk).update(category=child, sale_price=5)
        Product.objects.filter(pk=outside.pk).update(category=None, sale_price=5)
        body = {"method": "amount", "value": "1"}

        def names(**more):
            return [row["product_name"] for row in self.send("post", f"{CHANGES}preview/", {**body, **more})["rows"]]

        self.assertIn("Outside", names())
        self.assertNotIn("Outside", names(category=str(self.category.pk)))
        self.assertIn("Inside", names(category=str(self.category.pk)))
        self.assertEqual(names(supplier=str(self.supplier.pk)), [])
        self.purchase((outside, "1", "3"))
        self.assertEqual(names(supplier=str(self.supplier.pk)), ["Outside"])

    def test_changes_that_are_refused(self):
        self.assertIn("value", self.send("post", f"{CHANGES}preview/", {"method": "amount", "value": "-11"}, 400))
        self.assertIn("value", self.send("post", f"{CHANGES}preview/", {"method": "percent", "value": "-100"}, 400))
        self.assertIn("level", self.send("post", f"{CHANGES}preview/", {"method": "percent", "value": "1", "from_sale_price": True}, 400))
        self.send("post", CHANGES, {"method": "percent", "value": "0", "token": "x"}, 400)
        for user in (self.seller, self.person("accountant", ROLE_ACCOUNTANT), self.person("branch", ROLE_BRANCH_MANAGER)):
            self.send("post", f"{CHANGES}preview/", {"method": "percent", "value": "5"}, 403, by=user)
            self.send("post", CHANGES, {"method": "percent", "value": "5", "token": "x"}, 403, by=user)


class GuardTests(PriceCase):
    """Ways around the rules that the security review found. All of them are of a user without the rights."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.cheap = cls.new_product("Screw", stock="500", cost="0.10")
        Product.objects.filter(pk=cls.cheap.pk).update(sale_price=D("1"))
        cls.friend = Partner.objects.create(company=cls.company, name="Friend", partner_type="customer")
        CustomerPrice.objects.create(customer=cls.friend, product=cls.product, price=D("4"))

    def header(self, invoice, status=400, by=None, **fields):
        return self.send("patch", f"{INVOICES}{invoice}/", fields, status, by=by or self.seller)

    def quote(self, status, by=None, order=None, partner=None, **line):
        body = {
            "kind": "sales", "partner": str((partner or self.customer).pk), "branch": str(self.branch.pk), "date": "2026-11-20",
            "warehouse": str(self.warehouse.pk), "lines": [{"product": str(self.product.pk), **line}],
        }  # fmt: skip
        method, path = ("put", f"/api/orders/{order}/") if order else ("post", "/api/orders/")
        return self.send(method, path, body, status, by=by or self.seller)

    def test_a_discount_on_a_new_invoice(self):
        self.lock()
        body = {"customer": str(self.customer.pk), "warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk), "discount_amount": "9"}
        self.send("post", INVOICES, body, 400, by=self.seller)
        self.assertFalse(SalesInvoice.objects.filter(discount_amount=9).exists())
        # Not either on one that a manager left without lines.
        empty = self.draft(by=self.head, discount_amount="9")
        self.line(empty, 400, by=self.seller, quantity="1", unit_price="10")

    def test_a_new_customer_and_a_discount_together(self):
        for rule in (self.lock, lambda: self.least("8")):
            rule()
            invoice = self.draft(by=self.seller)
            self.line(invoice, by=self.seller, quantity="1", unit_price="10")
            other = Partner.objects.create(company=self.company, name=f"Other {invoice}", partner_type="customer")
            self.header(invoice, customer=str(other.pk), discount_amount="9.5")

    def test_another_product_on_the_same_line(self):
        for rule in (self.lock, lambda: self.least("8")):
            rule()
            line = self.line(self.draft(by=self.seller), by=self.seller, product=str(self.cheap.pk), quantity="1", unit_price="1")
            self.send("patch", f"{ITEMS}{line['id']}/", {"product": str(self.product.pk), "quantity": "50"}, 400, by=self.seller)

    def test_the_price_of_a_friend_for_somebody_else(self):
        self.lock()
        order = self.quote(201, partner=self.friend, quantity="1", unit_price="4")["id"]
        self.quote(400, order=order, quantity="50", unit_price="4")
        self.quote(200, order=order, quantity="50", unit_price="10")

    def test_a_factor_that_changed(self):
        self.lock()
        invoice = self.draft(by=self.seller)
        line = self.cartons(invoice, "1", "120", by=self.seller)
        order = self.quote(201, unit=str(self.carton.pk), entered_quantity="1", entered_price="120")["id"]
        ProductUnit.objects.filter(pk=self.carton.pk).update(factor=D("6"))
        path = f"{ITEMS}{line['id']}/"
        self.send("patch", path, {"entered_quantity": "5", "entered_price": "60"}, 400, by=self.seller)
        self.assertEqual(self.send("patch", path, {"entered_quantity": "5"}, by=self.seller)["quantity"], "60.00")
        # A quotation that is saved again keeps the factor it was written with, also when the unit is closed.
        ProductUnit.objects.filter(pk=self.carton.pk).update(factor=D("24"), is_active=False)
        saved = self.quote(200, order=order, unit=str(self.carton.pk), entered_quantity="3", entered_price="120", notes="x")
        self.assertEqual((saved["lines"][0]["quantity"], saved["lines"][0]["unit_factor"]), ("36.00", "12.00"))

    def test_a_discount_of_a_manager_on_what_is_left(self):
        self.lock()
        invoice = self.draft(by=self.seller)
        self.line(invoice, by=self.seller, quantity="1", unit_price="10")
        large = self.line(invoice, by=self.seller, product=str(self.cheap.pk), quantity="200", unit_price="1")
        self.header(invoice, 200, by=self.head, discount_amount="9")
        self.send("delete", f"{ITEMS}{large['id']}/", None, 400, by=self.seller)
        self.send("patch", f"{ITEMS}{large['id']}/", {"quantity": "1"}, 400, by=self.seller)
        self.send("patch", f"{ITEMS}{large['id']}/", {"quantity": "300"}, by=self.seller)

    def test_an_agreed_price_may_be_under_the_lowest_one(self):
        """It was written by somebody who may go under it. A discount on top is not a part of it."""
        self.lock()
        self.least("8")
        body = {"customer": str(self.friend.pk), "warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk)}
        direct = self.send("post", INVOICES, body, 201, by=self.seller)["id"]
        line = self.line(direct, by=self.seller, quantity="1", unit_price="4")
        self.send("patch", f"{ITEMS}{line['id']}/", {"discount_percent": "1"}, 400, by=self.seller)
        moved = self.draft(by=self.seller)
        self.line(moved, by=self.seller, quantity="1", unit_price="10")
        self.header(moved, 200, customer=str(self.friend.pk))
        self.header(moved, 200, customer=str(self.customer.pk))
        self.assertEqual(SalesInvoice.objects.get(pk=moved).total_amount, D("10"))

    def test_a_small_quantity_hides_no_low_price(self):
        """On a line that is worth a few cents, rounding is a large part of the price."""
        self.least("8")
        invoice = self.draft(by=self.seller)
        self.line(invoice, 400, by=self.seller, quantity="0.01", unit_price="7.50")
        self.line(invoice, 400, by=self.seller, quantity="0.01", unit_price="0")
        self.quote(400, quantity="0.01", unit_price="7.50")
        line = self.line(invoice, by=self.seller, quantity="0.01", unit_price="8")
        self.header(invoice, discount_amount="0.01")
        self.header(invoice, discount_amount="8000")
        self.send("patch", f"{ITEMS}{line['id']}/", {"quantity": "1000"}, by=self.seller)
        self.header(invoice, discount_amount="0.01")

    def test_a_low_price_of_a_manager_does_not_go_lower_cent_by_cent(self):
        self.least("8")
        invoice = self.draft(by=self.head)
        self.line(invoice, by=self.head, quantity="1", unit_price="7")
        self.header(invoice, 200, by=self.head, discount_amount="1")
        self.header(invoice, discount_amount="1.01")
        self.header(invoice, 200, discount_amount="0.50")
        self.header(invoice, discount_amount="0.51")

    def test_a_large_factor(self):
        body = {"product": str(self.product.pk), "unit": str(self.half.pk), "factor": "99999999"}
        self.assertIn("factor", self.send("post", UNITS, body, 400))
        self.send("post", UNITS, {**body, "factor": "100000"}, 201)
        Product.objects.filter(pk=self.product.pk).update(sale_price=D("9000000000"))
        self.suggest()

    def test_who_reads_the_price_of_a_customer(self):
        buyer = self.person("buyer", ROLE_PURCHASE_USER)
        self.send("get", f"/api/sales/prices/?products={self.product.pk}&customer={self.friend.pk}", None, 403, by=buyer)


class ReviewTests(PriceCase):
    """Faults that the code review found."""

    def test_rounding_never_gives_a_price_of_zero(self):
        Product.objects.filter(pk=self.product.pk).update(sale_price=D("2"))
        body = {"method": "percent", "value": "5", "rounding": "5.00"}
        self.assertIn("would be zero", str(self.send("post", f"{CHANGES}preview/", body, 400)["value"]))

    def test_the_history_keeps_the_name_of_a_unit_that_was_deleted(self):
        ProductUnit.objects.filter(pk=self.carton.pk).update(sale_price=D("115"))
        body = {"method": "percent", "value": "10"}
        shown = self.send("post", f"{CHANGES}preview/", body)
        change = self.send("post", CHANGES, {**body, "token": shown["token"]}, 201)["id"]
        self.send("delete", f"{UNITS}{self.carton.pk}/", None, 204)
        names = [line["unit_name"] for line in self.send("get", f"{CHANGES}{change}/")["lines"]]
        self.assertEqual(names, ["Piece", "Carton"])

    def test_a_unit_with_a_price_on_a_level_is_closed_and_not_deleted(self):
        ProductPrice.objects.create(level=self.wholesale, product=self.product, unit=self.carton, price=D("100"))
        self.send("delete", f"{UNITS}{self.carton.pk}/", None, 400)
        self.assertTrue(ProductPrice.objects.filter(unit=self.carton).exists())

    def test_a_unit_does_not_become_another_one(self):
        self.assertIn("unit", self.send("patch", f"{UNITS}{self.carton.pk}/", {"unit": str(self.half.pk)}, 400))
        self.send("patch", f"{UNITS}{self.carton.pk}/", {"unit": str(self.box.pk), "barcode": "NEW"})

    def test_a_price_that_does_not_fit_the_unit_of_the_product(self):
        small = ProductUnit.objects.create(product=self.product, unit=self.half, factor=D("0.01"))
        order = {
            "kind": "purchases", "partner": str(self.supplier.pk), "branch": str(self.branch.pk), "date": "2026-11-20",
            "warehouse": str(self.warehouse.pk),
            "lines": [{"product": str(self.product.pk), "unit": str(small.pk), "entered_quantity": "100", "entered_price": "99999999"}],
        }  # fmt: skip
        self.send("post", "/api/orders/", order, 400)
        invoice = self.draft()
        self.assertIn("entered_price", self.cartons(invoice, "10", "0.04", 400))
        self.cartons(invoice, "10", "0")

    def test_a_supplier_has_no_price_level(self):
        Partner.objects.filter(pk=self.customer.pk).update(price_level=self.wholesale)
        path = f"/api/partners/partners/{self.customer.pk}/"
        self.assertIsNone(self.send("patch", path, {"partner_type": "supplier"}, by=self.seller)["price_level"])

    def test_what_was_deleted_is_in_the_activity_log_with_its_name(self):
        price = CustomerPrice.objects.create(customer=self.customer, product=self.product, price=D("7"))
        self.send("delete", f"/api/sales/customer-prices/{price.pk}/", None, 204)
        steps = self.send("get", "/api/activity/?kind=customer_price")["rows"]
        self.assertEqual([(step["action"], step["name"]) for step in steps], [("delete", "Pump / Customer: 7.00")])

    def test_more_of_a_line_with_a_percentage_a_manager_gave(self):
        self.least("9.90")
        invoice = self.draft(by=self.head)
        line = self.line(invoice, by=self.head, quantity="1", unit_price="10", discount_percent="3.33")
        self.send("patch", f"{ITEMS}{line['id']}/", {"quantity": "2"}, by=self.seller)
        self.send("patch", f"{ITEMS}{line['id']}/", {"discount_percent": "4"}, 400, by=self.seller)

    def test_a_barcode_names_one_product(self):
        body = {"name": "A", "unit": str(self.unit.pk), "barcode": "628"}
        first = self.send("post", "/api/inventory/products/", body, 201)
        self.assertIn("barcode", self.send("post", "/api/inventory/products/", {**body, "name": "B"}, 400))
        # Two that share one from before can still be saved.
        Product.objects.filter(pk=self.product.pk).update(barcode="628")
        self.send("patch", f"/api/inventory/products/{first['id']}/", {"barcode": "628", "name": "A2"})

    def test_a_lowest_price_over_the_sale_price(self):
        path = f"/api/inventory/products/{self.product.pk}/"
        self.assertIn("minimum_price", self.send("patch", path, {"minimum_price": "12"}, 400))
        self.send("patch", path, {"minimum_price": "8"})
        self.assertIn("minimum_price", self.send("patch", path, {"sale_price": "7"}, 400))
        body = {"method": "percent", "value": "-30"}
        rows = self.send("post", f"{CHANGES}preview/", body)["rows"]
        self.assertEqual([row["under_minimum"] for row in rows], [True])
        # The seller is told the lowest price of the unit he writes.
        self.assertIn("(96.00)", str(self.cartons(self.draft(by=self.seller), "1", "90", 400, by=self.seller)))

    def test_products_by_their_ids(self):
        other = self.new_product("Other", stock="1", cost="1")
        found = self.send("get", f"/api/inventory/products/?ids={self.product.pk}")
        self.assertEqual([row["id"] for row in found], [str(self.product.pk)])
        self.assertEqual(len(self.send("get", f"/api/inventory/products/?ids={self.product.pk},{other.pk}")), 2)
        self.send("get", "/api/inventory/products/?ids=x", None, 400)
        self.send("get", "/api/inventory/products/?ids=" + ",".join([str(self.product.pk)] * 101), None, 400)


class PricesAtOnceTests(ErpAtOnceTestCase):
    def test_a_unit_that_is_saved_during_a_change_of_many_prices(self):
        box = Unit.objects.create(name="Carton", short_name="ctn")
        carton = ProductUnit.objects.create(product=self.product, unit=box, factor=D("12"), sale_price=D("100"))
        body = {"method": "percent", "value": "10"}
        self.client.force_authenticate(self.admin)
        shown = self.client.post(f"{CHANGES}preview/", body, format="json").data
        replies = self.at_once(
            ("post", CHANGES, {**body, "token": shown["token"]}), ("patch", f"{UNITS}{carton.pk}/", {"barcode": "NEW"}), hold=[carton]
        )
        self.assertEqual([reply.status_code for reply in replies], [201, 200])
        carton.refresh_from_db()
        self.assertEqual((carton.sale_price, carton.barcode), (D("110"), "NEW"))
