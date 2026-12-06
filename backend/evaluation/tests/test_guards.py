from unittest import mock

from django.test import SimpleTestCase, TestCase

from apps.core.models.company import Company
from evaluation.synthetic import guards


class EnvironmentGuardTests(SimpleTestCase):
    def test_opt_in_is_required(self):
        for value in ("", "false", "1", "yes"):
            with self.subTest(value=value), self.assertRaises(guards.GuardError):
                guards.check_opt_in({guards.ALLOW_ENV: value})
        guards.check_opt_in({guards.ALLOW_ENV: "true"})
        guards.check_opt_in({guards.ALLOW_ENV: " TRUE "})

    def test_opt_in_missing(self):
        with self.assertRaises(guards.GuardError):
            guards.check_opt_in({})

    def test_password_needs_twelve_characters(self):
        with self.assertRaises(guards.GuardError):
            guards.users_password({})
        with self.assertRaises(guards.GuardError):
            guards.users_password({guards.PASSWORD_ENV: "short-pass1"})
        self.assertEqual(guards.users_password({guards.PASSWORD_ENV: "x" * 12}), "x" * 12)

    def test_commit_is_required_only_for_frozen_runs(self):
        self.assertEqual(guards.generator_commit({}, freeze=False), guards.UNKNOWN_COMMIT)
        with self.assertRaises(guards.GuardError):
            guards.generator_commit({guards.COMMIT_ENV: "unknown"}, freeze=True)
        self.assertEqual(guards.generator_commit({guards.COMMIT_ENV: " abc123 "}, freeze=True), "abc123")


class DatabaseGuardTests(TestCase):
    def test_empty_database_passes(self):
        guards.prepare_database(reset=False, confirm_wipe=False)

    def test_existing_company_is_refused(self):
        Company.objects.create(name="Real Co")
        with self.assertRaises(guards.GuardError):
            guards.prepare_database(reset=False, confirm_wipe=False)

    def test_soft_deleted_company_still_counts(self):
        Company.objects.create(name="Deleted Co").soft_delete()
        with self.assertRaises(guards.GuardError):
            guards.prepare_database(reset=False, confirm_wipe=False)

    def test_reset_needs_confirmation_and_flushes_nothing_without_it(self):
        with mock.patch.object(guards, "call_command") as flush:
            with self.assertRaises(guards.GuardError):
                guards.prepare_database(reset=True, confirm_wipe=False)
        flush.assert_not_called()

    def test_reset_runs_flush_then_checks_again(self):
        with mock.patch.object(guards, "call_command") as flush:
            guards.prepare_database(reset=True, confirm_wipe=True)
        flush.assert_called_once_with("flush", interactive=False, verbosity=0)
