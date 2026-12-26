from decimal import Decimal

from apps.accounting.models import Account, Expense, JournalEntry
from apps.accounting.services.reports import FinancialReportService
from apps.core.models.company import Branch
from apps.core.tests.erp import ErpTestCase
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER, ROLE_BRANCH_MANAGER, ROLE_SALES_USER

ENTRIES = "/api/accounting/journal-entries/"
EXPENSES = "/api/accounting/expenses/"
ACCOUNTS = "/api/accounting/accounts/"


class Books(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.accounts = {a.code: a for a in Account.objects.filter(company=cls.company)}
        cls.accountant = cls.person("accountant", ROLE_ACCOUNTANT)
        cls.chief = cls.person("chief", ROLE_ACCOUNTING_MANAGER)

    def draft(self, *lines, code=201, **fields):
        """A manual entry of (account code, debit, credit) lines."""
        body = {
            "date": "2026-10-01",
            "description": "Capital",
            "items": [{"account": str(self.accounts[a].pk), "debit": d, "credit": c} for a, d, c in lines],
            **fields,
        }
        reply = self.client.post(ENTRIES, body, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def fund(self, amount="1000"):
        entry = self.draft(("1002", amount, "0"), ("3001", "0", amount))
        self.assertEqual(self.client.post(f"{ENTRIES}{entry['id']}/post/").status_code, 200)
        return entry


class ManualEntryTests(Books):
    def test_written_posted_and_reversed(self):
        entry = self.fund()
        read = self.client.get(f"{ENTRIES}{entry['id']}/").data
        self.assertEqual((read["status"], read["is_manual"], read["total_debit"]), ("posted", True, "1000.00"))
        self.assertEqual(self.accounts["1002"].current_balance, Decimal("1000"))
        reversal = self.client.post(f"{ENTRIES}{entry['id']}/reverse/", {"reason": "Twice"}, format="json").data
        self.assertEqual((reversal["status"], str(reversal["reversal_of"])), ("posted", entry["id"]))
        self.assertEqual(self.accounts["1002"].current_balance, Decimal("0"))
        again = self.client.post(f"{ENTRIES}{entry['id']}/reverse/", {}, format="json")
        self.assertIn("already reversed", str(again.data))

    def test_a_draft_may_be_unbalanced_and_is_not_posted_so(self):
        entry = self.draft(("1002", "50", "0"), ("3001", "0", "40"))
        self.assertEqual(self.client.post(f"{ENTRIES}{entry['id']}/post/").status_code, 400)
        body = {
            "date": "2026-10-02",
            "description": "Right",
            "items": [
                {"account": str(self.accounts["1002"].pk), "debit": "50"},
                {"account": str(self.accounts["3001"].pk), "credit": "50"},
            ],
        }
        self.assertEqual(self.client.put(f"{ENTRIES}{entry['id']}/", body, format="json").status_code, 200)
        self.assertEqual(self.client.post(f"{ENTRIES}{entry['id']}/post/").data["total_credit"], "50.00")
        self.assertEqual(self.client.put(f"{ENTRIES}{entry['id']}/", body, format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"{ENTRIES}{entry['id']}/").status_code, 400)

    def test_lines_that_make_no_sense(self):
        self.draft(("1002", "5", "5"), ("3001", "0", "5"), code=400)
        self.draft(("1002", "5", "0"), code=400)
        self.draft(("1000", "5", "0"), ("3001", "0", "5"), code=400)  # a group account
        self.draft(("1003", "5", "0"), ("3001", "0", "5"), code=400)  # receivables without a customer

    def test_an_opening_balance_of_a_customer(self):
        items = [
            {"account": str(self.accounts["1003"].pk), "partner": str(self.customer.pk), "debit": "75"},
            {"account": str(self.accounts["3001"].pk), "credit": "75"},
        ]
        entry = self.draft(items=items)
        self.client.post(f"{ENTRIES}{entry['id']}/post/")
        self.assertEqual(self.customer.current_balance, Decimal("75"))

    def test_the_entry_of_a_document_is_not_touched_here(self):
        entry = self.sale().journal_entry
        for reply in (
            self.client.post(f"{ENTRIES}{entry.pk}/reverse/", {}, format="json"),
            self.client.delete(f"{ENTRIES}{entry.pk}/"),
        ):
            self.assertEqual(reply.status_code, 400)
        self.assertEqual(self.client.get(f"{ENTRIES}{entry.pk}/").data["is_manual"], False)

    def test_who_writes_and_who_posts(self):
        self.as_user(self.person("rep", ROLE_SALES_USER))
        self.assertEqual(self.client.post(ENTRIES, {}, format="json").status_code, 403)
        self.as_user(self.accountant)
        entry = self.draft(("1002", "50", "0"), ("3001", "0", "50"))
        self.assertEqual(str(entry["branch"]), str(self.branch.pk))  # never the whole company
        self.assertEqual(self.client.post(f"{ENTRIES}{entry['id']}/post/").status_code, 403)
        self.as_user(self.chief)
        self.assertEqual(self.client.post(f"{ENTRIES}{entry['id']}/post/").status_code, 200)


class ExpenseTests(Books):
    def expense(self, code=201, **fields):
        body = {
            "date": "2026-10-05",
            "branch": str(self.branch.pk),
            "account": str(self.accounts["5002"].pk),
            "paid_from": str(self.accounts["1002"].pk),
            "amount": "300",
            "payee": "Landlord",
            **fields,
        }
        reply = self.client.post(EXPENSES, body, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def test_posted_and_cancelled(self):
        self.fund()
        made = self.expense()
        self.assertEqual((made["number"], made["status"]), ("EXP-00001", "draft"))
        posted = self.client.post(f"{EXPENSES}{made['id']}/post/")
        self.assertEqual(posted.data["status"], "posted")
        expense = Expense.objects.get(pk=made["id"])
        self.assertEqual(self.entry(expense.journal_entry), {"5002": "300.00", "1002": "-300.00"})
        self.assertEqual(expense.journal_entry.journal.type, "cash")
        source = self.client.get(f"{ENTRIES}{expense.journal_entry_id}/").data["source"]
        self.assertEqual(source, {"type": "expense", "id": made["id"]})
        report = FinancialReportService.income_statement(self.company)
        self.assertEqual(Decimal(str(report["net_profit"])), Decimal("-300"))
        cancelled = self.client.post(f"{EXPENSES}{made['id']}/cancel/", {"cancellation_reason": "x"}, format="json")
        self.assertEqual(cancelled.data["status"], "cancelled")
        self.assertEqual(self.accounts["1002"].current_balance, Decimal("1000"))
        self.assertEqual(self.client.post(f"{EXPENSES}{made['id']}/cancel/", {}, format="json").status_code, 400)

    def test_no_more_than_the_account_holds(self):
        made = self.expense()
        reply = self.client.post(f"{EXPENSES}{made['id']}/post/")
        self.assertEqual(reply.status_code, 400)
        self.assertEqual(JournalEntry.objects.count(), 0)

    def test_the_accounts_must_fit(self):
        self.expense(400, account=str(self.accounts["1001"].pk))
        self.expense(400, paid_from=str(self.accounts["1003"].pk))
        self.expense(400, amount="0")

    def test_drafts_only(self):
        self.fund()
        made = self.expense()
        self.assertEqual(self.client.patch(f"{EXPENSES}{made['id']}/", {"amount": "10"}, format="json").status_code, 200)
        self.client.post(f"{EXPENSES}{made['id']}/post/")
        self.assertEqual(self.client.patch(f"{EXPENSES}{made['id']}/", {"amount": "9"}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"{EXPENSES}{made['id']}/").status_code, 400)

    def test_a_branch_sees_its_own(self):
        self.expense()
        other = Branch.objects.create(company=self.company, name="Jeddah")
        self.as_user(self.person("manager", ROLE_BRANCH_MANAGER, branch=other))
        self.assertEqual(self.client.get(EXPENSES).data["count"], 0)
        self.expense(400)  # in the first branch
        made = self.expense(branch=str(other.pk))
        self.assertEqual(self.client.post(f"{EXPENSES}{made['id']}/post/").status_code, 403)
        self.assertEqual(self.client.get(EXPENSES, {"search": "landlord", "status": "draft"}).data["count"], 1)


class AccountTests(Books):
    def test_a_new_expense_account(self):
        body = {"code": "5010", "name": "Rent", "parent": str(self.accounts["5000"].pk)}
        made = self.client.post(ACCOUNTS, body, format="json")
        self.assertEqual(made.status_code, 201, made.data)
        account = Account.objects.get(code="5010", company=self.company)
        self.assertEqual((account.account_type, account.normal_balance, account.is_postable), ("expense", "debit", True))
        self.assertEqual(self.client.post(ACCOUNTS, body, format="json").status_code, 400)
        url = f"{ACCOUNTS}{account.pk}/"
        self.assertEqual(self.client.patch(url, {"is_active": False}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, {"is_active": True}, format="json").status_code, 200)

    def test_a_standard_account_keeps_its_code(self):
        url = f"{ACCOUNTS}{self.accounts['1002'].pk}/"
        self.assertEqual(self.client.patch(url, {"name": "Till"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, {"code": "1099"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(url, {"is_active": False}, format="json").status_code, 400)

    def test_who_may(self):
        self.as_user(self.accountant)
        body = {"code": "5010", "name": "Rent", "parent": str(self.accounts["5000"].pk)}
        self.assertEqual(self.client.post(ACCOUNTS, body, format="json").status_code, 403)
