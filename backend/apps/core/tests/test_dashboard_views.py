"""The five dashboard views: /api/dashboard/{overview,sales,purchases,inventory,finance}/."""

import uuid
from datetime import date
from decimal import Decimal
from unittest.mock import patch

from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from apps.accounting.models import Account, Journal, JournalEntry, JournalItem, Payment
from apps.accounting.services.reports import FinancialReportService
from apps.core.models.company import Branch, Company
from apps.core.services.dashboard import dashboard_summary
from apps.inventory.models import (
    Category,
    Product,
    StockBalance,
    StockMovement,
    StockTransaction,
    Unit,
    Warehouse,
)
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.sales.models import SalesInvoice
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import (
    ROLE_ACCOUNTANT,
    ROLE_AUDITOR,
    ROLE_BRANCH_MANAGER,
    ROLE_COMPANY_ADMIN,
    ROLE_INVENTORY_USER,
    ROLE_PURCHASE_USER,
    ROLE_SALES_USER,
    set_user_roles,
)

TODAY = date(2026, 11, 15)
VIEWS = ("overview", "sales", "purchases", "inventory", "finance")
YEAR = {"start_date": "2025-12-01", "end_date": "2026-11-15"}


class DashboardViewsTestCase(APITestCase):
    def setUp(self):
        clock = patch("django.utils.timezone.localdate", return_value=TODAY)
        clock.start()
        self.addCleanup(clock.stop)

        self.company = Company.objects.create(name="Company")
        self.branch = Branch.objects.create(company=self.company, name="A")
        self.other_branch = Branch.objects.create(company=self.company, name="B")
        self.foreign = Company.objects.create(name="Foreign")
        self.foreign_branch = Branch.objects.create(company=self.foreign, name="F")

        self.partner = Partner.objects.create(company=self.company, partner_type="both", name="Partner")
        self.second = Partner.objects.create(company=self.company, partner_type="both", name="Second")
        self.unit = Unit.objects.create(name="Piece", short_name="PCS")
        self.top = Category.objects.create(company=self.company, name="Top")
        self.sub = Category.objects.create(company=self.company, name="Sub", parent=self.top)
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="WA")
        self.other_warehouse = Warehouse.objects.create(company=self.company, branch=self.other_branch, name="WB")
        self.product = self.make_product("P1", self.sub, "10.00")
        self.idle = self.make_product("P2", self.top, "3.00")

        self.admin = self.make_user(ROLE_COMPANY_ADMIN, None)
        self.manager = self.make_user(ROLE_BRANCH_MANAGER, self.branch)

    # --- Records -------------------------------------------------------------

    def make_user(self, role, branch):
        user = User.objects.create_user(
            email=f"{uuid.uuid4()}@example.com", password="x", full_name="U", company=self.company, branch=branch
        )
        if role:
            set_user_roles(user, [role])
        return user

    def make_product(self, name, category, cost):
        product = Product.objects.create(company=self.company, category=category, unit=self.unit, name=name)
        Product.objects.filter(pk=product.pk).update(average_cost=Decimal(cost))
        return product

    def sale(self, day, total, branch=None, state="posted", paid="0.00", customer=None, product=None, deleted=False):
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=branch or self.branch, customer=customer or self.partner, date=day
        )
        SalesInvoiceItem.objects.create(
            invoice=invoice, product=product or self.product, quantity=Decimal("1"), unit_price=Decimal(total)
        )
        SalesInvoice.objects.filter(pk=invoice.pk).update(
            status=state, total_amount=Decimal(total), amount_paid=Decimal(paid), is_deleted=deleted
        )
        return invoice

    def purchase(self, day, lines, shipping="0.00", clearance="0.00", state="posted", branch=None):
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=branch or self.branch,
            supplier=self.partner,
            warehouse=self.warehouse if branch in (None, self.branch) else self.other_warehouse,
            invoice_date=day,
        )
        PurchaseInvoiceItem.objects.create(
            invoice=invoice, product=self.product, quantity=Decimal("2"), unit_price=Decimal(lines) / 2
        )
        PurchaseInvoice.objects.filter(pk=invoice.pk).update(
            status=state,
            shipping_cost=Decimal(shipping),
            clearance_cost=Decimal(clearance),
            total_amount=Decimal(lines) + Decimal(shipping) + Decimal(clearance),
        )
        return invoice

    def pay(self, kind, day, amount, branch=None, state="posted"):
        payment = Payment.objects.create(
            company=self.company,
            branch=branch or self.branch,
            partner=self.partner,
            payment_type=kind,
            payment_method="cash",
            account=Account.objects.get(company=self.company, code="1002", is_deleted=False),
            amount=Decimal(amount),
            date=day,
        )
        Payment.objects.filter(pk=payment.pk).update(status=state)

    def book(self, day, debit, credit, amount, branch=None, state="posted", deleted=False):
        journal, _ = Journal.objects.get_or_create(
            company=self.company, code="GEN", defaults={"name": "General", "type": "general"}
        )
        entry = JournalEntry.objects.create(company=self.company, branch=branch, journal=journal, date=day)
        for code, side in ((debit, "debit"), (credit, "credit")):
            account = Account.objects.get(company=self.company, code=code, is_deleted=False)
            JournalItem.objects.create(
                entry=entry, account=account, description="Test", **{side: Decimal(amount)}
            )
        JournalEntry.objects.filter(pk=entry.pk).update(status=state, is_deleted=deleted)

    def stock(self, product, warehouse, quantity, reorder="0.00"):
        StockBalance.objects.create(
            company=self.company,
            product=product,
            warehouse=warehouse,
            quantity=Decimal(quantity),
            reorder_point=Decimal(reorder),
        )

    def move(self, kind, day, quantity, source, target=None, state="posted"):
        document = StockTransaction.objects.create(
            company=self.company, transaction_type=kind, source_warehouse=source, destination_warehouse=target, date=day
        )
        StockMovement.objects.create(transaction=document, product=self.product, quantity=Decimal(quantity))
        StockTransaction.objects.filter(pk=document.pk).update(status=state)

    def ask(self, view, user=None, status=200, **params):
        self.client.force_authenticate(user or self.admin)
        response = self.client.get(f"/api/dashboard/{view}/", params)
        self.assertEqual(response.status_code, status, response.content)
        return response.json()

    # --- Access --------------------------------------------------------------

    def test_each_view_needs_the_permission_of_its_records(self):
        allowed = {
            ROLE_COMPANY_ADMIN: set(VIEWS),
            ROLE_AUDITOR: set(VIEWS),
            ROLE_BRANCH_MANAGER: {"overview", "sales", "purchases", "inventory"},
            ROLE_ACCOUNTANT: {"overview", "sales", "purchases", "finance"},
            ROLE_SALES_USER: {"overview", "sales", "inventory"},
            ROLE_PURCHASE_USER: {"overview", "purchases", "inventory"},
            ROLE_INVENTORY_USER: {"overview", "inventory"},
            None: {"overview"},
        }
        for role, views in allowed.items():
            user = self.make_user(role, self.branch)
            for view in VIEWS:
                with self.subTest(role=role, view=view):
                    self.ask(view, user, status=200 if view in views else 403)

    def test_overview_is_null_where_the_user_may_not_read(self):
        reads = {
            ROLE_COMPANY_ADMIN: {"sales", "purchases", "profit", "cash", "inventory"},
            ROLE_BRANCH_MANAGER: {"sales", "purchases", "cash", "inventory"},
            ROLE_ACCOUNTANT: {"sales", "purchases", "profit", "cash"},
            ROLE_SALES_USER: {"sales", "inventory"},
            ROLE_INVENTORY_USER: {"inventory"},
            None: set(),
        }
        for role, expected in reads.items():
            with self.subTest(role=role):
                reply = self.ask("overview", self.make_user(role, self.branch))
                parts = ("sales", "purchases", "profit", "cash", "inventory")
                self.assertEqual({part for part in parts if reply[part] is not None}, expected)

    def test_day_by_day(self):
        self.sale(date(2026, 11, 2), "100")
        self.sale(date(2026, 11, 2), "50", branch=self.other_branch)
        self.sale(date(2026, 11, 4), "60")
        self.sale(date(2026, 11, 3), "999", state="draft")
        self.sale(date(2026, 10, 31), "999")
        self.purchase(date(2026, 11, 5), "80", shipping="20")
        period = {"start_date": "2026-11-01", "end_date": "2026-11-05"}

        reply = self.ask("days", **period)
        self.assertEqual(
            [(d["date"][-2:], d["total"], d["count"]) for d in reply["days"]],
            [("01", "0.00", 0), ("02", "150.00", 2), ("03", "0.00", 0), ("04", "60.00", 1), ("05", "0.00", 0)],
        )
        self.assertEqual((reply["total"], reply["active_days"], reply["average"]), ("210.00", 2, "105.00"))
        self.assertEqual(reply["best"], {"date": "2026-11-02", "total": "150.00", "count": 2})
        self.assertEqual(self.ask("days", self.manager, **period)["total"], "160.00")  # the branch of the manager

        bought = self.ask("days", measure="purchases", **period)
        self.assertEqual((bought["measure"], bought["best"]["date"], bought["total"]), ("purchases", "2026-11-05", "100.00"))
        self.assertIsNone(self.ask("days", start_date="2026-09-01", end_date="2026-09-30")["best"])

    def test_day_by_day_agrees_with_the_months(self):
        for day in (date(2025, 12, 1), date(2026, 3, 9), date(2026, 11, 15)):
            self.sale(day, "33.33")
        days = self.ask("days", **YEAR)
        self.assertEqual((len(days["days"]), days["total"]), (350, self.ask("sales", **YEAR)["revenue"]["value"]))

    def test_day_by_day_follows_the_permissions_and_the_limits(self):
        seller, buyer = self.make_user(ROLE_SALES_USER, self.branch), self.make_user(ROLE_PURCHASE_USER, self.branch)
        self.ask("days", seller)
        self.ask("days", seller, status=403, measure="purchases")
        self.ask("days", buyer, measure="purchases")
        self.ask("days", buyer, status=403)
        self.ask("days", self.make_user(None, self.branch), status=403)
        self.ask("days", status=400, measure="profit")
        self.ask("days", status=400, start_date="2025-10-11", end_date="2026-11-15")
        self.ask("days", start_date="2025-10-12", end_date="2026-11-15")

    def test_parts_of_the_inventory_view_follow_the_permissions(self):
        self.assertIsNone(self.ask("inventory", self.make_user(ROLE_SALES_USER, self.branch))["monthly"])
        reply = self.ask("inventory", self.make_user(ROLE_PURCHASE_USER, self.branch))
        self.assertIsNone(reply["monthly"])
        self.assertIsNone(reply["not_sold"])

    def test_a_user_without_a_branch_or_without_a_company_is_refused(self):
        lost = self.make_user(ROLE_SALES_USER, None)
        outsider = User.objects.create_user(email="out@example.com", password="x", full_name="O")
        for view in VIEWS:
            with self.subTest(view=view):
                self.ask(view, lost, status=403)
                self.ask(view, outsider, status=403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/dashboard/sales/").status_code, 401)

    def test_branch_only_narrows_the_scope(self):
        self.sale(date(2026, 11, 3), "100.00")
        self.sale(date(2026, 11, 3), "1000.00", branch=self.other_branch)

        self.assertEqual(self.ask("sales")["revenue"]["value"], "1100.00")
        self.assertEqual(self.ask("sales", branch=self.other_branch.pk)["revenue"]["value"], "1000.00")

        own = self.ask("sales", self.manager)
        self.assertEqual(own["revenue"]["value"], "100.00")
        self.assertEqual([row["name"] for row in own["branches"]], ["A"])
        self.assertEqual(self.ask("sales", self.manager, branch=self.branch.pk)["revenue"]["value"], "100.00")

        for view in ("overview", "sales", "purchases", "inventory"):
            with self.subTest(view=view):
                self.ask(view, self.manager, status=403, branch=self.other_branch.pk)
        self.ask("sales", status=403, branch=self.foreign_branch.pk)
        self.ask("sales", status=403, branch=uuid.uuid4())
        self.ask("sales", status=400, branch="nonsense")

    def test_views_are_read_only(self):
        self.client.force_authenticate(self.admin)
        for view in VIEWS:
            self.assertEqual(self.client.post(f"/api/dashboard/{view}/", {}).status_code, 405)

    # --- Period --------------------------------------------------------------

    def test_default_period_is_the_last_twelve_months(self):
        reply = self.ask("sales")

        self.assertEqual((reply["start_date"], reply["end_date"]), ("2025-12-01", "2026-11-15"))
        self.assertEqual((reply["previous_start_date"], reply["previous_end_date"]), ("2024-12-16", "2025-11-30"))
        self.assertEqual(len(reply["monthly"]), 12)
        self.assertEqual([row["month"] for row in reply["monthly"] if row["partial"]], ["2026-11-01"])

    @override_settings(ANALYTICS_FIXED_TODAY="2024-01-31")
    def test_a_frozen_dataset_has_its_own_day(self):
        """A demo server stands on the last day of its data, so its newest months are not empty."""
        for view in VIEWS:
            reply = self.ask(view)
            self.assertEqual((reply["as_of"], reply["end_date"]), ("2024-01-31", "2024-01-31"), view)
        self.assertEqual(reply["start_date"], "2023-02-01")
        self.client.force_authenticate(self.admin)
        self.assertEqual(str(self.client.get("/api/dashboard/").data["as_of"]), "2024-01-31")

    def test_months_cut_by_the_period_are_partial(self):
        monthly = self.ask("sales", start_date="2026-01-10", end_date="2026-03-31")["monthly"]

        self.assertEqual([row["partial"] for row in monthly], [True, False, False])
        self.assertEqual((monthly[0]["start_date"], monthly[0]["end_date"]), ("2026-01-10", "2026-01-31"))

    def test_wrong_periods_are_refused(self):
        for params in (
            {"start_date": "2026-02-01", "end_date": "2026-01-01"},
            {"start_date": "2010-01-01", "end_date": "2026-01-01"},
            {"start_date": "0001-01-01"},
            {"end_date": "0001-01-01"},
            {"end_date": "9999-12-31"},
            {"start_date": "yesterday"},
        ):
            with self.subTest(**params):
                self.ask("overview", status=400, **params)

    def test_an_empty_period_is_zero_and_has_no_change(self):
        for view in VIEWS:
            self.ask(view)
        sales = self.ask("sales")
        self.assertEqual(sales["revenue"], {"value": "0.00", "previous": None, "change_percent": None})
        self.assertEqual(sales["invoice_count"], {"value": 0, "previous": None, "change_percent": None})
        self.assertEqual(sales["average_invoice"], {"value": None, "previous": None, "change_percent": None})
        self.assertEqual({row["total"] for row in sales["monthly"]}, {"0.00"})
        self.assertEqual({row["year_earlier"] for row in sales["monthly"]}, {None})
        self.assertEqual(sales["top_customers"], [])
        finance = self.ask("finance")
        self.assertEqual(finance["profit"]["net_profit"], {"value": "0.00", "previous": None, "change_percent": None})
        self.assertEqual({row["net"] for row in finance["cash"]["monthly"]}, {"0.00"})
        self.assertIsNone(finance["receivables"]["ages"][0]["share"])

    # --- Sales and purchases ---------------------------------------------------

    def test_sales_counts_posted_documents_only(self):
        self.sale(date(2026, 11, 3), "100.00", paid="40.00")
        self.sale(date(2026, 10, 3), "50.00", customer=self.second, product=self.idle)
        self.sale(date(2026, 11, 4), "7.00", state="draft")
        self.sale(date(2026, 11, 4), "500.00", state="cancelled")
        self.sale(date(2026, 11, 4), "900.00", deleted=True)
        self.sale(date(2025, 11, 10), "80.00")
        self.sale(date(2025, 11, 20), "20.00")

        reply = self.ask("sales")

        self.assertEqual(reply["revenue"], {"value": "150.00", "previous": "100.00", "change_percent": "50.0"})
        self.assertEqual(reply["invoice_count"], {"value": 2, "previous": 2, "change_percent": "0.0"})
        self.assertEqual(reply["average_invoice"]["value"], "75.00")
        self.assertEqual(reply["unpaid"], "210.00")
        self.assertEqual(
            [(row["name"], row["total"], row["count"], row["share"]) for row in reply["top_customers"]],
            [("Partner", "100.00", 1, "66.7"), ("Second", "50.00", 1, "33.3")],
        )
        self.assertEqual([(r["name"], r["total"]) for r in reply["top_products"]], [("P1", "100.00"), ("P2", "50.00")])
        # A sub-category counts under its top-level category.
        self.assertEqual([(r["name"], r["total"], r["share"]) for r in reply["categories"]], [("Top", "150.00", "100.0")])
        self.assertEqual([(r["name"], r["total"]) for r in reply["branches"]], [("A", "150.00"), ("B", "0.00")])
        self.assertEqual(reply["notes"], ["no_product_profit"])

    def test_a_year_earlier_covers_the_same_days(self):
        self.sale(date(2025, 11, 10), "80.00")
        self.sale(date(2025, 11, 20), "20.00")

        monthly = {row["month"]: row["year_earlier"] for row in self.ask("sales")["monthly"]}

        # November 2026 runs to the 15th, so the invoice of 20 November 2025 is not compared with it.
        self.assertEqual(monthly["2026-11-01"], "80.00")
        # Before the first invoice there is nothing to compare with; that is not zero.
        self.assertIsNone(monthly["2026-10-01"])

    def test_only_ten_rows_are_ranked(self):
        for number in range(12):
            customer = Partner.objects.create(company=self.company, partner_type="customer", name=f"C{number}")
            self.sale(date(2026, 11, 1), f"{number + 1}.00", customer=customer)

        rows = self.ask("sales")["top_customers"]
        self.assertEqual([row["name"] for row in rows][:2] + [len(rows)], ["C11", "C10", 10])

    def test_purchases(self):
        self.purchase(date(2026, 11, 2), "90.00", shipping="6.00", clearance="4.00")
        self.purchase(date(2026, 11, 2), "70.00", state="cancelled")
        self.purchase(date(2026, 11, 2), "33.00", branch=self.other_branch)

        reply = self.ask("purchases", branch=self.branch.pk)

        self.assertEqual(reply["total"]["value"], "100.00")
        self.assertEqual((reply["shipping"]["value"], reply["shipping"]["share"]), ("6.00", "6.0"))
        self.assertEqual((reply["clearance"]["value"], reply["clearance"]["previous"]), ("4.00", None))
        self.assertEqual([(r["name"], r["total"], r["share"]) for r in reply["top_suppliers"]], [("Partner", "100.00", "100.0")])
        product = reply["top_products"][0]
        self.assertEqual((product["total"], product["quantity"], product["share"]), ("90.00", "2.00", "100.0"))
        self.assertEqual(reply["monthly"][-1]["total"], "100.00")

    # --- Inventory -------------------------------------------------------------

    def test_inventory_value_low_stock_and_products_not_sold(self):
        self.stock(self.product, self.warehouse, "5.00", reorder="5.00")
        self.stock(self.product, self.other_warehouse, "20.00", reorder="5.00")
        self.stock(self.idle, self.warehouse, "2.00")
        self.sale(date(2026, 8, 17), "9.00")  # exactly 90 days ago
        self.sale(date(2026, 8, 16), "9.00", product=self.idle)
        self.sale(date(2026, 11, 1), "9.00", product=self.idle, state="cancelled")

        reply = self.ask("inventory")

        self.assertEqual((reply["value"], reply["items"]), ("256.00", 2))
        self.assertEqual([(r["name"], r["total"]) for r in reply["warehouses"]], [("WB", "200.00"), ("WA", "56.00")])
        self.assertEqual([(r["name"], r["total"]) for r in reply["categories"]], [("Top", "256.00")])
        self.assertEqual(reply["low_stock"]["count"], 1)
        low = reply["low_stock"]["products"][0]
        self.assertEqual((low["name"], low["warehouse_name"], low["quantity"]), ("P1", "WA", "5.00"))
        idle = reply["not_sold"]
        self.assertEqual((idle["count"], idle["value"], idle["since"]), (1, "6.00", "2026-08-17"))
        self.assertEqual((idle["products"][0]["name"], idle["products"][0]["last_sale"]), ("P2", "2026-08-16"))

    def test_transfers_count_only_when_they_cross_the_scope(self):
        self.move("IN", date(2026, 11, 1), "10.00", self.warehouse)
        self.move("OUT", date(2026, 11, 2), "4.00", self.warehouse)
        self.move("OUT", date(2026, 11, 2), "99.00", self.warehouse, state="draft")
        self.move("TRANSFER", date(2026, 11, 3), "3.00", self.warehouse, self.other_warehouse)

        def flows(**params):
            row = self.ask("inventory", **params)["monthly"][-1]
            return row["quantity_in"], row["quantity_out"]

        self.assertEqual(flows(), ("10.00", "4.00"))
        self.assertEqual(flows(branch=self.branch.pk), ("10.00", "7.00"))
        self.assertEqual(flows(branch=self.other_branch.pk), ("3.00", "0.00"))
        self.assertEqual(flows(user=self.manager), ("10.00", "7.00"))

    # --- Finance ---------------------------------------------------------------

    def book_a_year(self):
        self.book(date(2026, 3, 1), "1002", "4001", "1000.00", self.branch)
        self.book(date(2026, 3, 1), "5001", "1004", "600.00", self.branch)
        self.book(date(2026, 4, 1), "4001", "1002", "100.00", self.branch)  # a reversal
        self.book(date(2026, 4, 1), "1002", "4001", "300.00", self.other_branch)
        self.book(date(2026, 4, 2), "5002", "1002", "250.00")  # booked on the company
        self.book(date(2026, 4, 2), "5003", "1002", "5.00", self.branch)
        self.book(date(2026, 4, 2), "5002", "1002", "77.00", state="draft")
        self.book(date(2026, 4, 2), "5002", "1002", "88.00", deleted=True)

    def test_finance_equals_the_income_statement(self):
        self.book_a_year()
        start, end = date(2025, 12, 1), TODAY

        for branch in (None, self.branch, self.other_branch):
            with self.subTest(branch=branch):
                profit = self.ask("finance", **({"branch": branch.pk} if branch else {}))["profit"]
                statement = FinancialReportService.income_statement(self.company, start, end, branch)
                expenses = Decimal(profit["cost_of_goods"]["value"]) + Decimal(profit["expenses"]["value"])
                self.assertEqual(Decimal(profit["revenue"]["value"]), statement["income"]["total"])
                self.assertEqual(expenses, statement["expenses"]["total"])
                self.assertEqual(Decimal(profit["net_profit"]["value"]), statement["net_profit"])
                self.assertEqual(
                    sum(Decimal(row["net_profit"]) for row in profit["monthly"]), statement["net_profit"]
                )

    def test_company_expenses_are_missing_from_a_branch_and_say_so(self):
        self.book_a_year()

        whole, one = self.ask("finance"), self.ask("finance", branch=self.branch.pk)
        self.assertEqual((whole["profit"]["expenses"]["value"], one["profit"]["expenses"]["value"]), ("255.00", "5.00"))
        self.assertNotIn("company_expenses_excluded", whole["notes"])
        self.assertIn("company_expenses_excluded", one["notes"])
        self.assertIn(
            "company_expenses_excluded", self.ask("finance", self.make_user(ROLE_ACCOUNTANT, self.branch))["notes"]
        )

    def test_no_percentage_from_a_loss(self):
        self.book(date(2025, 6, 1), "5002", "1002", "50.00")
        self.book(date(2026, 6, 1), "1002", "4001", "10.00", self.branch)

        self.assertEqual(
            self.ask("finance")["profit"]["net_profit"],
            {"value": "10.00", "previous": "-50.00", "change_percent": None},
        )

    def test_money_in_and_out(self):
        self.pay("inbound", date(2026, 11, 5), "40.00")
        self.pay("outbound", date(2026, 11, 6), "60.00")
        self.pay("inbound", date(2026, 11, 5), "9.00", state="cancelled")
        self.pay("inbound", date(2026, 11, 5), "5.00", branch=self.other_branch)

        cash = self.ask("finance", branch=self.branch.pk)["cash"]
        self.assertEqual((cash["money_in"]["value"], cash["money_out"]["value"], cash["net"]["value"]), ("40.00", "60.00", "-20.00"))

    def test_age_of_unpaid_invoices(self):
        for day, total, paid in (
            (date(2026, 11, 20), "1.00", "0.00"),  # dated after today
            (date(2026, 10, 16), "2.00", "0.00"),  # 30 days
            (date(2026, 10, 15), "4.00", "0.00"),  # 31
            (date(2026, 9, 15), "8.00", "0.00"),  # 61
            (date(2026, 8, 17), "16.00", "0.00"),  # 90
            (date(2026, 8, 16), "40.00", "8.00"),  # 91
            (date(2026, 8, 16), "500.00", "500.00"),
        ):
            self.sale(day, total, paid=paid)
        self.pay("inbound", date(2026, 11, 1), "510.00")

        receivables = self.ask("finance")["receivables"]

        self.assertEqual([row["total"] for row in receivables["ages"]], ["3.00", "4.00", "24.00", "32.00"])
        self.assertEqual([row["count"] for row in receivables["ages"]], [2, 1, 2, 1])
        self.assertEqual(receivables["total"], "63.00")
        # The summary takes off every payment, also the 2.00 that no invoice was matched with.
        self.assertEqual(receivables["unallocated_payments"], "2.00")
        self.assertEqual(dashboard_summary(self.admin)["customers_receivable"], Decimal("61.00"))

    # --- Overview and cost -------------------------------------------------------

    def test_overview_agrees_with_the_views_and_the_summary(self):
        self.sale(date(2026, 11, 3), "100.00", paid="40.00")
        self.sale(date(2026, 2, 3), "30.00", branch=self.other_branch)
        self.purchase(date(2026, 11, 2), "90.00", shipping="10.00")
        self.pay("inbound", date(2026, 11, 5), "40.00")
        self.stock(self.product, self.warehouse, "0.00")
        self.book_a_year()

        overview, summary = self.ask("overview", **YEAR), dashboard_summary(self.admin)

        self.assertEqual(overview["sales"]["total"], self.ask("sales", **YEAR)["revenue"])
        self.assertEqual(overview["purchases"]["total"], self.ask("purchases", **YEAR)["total"])
        finance = self.ask("finance", **YEAR)
        self.assertEqual(overview["profit"]["net_profit"], finance["profit"]["net_profit"])
        self.assertEqual(overview["cash"], finance["cash"])
        self.assertEqual(overview["inventory"]["value"], self.ask("inventory", **YEAR)["value"])
        # Every document of this test is inside the period, so the all-time summary has the same totals.
        self.assertEqual(Decimal(overview["sales"]["total"]["value"]), summary["total_sales"])
        self.assertEqual(Decimal(overview["purchases"]["total"]["value"]), summary["total_purchases"])
        self.assertEqual(overview["inventory"]["low_stock_count"], summary["low_stock_products"])
        self.assertEqual(overview["inventory"]["items"], summary["inventory_items"])

    def test_number_of_queries_does_not_grow_with_the_rows(self):
        def count(view):
            self.client.force_authenticate(User.objects.get(pk=self.admin.pk))
            with CaptureQueriesContext(connection) as queries:
                self.client.get(f"/api/dashboard/{view}/")
            return len(queries)

        def add_rows(number):
            customer = Partner.objects.create(company=self.company, partner_type="customer", name=f"C{number}")
            product = self.make_product(f"X{number}", self.sub, "1.00")
            self.sale(date(2026, 11, 1), "5.00", customer=customer, product=product)
            self.sale(date(2026, 6, 1), "5.00", customer=customer, product=self.idle)
            self.purchase(date(2026, 11, 1), "5.00")
            self.stock(product, self.warehouse, "3.00")

        self.stock(self.idle, self.warehouse, "1.00")
        add_rows(0)
        before = {view: count(view) for view in VIEWS}
        for number in range(1, 5):
            add_rows(number)

        self.assertEqual({view: count(view) for view in VIEWS}, before)
        self.assertLessEqual(max(before.values()), 20)
