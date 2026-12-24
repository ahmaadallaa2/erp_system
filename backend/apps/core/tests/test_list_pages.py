from datetime import date
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from apps.accounting.models.account import Account
from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.journal import Journal
from apps.core.api.lists import fold
from apps.core.models.company import Branch, Company
from apps.inventory.models import StockTransaction, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.sales.models import SalesInvoice
from apps.users.models import User
from apps.users.roles import ROLE_BRANCH_MANAGER, assign_role

SALES = "/api/sales/invoices/"
PURCHASES = "/api/purchases/invoices/"
STOCK = "/api/inventory/stock-transactions/"
PARTNERS = "/api/partners/partners/"


class ListPagesTestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.main = Branch.objects.create(company=self.company, name="Main")
        self.second = Branch.objects.create(company=self.company, name="Second")
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.main, name="Main")
        self.warehouse2 = Warehouse.objects.create(company=self.company, branch=self.second, name="Second")
        self.a = Partner.objects.create(company=self.company, partner_type="both", name="مؤسسة الأمل")
        self.b = Partner.objects.create(company=self.company, partner_type="both", name="Zahra Trading")
        self.sign_in("admin@example.com", user_type="company_admin")

    def sign_in(self, email, **fields):
        user = User.objects.create_user(
            email=email, password="password", full_name="User", company=self.company, **fields
        )
        self.client.force_authenticate(user)
        return user

    def sale(self, day, customer=None, status="draft", total="10.00", branch=None):
        branch = branch or self.main
        invoice = SalesInvoice.objects.create(
            company=self.company,
            branch=branch,
            customer=customer or self.a,
            warehouse=self.warehouse if branch == self.main else self.warehouse2,
            date=date(2026, 11, day),
        )
        SalesInvoice.objects.filter(pk=invoice.pk).update(status=status, total_amount=Decimal(total))
        return str(invoice.pk)

    def ids(self, url, **params):
        response = self.client.get(url, {"page": 1, **params})
        self.assertEqual(response.status_code, 200, response.data)
        return [str(row["id"]) for row in response.data["results"]]

    def test_the_plain_list_stays_an_array(self):
        self.sale(1)

        self.assertIsInstance(self.client.get(SALES).data, list)
        self.assertEqual(self.client.get(SALES, {"page": 1}).data["count"], 1)

    def test_pages_cover_every_invoice_once_when_the_sort_column_ties(self):
        expected = {self.sale(1) for _ in range(5)}

        for ordering in ("", "date", "-customer", "total"):
            with self.subTest(ordering=ordering):
                seen = [
                    pk for page in (1, 2, 3) for pk in self.ids(SALES, page=page, page_size=2, ordering=ordering)
                ]
                self.assertEqual((len(seen), set(seen)), (5, expected))

    def test_ordering(self):
        first = self.sale(1, self.b, total="30.00")
        second = self.sale(2, self.a, total="20.00")

        self.assertEqual(self.ids(SALES), [second, first])
        self.assertEqual(self.ids(SALES, ordering="date"), [first, second])
        self.assertEqual(self.ids(SALES, ordering="total"), [second, first])
        self.assertEqual(self.client.get(SALES, {"page": 1, "ordering": "company"}).status_code, 400)

    def test_status_takes_more_than_one_value(self):
        draft, posted, cancelled = (self.sale(3), self.sale(2, status="posted"), self.sale(1, status="cancelled"))

        self.assertEqual(self.ids(SALES, status="draft,posted"), [draft, posted])
        self.assertEqual(self.ids(SALES, status="cancelled"), [cancelled])

    def test_search_matches_number_and_name_across_letter_variants(self):
        arabic, latin = self.sale(2, self.a), self.sale(1, self.b)

        for term, expected in (
            ("موسسه الامل", [arabic]),
            ("ZAHRA", [latin]),
            ("sinv-٠٠٠٠٢", [latin]),
            ("  ", [arabic, latin]),
            ("%", []),
        ):
            with self.subTest(term=term):
                self.assertEqual(self.ids(SALES, search=term), expected)

    def test_python_and_database_fold_alike(self):
        name = "أإآ ىةؤئ ٠٩۰۹ شُركـــة ABC"
        Partner.objects.filter(pk=self.b.pk).update(name=name)
        invoice = self.sale(1, self.b)

        self.assertEqual(fold(name), "ااا يهوي 0909 شركه abc")
        self.assertEqual(self.ids(SALES, search=name), [invoice])

    def test_summary(self):
        self.sale(5, total="10.00")
        oldest = self.sale(3, self.b, total="5.50")
        self.sale(1, status="posted", total="100.00")
        self.sale(1, status="cancelled", total="7.00")

        summary = self.client.get(f"{SALES}summary/").data
        self.assertEqual(
            {name: (summary[name]["count"], summary[name]["total"]) for name in ("draft", "posted", "cancelled")},
            {"draft": (2, "15.50"), "posted": (1, "100.00"), "cancelled": (1, "7.00")},
        )
        self.assertEqual(summary["oldest_draft"]["id"], oldest)

        filtered = self.client.get(f"{SALES}summary/", {"customer": str(self.b.pk), "status": "posted"}).data
        self.assertEqual((filtered["draft"]["count"], filtered["posted"]["count"]), (1, 0))

    def test_summary_and_pages_keep_the_branch_scope(self):
        own = self.sale(1, total="10.00")
        self.sale(2, total="99.00", branch=self.second)
        assign_role(self.sign_in("bm@example.com", branch=self.main), ROLE_BRANCH_MANAGER)

        self.assertEqual(self.ids(SALES), [own])
        self.assertEqual(self.client.get(f"{SALES}summary/").data["draft"]["total"], "10.00")

    def test_purchases_work_the_same_way(self):
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.main,
            supplier=self.b,
            warehouse=self.warehouse,
            invoice_date=date(2026, 11, 1),
        )

        self.assertEqual(self.ids(PURCHASES, search="zahra", ordering="-date", status="draft"), [str(invoice.pk)])
        self.assertEqual(self.client.get(PURCHASES, {"page": 1}).data["results"][0]["supplier_name"], "Zahra Trading")
        summary = self.client.get(f"{PURCHASES}summary/").data
        self.assertEqual((summary["draft"]["count"], summary["oldest_draft"]["date"]), (1, "2026-11-01"))

    def test_stock_transactions(self):
        receipt = StockTransaction.objects.create(
            company=self.company, transaction_type="IN", source_warehouse=self.warehouse,
            date=date(2026, 11, 1), reference="PINV-00007",
        )
        transfer = StockTransaction.objects.create(
            company=self.company, transaction_type="TRANSFER", source_warehouse=self.warehouse,
            destination_warehouse=self.warehouse2, date=date(2026, 11, 2),
        )

        self.assertEqual(self.ids(STOCK), [str(transfer.pk), str(receipt.pk)])
        self.assertEqual(self.ids(STOCK, search="pinv-00007"), [str(receipt.pk)])
        self.assertEqual(self.ids(STOCK, warehouse=str(self.warehouse2.pk)), [str(transfer.pk)])
        self.assertEqual(self.ids(STOCK, ordering="date"), [str(receipt.pk), str(transfer.pk)])

    def test_partner_balances_load_in_one_query_with_the_same_value(self):
        journal = Journal.objects.create(company=self.company, code="GEN", name="General", type="general")
        receivable = Account.objects.filter(
            company=self.company, account_type="asset", allow_reconciliation=True, is_postable=True
        ).first()
        capital = Account.objects.get(company=self.company, code="3001", is_deleted=False)
        for amount, post in ((100, True), (40, True), (999, False)):
            entry = JournalEntry.objects.create(company=self.company, journal=journal, date=date(2026, 11, 1))
            JournalItem.objects.create(
                entry=entry, account=receivable, partner=self.a, description="x", debit=Decimal(amount), credit=Decimal(0)
            )
            JournalItem.objects.create(
                entry=entry, account=capital, description="x", debit=Decimal(0), credit=Decimal(amount)
            )
            if post:
                entry.post()

        with CaptureQueriesContext(connection) as queries:
            rows = {row["id"]: Decimal(row["current_balance"]) for row in self.client.get(PARTNERS).data}

        self.assertLessEqual(len(queries), 2)
        self.assertEqual(rows[str(self.a.pk)], Partner.objects.get(pk=self.a.pk).current_balance)
        self.assertEqual(rows[str(self.a.pk)], Decimal("-140.00"))
        self.assertEqual(self.client.get(f"{PARTNERS}customers/", {"page_size": 1}).data["count"], 2)
