from datetime import date
from decimal import Decimal

from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounting.services.chart_of_accounts_seed import seed_standard_chart_of_accounts
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.users.models import User
from apps.users.roles import ROLE_PURCHASE_MANAGER, assign_role


class PurchaseInvoiceAPITestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Main Branch")
        seed_standard_chart_of_accounts(self.company)
        self.product = Product.objects.create(
            company=self.company,
            category=Category.objects.create(company=self.company, name="Main"),
            unit=Unit.objects.create(name="Piece", short_name="PCS"),
            name="Product A",
            product_type="storable",
        )
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="Main")
        self.supplier = Partner.objects.create(company=self.company, partner_type="supplier", name="Supplier")
        self.user = User.objects.create_user(
            email="manager@example.com",
            password="password",
            full_name="Manager",
            company=self.company,
            branch=self.branch,
        )
        assign_role(self.user, ROLE_PURCHASE_MANAGER)
        self.client.force_authenticate(self.user)

    def create_invoice(self, unit_price="100.00"):
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            supplier=self.supplier,
            warehouse=self.warehouse,
            invoice_date=date(2026, 11, 1),
        )
        PurchaseInvoiceItem.objects.create(
            invoice=invoice, product=self.product, quantity=Decimal("1.00"), unit_price=Decimal(unit_price)
        )
        return invoice

    def test_posting_a_zero_total_invoice_is_a_validation_error(self):
        # The accounting service raises Django's ValidationError, which used to end as a 500.
        invoice = self.create_invoice(unit_price="0.00")

        response = self.client.post(f"/api/purchases/invoices/{invoice.id}/post/")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        invoice.refresh_from_db()
        self.assertEqual(invoice.status, "draft")
        self.assertIsNone(invoice.journal_entry_id)
