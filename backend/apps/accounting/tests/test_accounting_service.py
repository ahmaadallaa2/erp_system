from decimal import Decimal

from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.core.models.company import Company, Branch
from apps.accounting.tests.helpers import ensure_account
from apps.inventory.models import Category, Unit, Product, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.sales.models.sales_invoice import SalesInvoice
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.accounting.models import Account, JournalEntry
from apps.accounting.services.accounting_service import AccountingService


class AccountingServiceTestCase(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Main Branch")

        self.customer = Partner.objects.create(
            company=self.company,
            partner_type="customer",
            name="Customer A"
        )

        self.supplier = Partner.objects.create(
            company=self.company,
            partner_type="supplier",
            name="Supplier A"
        )

        self.asset_customer = ensure_account(
            company=self.company,
            code="1003",
            name="Customers",
            account_type="asset",
            normal_balance="debit",
            is_postable=True,
            allow_reconciliation=True,
        )

        self.asset_inventory = ensure_account(
            company=self.company,
            code="1004",
            name="Inventory",
            account_type="asset",
            normal_balance="debit",
            is_postable=True,
        )

        self.asset_cash = ensure_account(
            company=self.company,
            code="1002",
            name="Cash",
            account_type="asset",
            normal_balance="debit",
            is_postable=True,
        )

        self.liability_supplier = ensure_account(
            company=self.company,
            code="2001",
            name="Suppliers",
            account_type="liability",
            normal_balance="credit",
            is_postable=True,
            allow_reconciliation=True,
        )

        self.income_sales = ensure_account(
            company=self.company,
            code="4001",
            name="Sales Revenue",
            account_type="income",
            normal_balance="credit",
            is_postable=True,
        )

        self.expense_purchase = ensure_account(
            company=self.company,
            code="5001",
            name="Cost of Goods Sold",
            account_type="expense",
            normal_balance="debit",
            is_postable=True,
        )

        self.category = Category.objects.create(company=self.company, name="Electronics")
        self.unit = Unit.objects.create(name="Piece", short_name="PCS")
        self.warehouse = Warehouse.objects.create(
            company=self.company,
            branch=self.branch,
            name="Main Warehouse"
        )

        self.product = Product.objects.create(
            company=self.company,
            category=self.category,
            unit=self.unit,
            name="Laptop",
            product_type="storable",
            average_cost=Decimal("100.00"),
            cost_price=Decimal("100.00"),
            sale_price=Decimal("150.00"),
            income_account=self.income_sales,
            expense_account=self.expense_purchase,
        )

    def test_create_sales_invoice_entry(self):
        invoice = SalesInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            customer=self.customer,
            warehouse=self.warehouse,
            status="draft",
        )

        SalesInvoiceItem.objects.create(
            invoice=invoice,
            product=self.product,
            quantity=Decimal("2.00"),
            unit_price=Decimal("150.00"),
        )

        invoice.refresh_from_db()
        entry = AccountingService.create_sales_invoice_entry(invoice)

        entry.refresh_from_db()
        self.assertEqual(entry.status, "posted")
        self.assertEqual(entry.company, self.company)

        items = entry.items.order_by("id")
        self.assertEqual(items.count(), 4)

        total_debit = sum((item.debit for item in items), Decimal("0.00"))
        total_credit = sum((item.credit for item in items), Decimal("0.00"))

        self.assertEqual(total_debit, Decimal("500.00"))
        self.assertEqual(total_credit, Decimal("500.00"))

        receivable_line = items.filter(account=self.asset_customer).first()
        revenue_line = items.filter(account=self.income_sales).first()
        cogs_line = items.filter(account=self.expense_purchase).first()
        inventory_line = items.filter(account=self.asset_inventory).first()

        self.assertIsNotNone(receivable_line)
        self.assertIsNotNone(revenue_line)
        self.assertIsNotNone(cogs_line)
        self.assertIsNotNone(inventory_line)
        self.assertEqual(receivable_line.partner, self.customer)
        self.assertEqual(receivable_line.debit, Decimal("300.00"))
        self.assertEqual(revenue_line.credit, Decimal("300.00"))
        self.assertEqual(cogs_line.debit, Decimal("200.00"))
        self.assertEqual(inventory_line.credit, Decimal("200.00"))

    def test_create_purchase_invoice_entry(self):
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            supplier=self.supplier,
            warehouse=self.warehouse,
            status="draft",
            shipping_cost=Decimal("20.00"),
            clearance_cost=Decimal("10.00"),
            commission_percentage=Decimal("5.00"),
        )

        PurchaseInvoiceItem.objects.create(
            invoice=invoice,
            product=self.product,
            quantity=Decimal("2.00"),
            unit_price=Decimal("100.00"),
        )

        invoice.refresh_from_db()
        entry = AccountingService.create_purchase_invoice_entry(invoice)

        entry.refresh_from_db()
        self.assertEqual(entry.status, "posted")
        self.assertEqual(entry.company, self.company)

        items = entry.items.order_by("id")
        self.assertEqual(items.count(), 2)

        total_debit = sum((item.debit for item in items), Decimal("0.00"))
        total_credit = sum((item.credit for item in items), Decimal("0.00"))

        inventory_line = items.filter(account=self.asset_inventory).first()
        payable_line = items.filter(account=self.liability_supplier).first()

        self.assertIsNotNone(inventory_line)
        self.assertIsNotNone(payable_line)

        # Current invoice total includes goods + shipping + clearance.
        # Commission percentage is stored but not included in total_amount yet.
        self.assertEqual(invoice.total_amount, Decimal("230.00"))
        self.assertEqual(total_debit, Decimal("230.00"))
        self.assertEqual(total_credit, Decimal("230.00"))

        self.assertEqual(inventory_line.debit, Decimal("230.00"))
        self.assertEqual(payable_line.credit, Decimal("230.00"))
        self.assertEqual(payable_line.partner, self.supplier)

    def _purchase_invoice(self, shipping="0.01"):
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            supplier=self.supplier,
            warehouse=self.warehouse,
            status="draft",
            shipping_cost=Decimal(shipping),
        )
        PurchaseInvoiceItem.objects.create(
            invoice=invoice,
            product=self.product,
            quantity=Decimal("3.00"),
            unit_price=Decimal("10.00"),
        )
        invoice.refresh_from_db()
        return invoice

    def test_purchase_entry_debits_a_positive_rounding_difference_to_5003(self):
        invoice = self._purchase_invoice()

        entry = AccountingService.create_purchase_invoice_entry(invoice, inventory_amount=Decimal("30.00"))

        lines = {item.account.code: item for item in entry.items.select_related("account")}
        self.assertEqual(sorted(lines), ["1004", "2001", "5003"])
        self.assertEqual(lines["1004"].debit, Decimal("30.00"))
        self.assertEqual(lines["5003"].debit, Decimal("0.01"))
        self.assertEqual(lines["5003"].credit, Decimal("0.00"))
        self.assertIsNone(lines["5003"].partner)
        self.assertEqual(lines["2001"].credit, Decimal("30.01"))
        self.assertEqual(entry.total_debit, entry.total_credit)

    def test_purchase_entry_credits_a_negative_rounding_difference_to_5003(self):
        invoice = self._purchase_invoice()

        entry = AccountingService.create_purchase_invoice_entry(invoice, inventory_amount=Decimal("30.02"))

        lines = {item.account.code: item for item in entry.items.select_related("account")}
        self.assertEqual(lines["1004"].debit, Decimal("30.02"))
        self.assertEqual(lines["5003"].credit, Decimal("0.01"))
        self.assertEqual(lines["5003"].debit, Decimal("0.00"))
        self.assertEqual(lines["2001"].credit, Decimal("30.01"))
        self.assertEqual(entry.total_debit, entry.total_credit)

    def test_purchase_entry_refuses_a_difference_when_5003_is_not_postable(self):
        Account.objects.filter(company=self.company, code="5003").update(is_postable=False)
        invoice = self._purchase_invoice()

        with self.assertRaisesMessage(
            ValidationError,
            "Account 5003 (Purchase Expenses) is missing or not postable; "
            "it receives landed-cost rounding differences.",
        ):
            AccountingService.create_purchase_invoice_entry(invoice, inventory_amount=Decimal("30.00"))

        self.assertFalse(JournalEntry.objects.filter(company=self.company).exists())

    def test_purchase_entry_without_a_difference_does_not_need_5003(self):
        Account.objects.filter(company=self.company, code="5003").update(is_deleted=True)
        invoice = self._purchase_invoice()

        entry = AccountingService.create_purchase_invoice_entry(invoice, inventory_amount=Decimal("30.01"))

        self.assertEqual(entry.items.count(), 2)
