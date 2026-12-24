from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounting.models.entry import JournalEntry
from apps.accounting.tests.test_financial_reports import FinancialReportFixtureMixin
from apps.core.models.company import Branch
from apps.users.models import User
from apps.users.roles import ROLE_ACCOUNTANT, set_user_roles

URL = "/api/accounting/journal-entries/"


class JournalEntryListTests(FinancialReportFixtureMixin, APITestCase):
    def setUp(self):
        self.create_fixture()
        self.sign_in("admin@example.com", user_type="company_admin")

    def sign_in(self, email, **fields):
        user = User.objects.create_user(
            email=email, password="password", full_name="User", company=self.company, **fields
        )
        self.client.force_authenticate(user)
        return user

    def dates(self, **params):
        response = self.client.get(URL, params)
        self.assertEqual(response.status_code, 200, response.data)
        return [row["date"] for row in response.data["results"]]

    def test_newest_first_with_totals_and_without_other_companies(self):
        response = self.client.get(URL)

        self.assertEqual(response.data["count"], 5)
        self.assertEqual(
            [(row["date"], Decimal(row["total_debit"]), Decimal(row["total_credit"])) for row in response.data["results"]],
            [
                ("2026-02-20", 999, 999),
                ("2026-02-15", 300, 300),
                ("2026-02-10", 200, 200),
                ("2026-01-20", 500, 500),
                ("2026-01-05", 1000, 1000),
            ],
        )
        self.assertNotIn("items", response.data["results"][0])

    def test_pages(self):
        first = self.client.get(URL, {"page_size": 2}).data
        last = self.client.get(URL, {"page_size": 2, "page": 3}).data

        self.assertEqual((first["count"], len(first["results"]), len(last["results"])), (5, 2, 1))
        self.assertIsNone(last["next"])
        self.assertEqual(self.client.get(URL, {"page": 9}).status_code, 404)

    def test_filters(self):
        self.assertEqual(self.dates(status="draft"), ["2026-02-20"])
        self.assertEqual(self.dates(date_from="2026-01-20", date_to="2026-02-10"), ["2026-02-10", "2026-01-20"])
        self.assertEqual(self.dates(journal_type="sale"), [])
        self.assertEqual(self.dates(search=self.capital_entry.entry_number), ["2026-01-05"])

    def test_an_invalid_filter_is_refused(self):
        for params in ({"date_from": "soon"}, {"status": "x"}, {"journal_type": "x"}, {"branch": "x"}):
            with self.subTest(params=params):
                self.assertEqual(self.client.get(URL, params).status_code, 400)

    def test_a_branch_user_sees_only_entries_of_the_own_branch(self):
        second = Branch.objects.create(company=self.company, name="Second")
        entries = JournalEntry.objects.filter(company=self.company)
        entries.filter(date="2026-01-20").update(branch=self.branch)
        entries.filter(date="2026-02-10").update(branch=second)
        self.assertEqual(self.dates(branch=str(second.pk)), ["2026-02-10"])

        set_user_roles(self.sign_in("acct@example.com", branch=self.branch), [ROLE_ACCOUNTANT])

        self.assertEqual(self.dates(), ["2026-01-20"])
        self.assertEqual(self.dates(branch=str(second.pk)), [])
