"""Who changed what, as the company admin reads it (ADR-0017)."""

from apps.accounting.models import Account, Expense
from apps.core.models import AuditLog
from apps.core.models.company import Company
from apps.core.tests.erp import ErpTestCase
from apps.users.models import User
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR, ROLE_COMPANY_ADMIN

ACTIVITY = "/api/activity/"


class ActivityTests(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.accountant = cls.person("accountant", ROLE_ACCOUNTANT)
        cls.accounts = {a.code: a for a in Account.objects.filter(company=cls.company)}

    def expense(self, by=None):
        body = {
            "date": "2026-10-10", "branch": self.branch.pk, "account": self.accounts["5002"].pk,
            "paid_from": self.accounts["1001"].pk, "amount": "50",
        }  # fmt: skip
        reply = self.as_user(by or self.accountant).post("/api/accounting/expenses/", body, format="json")
        self.assertEqual(reply.status_code, 201, reply.data)
        return reply.data

    def rows(self, by=None, **query):
        reply = self.as_user(by or self.admin).get(ACTIVITY, query)
        self.assertEqual(reply.status_code, 200, reply.data)
        return reply.data["rows"]

    def test_the_person_of_an_api_request_is_known(self):
        expense = self.expense()
        self.assertEqual(Expense.objects.get().created_by, self.accountant)
        row = self.rows(kind="expense")[0]
        self.assertEqual((row["user_name"], row["action"], row["name"]), ("Accountant", "create", expense["number"]))

    def test_a_change_says_what_was_there_and_names_things(self):
        path = f"/api/accounting/expenses/{self.expense()['id']}/"
        AuditLog.objects.all().delete()
        self.as_user(self.admin).patch(path, {"amount": "80", "account": self.accounts["5003"].pk}, format="json")
        changes = {c["field"]: (c["old"], c["new"]) for c in self.rows(kind="expense")[0]["changes"]}
        self.assertEqual(changes["amount"], ("50.00", "80.00"))
        self.assertEqual(changes["account"], (self.accounts["5002"].name, self.accounts["5003"].name))

    def test_steps_of_one_person_at_one_time_are_one_row(self):
        path = f"/api/accounting/expenses/{self.expense()['id']}/"
        for amount in ("60", "70"):
            self.as_user(self.accountant).patch(path, {"amount": amount}, format="json")
        self.as_user(self.admin).patch(path, {"amount": "90"}, format="json")
        rows = self.rows(kind="expense")
        self.assertEqual([(r["user_name"], r["action"]) for r in rows], [("Admin", "update"), ("Accountant", "create")])
        self.assertEqual(rows[0]["changes"][0]["old"], "70.00")

    def test_what_the_system_writes_by_itself_is_left_out(self):
        self.sale()
        kinds = {row["kind"] for row in self.rows()}
        self.assertIn("sales_invoice", kinds)
        self.assertFalse(kinds & {"journal_entry", "stock_transaction"})

    def test_a_deleted_record_keeps_its_name(self):
        self.client.force_authenticate(self.admin)
        owner = self.client.post("/api/owners/", {"name": "Omar", "agreed_capital": "1"}, format="json").data
        self.client.delete(f"/api/owners/{owner['id']}/")
        row = self.rows(kind="owner")[0]
        self.assertEqual((row["name"], row["exists"]), ("Omar", False))

    def test_changes_of_a_user_without_the_password(self):
        self.client.force_authenticate(self.admin)
        reply = self.client.patch(
            f"/api/auth/users/{self.accountant.pk}/",
            {"roles": [ROLE_ACCOUNTING_MANAGER], "password": "Another-Long-Password-9"},
            format="json",
        )
        self.assertEqual(reply.status_code, 200, reply.data)
        row = self.rows(kind="user")[0]
        changes = {c["field"]: (c["old"], c["new"]) for c in row["changes"]}
        self.assertEqual(changes["roles"], (ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER))
        self.assertEqual(changes["password"], (None, None))
        self.assertNotIn("Another-Long", str(AuditLog.objects.latest("pk").changes))

    def test_one_record_by_itself_and_the_filters(self):
        first, second = self.expense(), self.expense(by=self.admin)
        rows = self.rows(on="expense", id=first["id"])
        self.assertEqual([row["record"] for row in rows], [first["id"]])
        self.assertEqual([row["record"] for row in self.rows(user=str(self.admin.pk), kind="expense")], [second["id"]])
        self.assertEqual(self.rows(kind="expense", action="delete"), [])
        self.assertEqual(self.rows(kind="expense", date_to="2020-01-01"), [])
        self.assertEqual(self.client.get(ACTIVITY, {"on": "expense"}).status_code, 400)

    def test_reading_on(self):
        for n in range(3):
            self.expense(by=[self.admin, self.accountant][n % 2])
        from unittest import mock

        with mock.patch("apps.core.services.activity.BATCH", 1):
            seen, before = [], None
            for _ in range(20):
                reply = self.as_user(self.admin).get(ACTIVITY, {"kind": "expense", **({"before": before} if before else {})}).data
                seen += [row["record"] for row in reply["rows"]]
                before = reply["next"]
                if before is None:
                    break
        self.assertEqual(len(set(seen)), 3)

    def test_who_may_read_it(self):
        self.expense()
        auditor = self.person("auditor", ROLE_AUDITOR)
        self.assertTrue(self.rows(by=auditor))
        self.assertEqual(self.as_user(self.accountant).get(ACTIVITY).status_code, 403)
        other = Company.objects.create(name="Other")
        stranger = User.objects.create_user(email="x@example.com", password="password", full_name="X", company=other)
        from apps.users.roles import assign_role

        assign_role(stranger, ROLE_COMPANY_ADMIN)
        self.assertFalse([row for row in self.rows(by=stranger) if row["kind"] == "expense"])
