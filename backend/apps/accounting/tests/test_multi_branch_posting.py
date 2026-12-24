"""Invoice numbers are sequential per branch (SINV-00001 and PINV-00001 exist in
every branch). Posting and cancelling must therefore not identify an invoice's
journal entry or stock transaction by its number alone."""

from decimal import Decimal

from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.accounting.models import JournalEntry
from apps.accounting.services.accounting_service import AccountingService
from apps.core.models.company import Branch, Company
from apps.inventory.models import Product, StockBalance, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.purchases.services.purchase_service import PurchaseService
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.sales.services.sales_service import SalesService


class MultiBranchPostingTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Two Branch Co")
        self.unit = Unit.objects.create(name="Piece", short_name="PCS")
        self.product = Product.objects.create(
            company=self.company, unit=self.unit, name="Kettle", product_type="storable",
            cost_price=Decimal("50.00"), sale_price=Decimal("80.00"),
        )
        self.customer = Partner.objects.create(company=self.company, partner_type="customer", name="Customer")
        self.supplier = Partner.objects.create(company=self.company, partner_type="supplier", name="Supplier")
        self.branches, self.warehouses = [], []
        for name in ("Riyadh", "Jeddah"):
            branch = Branch.objects.create(company=self.company, name=name)
            self.branches.append(branch)
            self.warehouses.append(Warehouse.objects.create(company=self.company, branch=branch, name=f"{name} Main"))

    def purchase(self, index, qty="10"):
        invoice = PurchaseInvoice.objects.create(
            company=self.company, branch=self.branches[index], supplier=self.supplier, warehouse=self.warehouses[index],
        )
        PurchaseInvoiceItem.objects.create(invoice=invoice, product=self.product, quantity=Decimal(qty), unit_price=Decimal("50.00"))
        invoice.refresh_from_db()
        PurchaseService.post_invoice(invoice)
        return invoice

    def sale(self, index, qty="2"):
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=self.branches[index], customer=self.customer, warehouse=self.warehouses[index],
        )
        SalesInvoiceItem.objects.create(invoice=invoice, product=self.product, quantity=Decimal(qty), unit_price=Decimal("80.00"))
        invoice.refresh_from_db()
        SalesService.post_invoice(invoice)
        return invoice

    def balance(self, index):
        return StockBalance.objects.get(product=self.product, warehouse=self.warehouses[index]).quantity

    def test_first_invoices_of_two_branches_both_post(self):
        riyadh, jeddah = self.purchase(0), self.purchase(1)
        self.assertEqual(riyadh.invoice_number, jeddah.invoice_number)  # PINV-00001 in both branches
        self.assertEqual(PurchaseInvoice.objects.filter(status="posted").count(), 2)

        sale_riyadh, sale_jeddah = self.sale(0), self.sale(1)
        self.assertEqual(sale_riyadh.invoice_number, sale_jeddah.invoice_number)
        self.assertEqual(SalesInvoice.objects.filter(status="posted").count(), 2)
        self.assertEqual(JournalEntry.objects.filter(reference=sale_riyadh.invoice_number, journal__code="SAL").count(), 2)

    def test_a_real_duplicate_is_still_refused(self):
        invoice = self.purchase(0)
        entry = invoice.journal_entry
        invoice.journal_entry = None  # the entry exists and belongs to this branch's invoice number
        with self.assertRaises(ValidationError):
            AccountingService.create_purchase_invoice_entry(invoice)
        self.assertTrue(JournalEntry.objects.filter(pk=entry.pk).exists())

    def test_cancelling_reverses_the_stock_of_its_own_branch(self):
        self.purchase(0)
        self.purchase(1)
        self.sale(0, qty="2")
        jeddah_sale = self.sale(1, qty="5")
        self.assertEqual((self.balance(0), self.balance(1)), (Decimal("8.00"), Decimal("5.00")))

        jeddah_sale.refresh_from_db()
        SalesService.cancel_invoice(jeddah_sale, reason="test")
        self.assertEqual((self.balance(0), self.balance(1)), (Decimal("8.00"), Decimal("10.00")))

    def test_cancelling_a_purchase_reverses_its_own_branch(self):
        self.purchase(0, qty="10")
        jeddah = self.purchase(1, qty="4")
        jeddah.refresh_from_db()
        PurchaseService.cancel_invoice(jeddah, reason="test")
        self.assertEqual((self.balance(0), self.balance(1)), (Decimal("10.00"), Decimal("0.00")))
