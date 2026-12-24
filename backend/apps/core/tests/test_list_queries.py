from datetime import date
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework import status
from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockMovement, StockTransaction, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import ROLE_BRANCH_MANAGER, assign_role


class DocumentListQueriesTestCase(APITestCase):
    """The document lists return their lines without one query per document."""

    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Main Branch")
        self.product = Product.objects.create(
            company=self.company,
            category=Category.objects.create(company=self.company, name="Main"),
            unit=Unit.objects.create(name="Piece", short_name="PCS"),
            name="Product A",
            product_type="storable",
        )
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="Main")
        self.partner = Partner.objects.create(company=self.company, partner_type="both", name="Partner")
        user = User.objects.create_user(
            email="user@example.com",
            password="password",
            full_name="User",
            company=self.company,
            branch=self.branch,
        )
        assign_role(user, ROLE_BRANCH_MANAGER)
        self.client.force_authenticate(user)

    def add_sales_invoice(self):
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=self.branch, customer=self.partner, warehouse=self.warehouse
        )
        SalesInvoiceItem.objects.create(
            invoice=invoice, product=self.product, quantity=Decimal("1.00"), unit_price=Decimal("10.00")
        )

    def add_purchase_invoice(self):
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            supplier=self.partner,
            warehouse=self.warehouse,
            invoice_date=date(2026, 11, 1),
        )
        PurchaseInvoiceItem.objects.create(
            invoice=invoice, product=self.product, quantity=Decimal("1.00"), unit_price=Decimal("10.00")
        )

    def add_stock_transaction(self):
        transaction = StockTransaction.objects.create(
            company=self.company, transaction_type="IN", source_warehouse=self.warehouse, date=date(2026, 11, 1)
        )
        StockMovement.objects.create(transaction=transaction, product=self.product, quantity=Decimal("1.00"))

    def assert_constant_queries(self, url, add):
        add()
        with CaptureQueriesContext(connection) as one:
            self.assertEqual(self.client.get(url).status_code, status.HTTP_200_OK)
        for _ in range(4):
            add()
        with CaptureQueriesContext(connection) as five:
            response = self.client.get(url)

        self.assertEqual(len(response.data), 5)
        self.assertTrue(all(len(row["items"]) == 1 for row in response.data))
        self.assertEqual(len(five), len(one))

    def test_sales_invoices(self):
        self.assert_constant_queries("/api/sales/invoices/", self.add_sales_invoice)

    def test_purchase_invoices(self):
        self.assert_constant_queries("/api/purchases/invoices/", self.add_purchase_invoice)

    def test_stock_transactions(self):
        self.assert_constant_queries("/api/inventory/stock-transactions/", self.add_stock_transaction)
