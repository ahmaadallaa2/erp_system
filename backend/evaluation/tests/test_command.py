from io import StringIO
from unittest import mock

from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import TestCase

from apps.core.models.company import Company
from apps.core.models.system_settings import SystemSetting

OK_ENV = {
    "WETHAQ_ALLOW_SYNTHETIC_DATA": "true",
    "SYNTHETIC_USERS_PASSWORD": "a-long-test-password",
}


def run(env, *args):
    out, err = StringIO(), StringIO()
    with mock.patch.dict("os.environ", env, clear=False):
        call_command("generate_synthetic_data", *args, stdout=out, stderr=err)
    return out.getvalue(), err.getvalue()


class GenerateSyntheticDataCommandTests(TestCase):
    def setUp(self):
        cache.delete("core_system_settings")

    def test_refuses_without_opt_in(self):
        with self.assertRaisesMessage(CommandError, "WETHAQ_ALLOW_SYNTHETIC_DATA"):
            run({"WETHAQ_ALLOW_SYNTHETIC_DATA": "", "SYNTHETIC_USERS_PASSWORD": "x" * 12}, "--profile", "ci")

    def test_refuses_a_database_with_companies(self):
        Company.objects.create(name="Real Co")
        with self.assertRaisesMessage(CommandError, "already contains companies"):
            run(OK_ENV, "--profile", "ci")

    def test_refuses_invalid_arguments(self):
        with self.assertRaisesMessage(CommandError, "dataset id"):
            run(OK_ENV, "--profile", "ci", "--dataset-id", "../escape")
        with self.assertRaisesMessage(CommandError, "after the end"):
            run(OK_ENV, "--profile", "ci", "--fixed-today", "2026-11-15")
        with self.assertRaisesMessage(CommandError, "GIT_COMMIT"):
            run({**OK_ENV, "GIT_COMMIT": ""}, "--profile", "ci", "--freeze")

    def test_run_sets_currency_writes_master_data_and_reports_pending_steps(self):
        out, err = run({**OK_ENV, "GIT_COMMIT": ""}, "--profile", "ci", "--seed", "42")

        self.assertEqual(SystemSetting.objects.get().default_currency, "SAR")
        self.assertIn("seed 42, profile ci, fixed_today 2024-01-31", out)
        self.assertIn("done: master data: 2 companies", out)
        self.assertIn("done: executed through the posting services and reconciled with the plan", out)
        self.assertIn("not implemented yet: snapshots and fingerprint (PR-5)", out)
        self.assertRegex(out, r"done: plan [0-9a-f]{12}: \d+ sales invoices")
        self.assertIn("Generator commit unknown", err)
        self.assertEqual(Company.objects.count(), 2)

    def test_password_never_appears_in_the_output(self):
        out, err = run(OK_ENV, "--profile", "ci")
        self.assertNotIn(OK_ENV["SYNTHETIC_USERS_PASSWORD"], out + err)
