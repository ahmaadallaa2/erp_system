"""PR-4 acceptance (spec §18): one `ci` run through the posting services."""

from datetime import date
from types import SimpleNamespace

from django.db.models import Sum
from django.test import TestCase

from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.payment import Payment
from apps.inventory.models import StockTransaction
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice
from evaluation.synthetic import pipeline
from evaluation.synthetic.config import build_run_config
from evaluation.synthetic.executor import ExecutionError, Executor
from evaluation.synthetic.planner.model import DayPlan
from evaluation.synthetic.verify import reconcile

from .utils import TempDatasetsMixin


class CiRunTests(TempDatasetsMixin, TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.config = build_run_config(seed=20261115, profile_name="ci", dataset_id="test-executor")
        cls.summary = pipeline.run(cls.config, users_password="a-long-test-password", generator_commit="test")
        cls.plan = cls.summary.plan

    def test_document_counts_match_the_plan(self):
        sales, purchases = self.plan.all_sales(), self.plan.all_purchases()
        self.assertEqual(SalesInvoice.objects.count(), len(sales))
        self.assertEqual(PurchaseInvoice.objects.count(), len(purchases))
        self.assertEqual(Payment.objects.count(), len(self.plan.all_payments()))
        self.assertEqual(StockTransaction.objects.filter(transaction_type="TRANSFER").count(), len(self.plan.all_transfers()))
        # The plan exercises every state the executor handles.
        for status in ("posted", "draft", "cancelled"):
            self.assertTrue(SalesInvoice.objects.filter(status=status).exists(), status)
        self.assertTrue(Payment.objects.filter(status="cancelled").exists())

    def test_every_posted_document_has_its_journal_entry_and_stock_transaction(self):
        for model, tx_type in ((SalesInvoice, "OUT"), (PurchaseInvoice, "IN")):
            posted = model.objects.filter(status__in=["posted", "cancelled"])
            self.assertTrue(posted.exists())
            self.assertFalse(posted.filter(journal_entry__isnull=True).exists(), model.__name__)
            for invoice in posted:
                self.assertTrue(
                    StockTransaction.objects.filter(
                        company=invoice.company, transaction_type=tx_type, status="posted",
                        reference=invoice.invoice_number, source_warehouse=invoice.warehouse,
                    ).exists(),
                    f"{model.__name__} {invoice.invoice_number}",
                )
        self.assertFalse(Payment.objects.filter(status__in=["posted", "cancelled"], journal_entry__isnull=True).exists())
        self.assertFalse(SalesInvoice.objects.filter(status="draft", journal_entry__isnull=False).exists())

    def test_trial_balance_is_balanced(self):
        for company in self.summary.record.companies.values():
            totals = JournalItem.objects.filter(entry__company=company, entry__status="posted").aggregate(d=Sum("debit"), c=Sum("credit"))
            self.assertGreater(totals["d"], 0)
            self.assertEqual(totals["d"], totals["c"], company.name)

    def test_nothing_is_dated_after_fixed_today(self):
        today = self.config.fixed_today
        self.assertEqual(today, date(2024, 1, 31))
        for model, field in ((JournalEntry, "date"), (StockTransaction, "date"), (SalesInvoice, "date"),
                             (PurchaseInvoice, "invoice_date"), (Payment, "date")):
            self.assertFalse(model.objects.filter(**{f"{field}__gt": today}).exists(), model.__name__)

    def test_records_are_created_on_their_business_day(self):
        # created_at comes from the simulated clock (§12.3), so it agrees with the document date in Riyadh.
        from zoneinfo import ZoneInfo
        riyadh = ZoneInfo("Asia/Riyadh")
        for invoice in SalesInvoice.objects.all()[:50]:
            self.assertEqual(invoice.created_at.astimezone(riyadh).date(), invoice.date)

    def test_reconciliation_is_clean_and_detects_tampering(self):
        args = (self.summary.master_data, self.summary.record, self.plan, self.summary.execution)
        self.assertEqual(reconcile(*args), [])

        invoice = SalesInvoice.objects.filter(status="posted").first()
        SalesInvoice.objects.filter(pk=invoice.pk).update(amount_paid=invoice.amount_paid + 1)
        JournalEntry.objects.filter(pk=JournalEntry.objects.filter(status="posted").values("pk")[:1]).update(
            date=date(2030, 1, 1)
        )
        errors = reconcile(*args)
        self.assertTrue(any("amount due" in e for e in errors), errors)
        self.assertTrue(any("after FIXED_TODAY" in e for e in errors), errors)


class ExecutionErrorTests(TestCase):
    def test_a_refused_document_is_named(self):
        bad = SimpleNamespace(key="A:pi:000001", company="missing")
        plan = SimpleNamespace(days={date(2024, 1, 2): DayPlan(date=date(2024, 1, 2), purchases=[bad])})
        executor = Executor(md=SimpleNamespace(warehouses=[]), record=SimpleNamespace(companies={}), plan=plan)
        with self.assertRaisesMessage(ExecutionError, "2024-01-02: A:pi:000001 was refused"):
            executor.run()
