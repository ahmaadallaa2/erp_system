"""PR-5 acceptance (spec §13.4, FR-27): two runs with the same inputs give the same fingerprint."""

import json
import re
from io import StringIO
from pathlib import Path

from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.db import transaction
from django.test import SimpleTestCase, TestCase

from apps.sales.models import SalesInvoice
from evaluation.synthetic import pipeline, snapshot
from evaluation.synthetic.config import build_run_config
from evaluation.synthetic.manifest import read_manifest

from .utils import TempDatasetsMixin

UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def generate(dataset_id):
    cache.delete("core_system_settings")
    config = build_run_config(seed=20261115, profile_name="ci", dataset_id=dataset_id)
    return pipeline.run(config, users_password="a-long-test-password", generator_commit="test")


class FingerprintTests(TempDatasetsMixin, TestCase):
    @classmethod
    def setUpTestData(cls):
        with transaction.atomic():
            first = generate("test-fp-first")
            cls.first_fingerprint = first.fingerprint
            cls.first_hashes = {name: s["sha256"] for name, s in first.snapshots.items()}
            cls.first_gz = (first.config.output_dir / "snapshots" / "sales_invoices.csv.gz").read_bytes()
            transaction.set_rollback(True)  # empty database again: new UUIDs, same business data
        cls.second = generate("test-fp-second")

    def test_two_runs_give_the_same_fingerprint(self):
        hashes = {name: s["sha256"] for name, s in self.second.snapshots.items()}
        self.assertEqual(hashes, self.first_hashes)
        self.assertEqual(self.second.fingerprint, self.first_fingerprint)
        gz = (self.second.config.output_dir / "snapshots" / "sales_invoices.csv.gz").read_bytes()
        self.assertEqual(gz, self.first_gz)  # compressed files are byte-identical too

    def test_snapshots_hold_no_uuid_or_secret(self):
        for name, snap in self.second.snapshots.items():
            text = snap["bytes"].decode()
            self.assertIsNone(UUID.search(text), name)
            for column in ("id", "password", "created_at", "updated_at", "last_login"):
                self.assertNotIn(column, snap["header"], name)
        self.assertNotIn("a-long-test-password", self.second.snapshots["users"]["bytes"].decode())

    def test_foreign_keys_become_natural_keys(self):
        snap = self.second.snapshots["sales_invoice_items"]
        row = dict(zip(snap["header"], snap["rows"][0]))
        self.assertRegex(row["invoice"], r"/BR-00\d/SINV-\d{5}$")
        self.assertRegex(row["product"], r"/PROD-\d{6}$")
        alloc = self.second.snapshots["payment_allocations"]
        row = dict(zip(alloc["header"], alloc["rows"][0]))
        self.assertIn(row["invoice_content_type"], {"sales.salesinvoice", "purchases.purchaseinvoice"})
        self.assertRegex(row["invoice_object_id"], r"/(SINV|PINV)-\d{5}$")

    def test_manifest_records_the_run(self):
        manifest = read_manifest(self.second.config.output_dir)
        self.assertEqual(manifest["fingerprint_sha256"], self.first_fingerprint)
        self.assertEqual(manifest["plan_sha256"], self.second.plan.sha256())
        self.assertEqual((manifest["seed"], manifest["profile"], manifest["fixed_today"]), (20261115, "ci", "2024-01-31"))
        self.assertEqual(manifest["snapshots"]["sales_invoices"]["rows"], SalesInvoice.objects.count())
        self.assertTrue(manifest["versions"]["postgres"].startswith("16"))

    def test_verify_dataset_accepts_the_database_and_names_a_changed_table(self):
        out = StringIO()
        call_command("verify_dataset", "--dataset-id", "test-fp-second", stdout=out)
        self.assertIn("matches the manifest", out.getvalue())

        invoice = SalesInvoice.objects.filter(status="posted").first()
        SalesInvoice.objects.filter(pk=invoice.pk).update(notes="edited by hand")
        with self.assertRaisesMessage(CommandError, "sales_invoices"):
            call_command("verify_dataset", "--dataset-id", "test-fp-second", stdout=StringIO())
        self.assertNotEqual(snapshot.fingerprint(snapshot.build_snapshots()), self.first_fingerprint)

    def test_verify_dataset_refuses_a_missing_manifest(self):
        with self.assertRaisesMessage(CommandError, "No manifest.json"):
            call_command("verify_dataset", "--dataset-id", "no-such-dataset")
        self.assertFalse(Path(self._datasets_dir, "no-such-dataset").exists())


class FrozenColumnsTests(SimpleTestCase):
    def test_the_columns_are_those_of_the_frozen_dataset(self):
        """
        A new column of the ERP belongs in snapshot.ADDED_LATER, or `verify_dataset` refuses the frozen database.
        frozen_columns.json holds the headers of the snapshots of wethaq-syn-v1, which are not in git.
        """
        frozen = json.loads(Path(__file__).with_name("frozen_columns.json").read_text())
        for name, model in snapshot.TABLES:
            with self.subTest(name):
                self.assertEqual([f.name for f in snapshot._columns(model)], frozen[name])
