"""PR-4 acceptance (spec §18): one `ci` run through the posting services."""

import copy
import csv
import hashlib
import json
from datetime import date
from decimal import Decimal
from io import StringIO
from pathlib import Path
from types import SimpleNamespace

from django.core.management import CommandError, call_command
from django.db import transaction
from django.db.models import F

from django.db.models import Sum
from django.test import TestCase

from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.payment import Payment
from apps.inventory.models import StockTransaction
from apps.purchases.models import PurchaseInvoice
from apps.core.models.company import Company
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from evaluation.card.writer import validate_csv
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


class CiOutputTests(TempDatasetsMixin, TestCase):
    """PR-6 and PR-7 acceptance (spec §14, §15, §18): ground truth, card and profile of one ci run."""

    @classmethod
    def setUpTestData(cls):
        cls.config = build_run_config(seed=20261115, profile_name="ci", dataset_id="test-card")
        cls.summary = pipeline.run(cls.config, users_password="a-long-test-password", generator_commit="test")
        cls.out = Path(cls.config.output_dir)

    def test_every_ground_truth_file_exists_validates_and_is_hashed_in_the_manifest(self):
        manifest = json.loads((self.out / "manifest.json").read_text())
        listed = {f["path"]: f for f in manifest["files"]}
        expected = {"sales_daily.csv", "sales_monthly_by_customer.csv", "sales_monthly_by_product.csv", "purchases_daily.csv",
                    "purchases_monthly_by_supplier.csv", "purchases_monthly_by_product.csv", "payments_daily.csv",
                    "payments_monthly_by_partner.csv", "open_items.csv", "unallocated_payments.csv", "stock_balances.csv",
                    "stock_movements_monthly.csv", "account_activity_monthly.csv", "dashboard_at_fixed_today.csv",
                    "entities.csv", "special_cases.csv", "users.csv"}
        self.assertEqual({p.name for p in (self.out / "ground_truth").glob("*.csv")}, expected)
        for name in expected:
            path = self.out / "ground_truth" / name
            schema = json.loads((self.out / "ground_truth" / "schema" / name.replace(".csv", ".json")).read_text())
            self.assertEqual(validate_csv(path, schema), [], name)
            entry = listed[f"ground_truth/{name}"]
            self.assertEqual(entry["sha256"], hashlib.sha256(path.read_bytes()).hexdigest(), name)
        for f in manifest["files"]:
            self.assertEqual(hashlib.sha256((self.out / f["path"]).read_bytes()).hexdigest(), f["sha256"], f["path"])
        self.assertTrue((self.out / "DATASET_CARD.md").read_text().startswith("# Dataset card — test-card"))

    def test_company_rows_are_the_sum_of_branch_rows(self):
        with open(self.out / "ground_truth" / "sales_daily.csv", newline="") as fh:
            rows = list(csv.DictReader(fh))
        totals = {}
        for r in rows:
            key = (r["company"], r["scope"] == "company")
            totals[key] = totals.get(key, Decimal("0")) + Decimal(r["revenue"])
        for company in ("A", "B"):
            self.assertEqual(totals[(company, True)], totals[(company, False)])
        posted = SalesInvoice.objects.filter(status="posted").aggregate(t=Sum("total_amount"))["t"]
        self.assertEqual(totals[("A", True)] + totals[("B", True)], posted)

    def test_dashboard_ground_truth_equals_the_dashboard_api(self):
        from rest_framework.test import APIClient
        from apps.users.models import User

        with open(self.out / "ground_truth" / "dashboard_at_fixed_today.csv", newline="") as fh:
            gt = {(r["company"], r["scope"]): r for r in csv.DictReader(fh)}
        owner = User.objects.get(email="owner@mizan.wethaq.test")
        client = APIClient()
        client.force_authenticate(owner)
        data = client.get("/api/dashboard/summary/").json()
        row = gt[("A", "company")]
        for field in ("total_sales", "total_purchases", "customers_receivable", "suppliers_payable"):
            self.assertEqual(Decimal(str(data[field])), Decimal(row[field]), field)
        self.assertEqual(data["low_stock_products"], int(row["low_stock_products"]))

    def test_build_dataset_card_refuses_a_database_that_differs_from_the_plan(self):
        out = StringIO()
        call_command("build_dataset_card", "--dataset-id", "test-card", stdout=out)
        self.assertIn("ground-truth files", out.getvalue())
        item = SalesInvoiceItem.objects.filter(invoice__status="posted").first()
        SalesInvoiceItem.objects.filter(pk=item.pk).update(line_total=item.line_total + 1)
        with self.assertRaisesMessage(CommandError, "database differs from the plan"):
            call_command("build_dataset_card", "--dataset-id", "test-card", stdout=StringIO())

    # ---------------------------------------------------------------- PR-7 profile

    def test_profile_is_written_and_passes(self):
        profile = json.loads((self.out / "profile" / "profile.json").read_text())
        self.assertEqual(profile["status"], "pass")
        self.assertEqual([c["id"] for c in profile["checks"]], [f"P-{n:02d}" for n in range(1, 14)])
        self.assertFalse([c for c in profile["checks"] if c["status"] == "fail"])
        manifest = json.loads((self.out / "manifest.json").read_text())
        self.assertEqual(manifest["profile_status"], "pass")
        self.assertIn("profile/profile.md", {f["path"] for f in manifest["files"]})

    def test_each_blocking_check_fails_on_a_broken_database(self):
        from apps.accounting.models import JournalItem
        from apps.inventory.models import Product, StockBalance, Warehouse
        from apps.partners.models import Partner
        from evaluation.profiling import checks as P

        md, plan = self.summary.master_data, self.summary.plan
        a = Company.objects.get(name__contains="Al-Mizan")
        b = Company.objects.get(name__contains="Al-Ofoq")
        invoice = SalesInvoice.objects.filter(status="posted", company=a).order_by("invoice_number").first()

        def broken(check, mutate, ctx_md=None):
            with transaction.atomic():
                mutate()
                result = check(P.build_context(ctx_md or md, plan))
                transaction.set_rollback(True)
            return result

        partners = list(Partner.objects.filter(company=a, partner_type="customer").order_by("code")[:2])
        other_wh = Warehouse.objects.filter(company=a).exclude(branch=invoice.branch).first()
        full_md = copy.copy(md)
        full_md.config = build_run_config(seed=20261115, profile_name="full", dataset_id="test-card")
        cases = {
            "P-01": (P.p01_completeness, lambda: Product.objects.filter(company=a).filter(pk=Product.objects.filter(company=a).first().pk).update(name="")),
            "P-02": (P.p02_coverage, lambda: None, full_md),  # two months of data cannot satisfy D10 in the full profile
            "P-03": (P.p03_window, lambda: SalesInvoice.objects.filter(pk=invoice.pk).update(date=date(2024, 2, 1))),
            "P-05": (P.p05_duplicates, lambda: Partner.objects.filter(pk=partners[1].pk).update(name=partners[0].name.upper())),
            "P-06": (P.p06_referential, lambda: SalesInvoice.objects.filter(pk=invoice.pk).update(warehouse=other_wh)),
            "P-07": (P.p07_stock, lambda: StockBalance.objects.filter(pk=StockBalance.objects.filter(company=a).first().pk).update(quantity=F("quantity") + 1)),
            "P-08": (P.p08_receivables, lambda: SalesInvoice.objects.filter(pk=invoice.pk).update(amount_paid=F("amount_paid") + 1)),
            "P-09": (P.p09_ledger, lambda: JournalItem.objects.filter(pk=JournalItem.objects.filter(entry__status="posted", debit__gt=0).first().pk).update(debit=F("debit") + 1)),
            "P-13": (P.p13_tenancy, lambda: SalesInvoiceItem.objects.filter(invoice=invoice).update(product=Product.objects.filter(company=b).first())),
        }
        for check_id, (check, mutate, *ctx_md) in cases.items():
            with self.subTest(check_id):
                self.assertEqual(check(P.build_context(md, plan)).status in ("pass", "warn", "info"), True)
                result = broken(check, mutate, *ctx_md)
                self.assertEqual(result.id, check_id)
                self.assertEqual(result.status, "fail", result.details)
