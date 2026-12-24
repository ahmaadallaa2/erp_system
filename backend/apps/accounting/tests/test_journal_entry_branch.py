"""F-02: journal entries carry their branch, so branch reports include reversals."""

import importlib
from decimal import Decimal

from django.apps import apps as django_apps
from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.accounting.models import Account, Journal, JournalEntry, JournalItem, Payment
from apps.accounting.services.chart_of_accounts_seed import seed_standard_chart_of_accounts
from apps.accounting.services.payment_service import PaymentService
from apps.accounting.services.reports import FinancialReportService
from apps.core.models.company import Branch, Company
from apps.inventory.models import Product, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.purchases.services.purchase_service import PurchaseService
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.sales.services.sales_service import SalesService

backfill = importlib.import_module("apps.accounting.migrations.0009_journal_entry_branch").backfill_branch


class JournalEntryBranchTests(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Two Branch Co")
        seed_standard_chart_of_accounts(self.company)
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
        for i in (0, 1):
            invoice = PurchaseInvoice.objects.create(
                company=self.company, branch=self.branches[i], supplier=self.supplier, warehouse=self.warehouses[i],
            )
            PurchaseInvoiceItem.objects.create(invoice=invoice, product=self.product, quantity=Decimal("10"), unit_price=Decimal("50.00"))
            invoice.refresh_from_db()
            PurchaseService.post_invoice(invoice)

    def sale(self, i, qty="2"):
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=self.branches[i], customer=self.customer, warehouse=self.warehouses[i],
        )
        SalesInvoiceItem.objects.create(invoice=invoice, product=self.product, quantity=Decimal(qty), unit_price=Decimal("80.00"))
        invoice.refresh_from_db()
        SalesService.post_invoice(invoice)
        invoice.refresh_from_db()
        return invoice

    def general_journal(self):
        journal, _ = Journal.objects.get_or_create(company=self.company, code="GEN", defaults={"name": "General", "type": "general"})
        return journal

    def revenue(self, branch=None):
        return FinancialReportService.income_statement(self.company, branch=branch)["income"]["total"]

    def test_posting_services_set_the_branch(self):
        invoice = self.sale(1)
        self.assertEqual(invoice.journal_entry.branch, self.branches[1])
        purchase = PurchaseInvoice.objects.get(branch=self.branches[0])
        self.assertEqual(purchase.journal_entry.branch, self.branches[0])

    def test_branch_income_statement_nets_a_cancelled_invoice_to_zero(self):
        self.sale(0, qty="1")
        cancelled = self.sale(1, qty="3")
        self.assertEqual(self.revenue(self.branches[1]), Decimal("240.00"))

        SalesService.cancel_invoice(cancelled, reason="test")
        reversal = JournalEntry.objects.get(reference=f"REV-{cancelled.invoice_number}", branch__isnull=False)
        self.assertEqual(reversal.branch, self.branches[1])
        self.assertEqual(self.revenue(self.branches[1]), Decimal("0.00"))
        self.assertEqual(self.revenue(self.branches[0]), Decimal("80.00"))
        self.assertEqual(self.revenue(), self.revenue(self.branches[0]) + self.revenue(self.branches[1]))
        tb = FinancialReportService.trial_balance(self.company, branch=self.branches[1])
        self.assertTrue(tb["totals"]["is_balanced"])

    def test_payment_reversal_keeps_the_branch(self):
        invoice = self.sale(1)
        payment = Payment.objects.create(
            company=self.company, branch=self.branches[1], partner=self.customer, payment_type="inbound",
            payment_method="cash", account=Account.objects.get(company=self.company, code="1001"),
            amount=Decimal("50.00"),
        )
        PaymentService.post_payment(payment)
        payment.refresh_from_db()
        PaymentService.cancel_payment(payment, reason="test")
        entries = JournalEntry.objects.filter(reference__endswith=payment.voucher_number)
        self.assertEqual(entries.count(), 2)
        self.assertEqual(set(entries.values_list("branch", flat=True)), {self.branches[1].pk})
        self.assertIsNotNone(invoice)

    def test_company_level_entries_stay_out_of_branch_reports(self):
        journal = self.general_journal()
        entry = JournalEntry.objects.create(company=self.company, journal=journal, reference="EXP-1", notes="Rent")
        JournalItem.objects.create(entry=entry, account=Account.objects.get(company=self.company, code="5002"), debit=Decimal("100.00"), credit=0, description="Rent")
        JournalItem.objects.create(entry=entry, account=Account.objects.get(company=self.company, code="1001"), debit=0, credit=Decimal("100.00"), description="Rent")
        entry.post()
        expenses = lambda branch=None: FinancialReportService.income_statement(self.company, branch=branch)["expenses"]["total"]  # noqa: E731
        self.assertEqual(expenses(self.branches[0]), Decimal("0.00"))
        self.assertGreaterEqual(expenses(), Decimal("100.00"))

    def test_branch_of_another_company_is_refused(self):
        other = Company.objects.create(name="Other Co")
        other_branch = Branch.objects.create(company=other, name="Elsewhere")
        journal = self.general_journal()
        entry = JournalEntry(company=self.company, journal=journal, branch=other_branch)
        with self.assertRaisesMessage(ValidationError, "الفرع لا يتبع نفس الشركة"):
            entry.clean()

    def test_migration_backfills_existing_entries_and_reversals(self):
        invoice = self.sale(1)
        SalesService.cancel_invoice(invoice, reason="test")
        expected = dict(JournalEntry.objects.values_list("pk", "branch"))
        JournalEntry.objects.update(branch=None)

        backfill(django_apps, None)

        self.assertEqual(dict(JournalEntry.objects.values_list("pk", "branch")), expected)
        self.assertFalse(JournalEntry.objects.filter(branch__isnull=True).exists())
