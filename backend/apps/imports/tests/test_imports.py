from decimal import Decimal
from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from openpyxl import Workbook, load_workbook

from apps.core.models.company import Branch
from apps.core.tests.erp import ErpTestCase
from apps.imports.columns import COLUMNS
from apps.inventory.models import Category, Product, StockTransaction, Warehouse
from apps.partners.models import Partner
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_INVENTORY_MANAGER, ROLE_SALES_USER

D = Decimal
PRODUCTS = ["كود الصنف", "اسم الصنف", "الوحدة", "التصنيف", "سعر البيع"]


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-15")
class ImportTests(ErpTestCase):
    def send(self, kind, titles, *rows, save=False, code=200, **extra):
        book = Workbook()
        book.active.append(titles)
        for row in rows:
            book.active.append(row)
        out = BytesIO()
        book.save(out)
        return self.upload(kind, out.getvalue(), save, code, **extra)

    def upload(self, kind, content, save=False, code=200, name="file.xlsx", **extra):
        body = {"file": SimpleUploadedFile(name, content), "save": save, **extra}
        reply = self.client.post(f"/api/imports/{kind}/", body, format="multipart")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def errors(self, report):
        return [(e["row"], e["column"], e["message"]) for e in report["errors"]]

    def test_products(self):
        rows = [[None, "مضخة كبيرة", "Piece", "مضخات", 250.5], ["P-7", "Hose", "pcs", "goods", "١٬٢٠٠٫٥"], ["PROD-000900", "Cap", "PCS", None, None]]
        report = self.send("products", PRODUCTS, *rows)
        self.assertEqual((report["total"], report["new"], report["errors"], report["saved"]), (3, 3, [], False))
        self.assertEqual(report["new_categories"], ["مضخات"])
        self.assertEqual(Product.objects.count(), 1)  # checking saves nothing

        self.assertTrue(self.send("products", PRODUCTS, *rows, save=True)["saved"])
        pump, hose = Product.objects.get(name="مضخة كبيرة"), Product.objects.get(name="Hose")
        self.assertEqual((pump.sale_price, pump.category.name, pump.unit, pump.created_by), (D("250.50"), "مضخات", self.unit, self.admin))
        self.assertEqual((hose.sku, hose.sale_price, hose.category), ("P-7", D("1200.50"), self.category))
        # The system goes on after the largest code of its own shape.
        self.assertEqual(pump.sku, "PROD-000901")

    def test_details_of_products(self):
        titles = [*PRODUCTS, "العلامة التجارية", "رقم القطعة", "الحد الأقصى", "المورد الرئيسي"]
        rows = [[None, "Hose", "Piece", None, 5, "Bosch", "007", 50, "supplier"], [None, "Cap", "Piece", None, 5, None, None, None, self.supplier.code]]
        self.assertTrue(self.send("products", titles, *rows, save=True)["saved"])
        hose = Product.objects.get(name="Hose")
        self.assertEqual((hose.brand, hose.part_number, hose.maximum_stock, hose.main_supplier), ("Bosch", "007", D("50"), self.supplier))
        self.assertEqual(Product.objects.get(name="Cap").main_supplier, self.supplier)
        report = self.send("products", titles, [None, "Lid", "Piece", None, 5, None, None, None, "Customer"])
        self.assertEqual(self.errors(report), [(2, "المورد الرئيسي", "There is no supplier 'Customer'.")])

    def test_all_or_nothing(self):
        report = self.send(
            "products", PRODUCTS,
            [None, "Good", "Piece", "New one", 5], [None, "Bad", "Box", None, "abc"], [None, None, "Piece", None, -1],
            [None, "Good", "Piece", None, 5], save=True,
        )  # fmt: skip
        self.assertFalse(report["saved"])
        self.assertEqual(
            self.errors(report),
            [
                (3, "سعر البيع", "A valid number is required."),
                (3, "الوحدة", "There is no unit 'Box'. Add it on the Units page first."),
                (4, "سعر البيع", "Ensure this value is greater than or equal to 0."),
                (4, "اسم الصنف", "This field is required."),
                (5, "اسم الصنف", "The same value is in row 2."),
            ],
        )
        self.assertEqual((Product.objects.count(), Category.objects.count()), (1, 1))

    def test_a_known_code_changes_the_record(self):
        report = self.send("products", PRODUCTS, [self.product.sku, None, None, None, 99], save=True)
        self.assertEqual((report["new"], report["updated"], report["saved"]), (0, 1, True))
        self.product.refresh_from_db()
        self.assertEqual((self.product.sale_price, self.product.name, self.product.category), (D("99.00"), "Pump", self.category))

    def test_the_same_file_twice(self):
        row = [None, "Hose", "Piece", None, 5]
        self.send("products", PRODUCTS, row, save=True)
        again = self.send("products", PRODUCTS, row, save=True)
        self.assertIn("already here", again["errors"][0]["message"])
        self.assertEqual(Product.objects.filter(name="Hose").count(), 1)

    def test_partners(self):
        titles = ["Name", "Type", "Phone", "Email", "Opening balance", "Payment days", "Building number", "Favourite colour"]
        report = self.send(
            "partners", titles,
            ["Al Noor", "عميل", 966500000000.0, None, -20.456, 30, 1234, "blue"], ["Al Fajr", "Supplier", "0501234567"],
            save=True,
        )  # fmt: skip
        self.assertEqual((report["saved"], report["ignored_columns"]), (True, ["Favourite colour"]))
        noor, fajr = Partner.objects.get(name="Al Noor"), Partner.objects.get(name="Al Fajr")
        self.assertEqual((noor.phone, noor.initial_balance, noor.payment_days, noor.building_number), ("966500000000", D("-20.46"), 30, "1234"))
        self.assertEqual((fajr.phone, fajr.partner_type), ("0501234567", "supplier"))
        wrong = self.send("partners", titles, ["X", "friend"], ["Y", "both", None, "not-an-email", None, 1.5], ["Z", None])
        self.assertEqual([e[:2] for e in self.errors(wrong)], [(2, "Type"), (3, "Payment days"), (3, "Email"), (4, "Type")])
        self.assertIn("عميل / Customer", wrong["errors"][0]["message"])

    def test_a_sales_user_cannot_bring_in_a_credit_limit(self):
        self.as_user(self.person("rep", ROLE_SALES_USER))
        report = self.send("partners", ["Name", "Type", "Credit limit"], ["A", "Customer", 500], ["B", "Customer", None])
        self.assertEqual([e[:2] for e in self.errors(report)], [(2, "Credit limit")])

    def test_opening_stock(self):
        hose = self.new_product("Hose", cost="7")
        titles = ["Code", "Name", "Quantity", "Unit cost"]
        rows = [[hose.sku, None, 12.5, None], [None, "pump", 3, 11]]
        self.assertIn("warehouse", self.send("stock", titles, *rows, code=400))
        report = self.send("stock", titles, *rows, save=True, warehouse=str(self.warehouse.pk), date="2026-11-01")
        document = StockTransaction.objects.get(pk=report["document"]["id"])
        self.assertEqual((document.status, document.reason, str(document.date)), ("draft", "opening", "2026-11-01"))
        lines = {i.product.name: (i.quantity, i.unit_cost) for i in document.items.all()}
        self.assertEqual(lines, {"Hose": (D("12.50"), D("7.00")), "Pump": (D("3.00"), D("11.00"))})
        self.assertEqual(self.stock_of(), D("100"))  # until it is posted
        self.client.post(f"/api/inventory/stock-transactions/{document.pk}/post/")
        self.assertEqual((self.stock_of(), self.stock_of(hose)), (D("103"), D("12.50")))

    def test_opening_stock_mistakes(self):
        self.new_product("Visit", kind="service")
        self.new_product("Pump")
        rows = [["NO-1", None, 1], [None, "Visit", 1], [None, "Pump", 1], [self.product.sku, None, 0], [None, None, 4], [self.product.sku, None, 2]]
        report = self.send("stock", ["Code", "Name", "Quantity"], *rows, save=True, warehouse=str(self.warehouse.pk))
        self.assertEqual([e[0] for e in self.errors(report)], [2, 3, 4, 5, 6, 7])
        self.assertFalse(StockTransaction.objects.exists())

    def test_files_that_are_refused(self):
        self.assertIn("not an Excel file", str(self.upload("products", b"name,unit\n", code=400)))
        self.assertIn("5 MB", str(self.upload("products", b"0" * (5 * 1024 * 1024 + 1), code=400)))
        self.assertIn("Missing", str(self.send("products", ["Colour"], ["x"], code=400)))
        self.assertIn("no rows", str(self.send("products", PRODUCTS, code=400)))
        self.assertIn("twice", str(self.send("products", ["Name", "اسم الصنف", "Unit"], ["a", "b", "c"], code=400)))
        many = [[None, f"P{n}", "Piece"] for n in range(2001)]
        self.assertIn("2000 rows", str(self.send("products", PRODUCTS, *many, code=400)))

    def test_the_template_can_be_filled_and_sent(self):
        for lang in ("ar", "en"):
            for kind, columns in COLUMNS.items():
                reply = self.client.get(f"/api/imports/{kind}/template/", {"lang": lang})
                book = load_workbook(BytesIO(reply.content))
                titles = [c.value for c in book.worksheets[0][1]]
                self.assertEqual(titles, [c.title(lang) for c in columns])
                self.assertEqual(len(book.worksheets), 2)
        data = {"name": "From the template", "unit": "Piece", "product_type": "Service"}
        for at, column in enumerate(COLUMNS["products"], start=1):
            book_sheet = data.get(column.key)
            if at == 1:
                filled = load_workbook(BytesIO(self.client.get("/api/imports/products/template/", {"lang": "en"}).content))
            filled.worksheets[0].cell(2, at, book_sheet)
        out = BytesIO()
        filled.save(out)
        self.assertTrue(self.upload("products", out.getvalue(), save=True)["saved"])
        self.assertEqual(Product.objects.get(name="From the template").product_type, "service")

    def test_who(self):
        self.as_user(self.person("books", ROLE_ACCOUNTANT))
        self.send("products", PRODUCTS, [None, "A", "Piece"], code=403)
        self.assertEqual(self.client.get("/api/imports/unknown/template/").status_code, 403)
        jeddah = Branch.objects.create(company=self.company, name="Jeddah")
        there = Warehouse.objects.create(company=self.company, branch=jeddah, name="West")
        self.as_user(self.person("west", ROLE_INVENTORY_MANAGER, branch=jeddah))
        rows = [self.product.sku, None, 1]
        self.send("stock", ["Code", "Name", "Quantity"], rows, warehouse=str(self.warehouse.pk), code=400)
        self.send("stock", ["Code", "Name", "Quantity"], rows, warehouse=str(there.pk))
