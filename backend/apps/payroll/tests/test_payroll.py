"""Salaries, advances and the monthly payroll through the API, with their entries (ADR-0015)."""

from datetime import date
from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import Account
from apps.accounting.services.entries import Line, journal, write_entry
from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpTestCase
from apps.payroll.models import Advance, Employee, PayrollRun
from apps.payroll.services import books_difference, days_worked
from apps.users.roles import (
    ROLE_ACCOUNTANT,
    ROLE_ACCOUNTING_MANAGER,
    ROLE_AUDITOR,
    ROLE_BRANCH_MANAGER,
    ROLE_SALES_USER,
)

API = "/api/payroll/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-20")
class PayrollTests(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.cash, cls.bank = (Account.objects.get(company=cls.company, code=code) for code in ("1000", "1001"))
        cls.other = Branch.objects.create(company=cls.company, name="Jeddah")
        cls.accountant = cls.person("accountant", ROLE_ACCOUNTANT)
        cls.manager = cls.person("manager", ROLE_ACCOUNTING_MANAGER)
        cls.boss = cls.person("boss", ROLE_BRANCH_MANAGER)

    def setUp(self):
        super().setUp()
        capital = Account.objects.get(company=self.company, code="3001")
        write_entry(
            company=self.company, branch=None, journal=journal(self.company, "GEN"), date=date(2026, 1, 1), reference="", notes="",
            lines=[Line(self.bank, Decimal("50000"), "Start"), Line(capital, Decimal("-50000"), "Start")],
        )  # fmt: skip

    # ---------- Helpers ----------

    def call(self, method, path, body=None, status=200, by=None):
        reply = getattr(self.as_user(by or self.admin), method)(API + path, body, format="json")
        self.assertEqual(reply.status_code, status, reply.data)
        return reply.data

    def hire(self, name="Ali", basic="4000", hired_on="2025-01-01", **fields):
        salary = {"effective_from": hired_on, "basic": basic, "housing": "1000"} if basic else None
        body = {"name": name, "branch": self.branch.pk, "hired_on": hired_on, **fields}
        return self.call("post", "employees/", {**body, **({"salary": salary} if salary else {})}, 201)

    def lend(self, employee, amount="1000", instalment="400", first_month="2026-11-01"):
        body = {"employee": employee["id"], "date": "2026-11-02", "amount": amount, "instalment": instalment}
        advance = self.call("post", "advances/", {**body, "first_month": first_month, "reason": "Rent"}, 201)
        self.call("post", f"advances/{advance['id']}/approve/")
        return self.call("post", f"advances/{advance['id']}/pay/", {"account": self.bank.pk, "date": "2026-11-03"})

    def run_for(self, month="2026-11-01", status=201, by=None, **fields):
        return self.call("post", "runs/", {"branch": self.branch.pk, "month": month, **fields}, status, by)

    def change(self, run, status=200, **fields):
        line = run["lines"][0]
        keep = ("id", "days", "addition", "addition_note", "deduction", "deduction_note", "advance")
        body = {"lines": [{**{key: line[key] for key in keep}, **fields}]}
        return self.call("patch", f"runs/{run['id']}/lines/", body, status)

    def codes(self, entry_id):
        roles = dict(Account.objects.exclude(system_role=None).values_list("code", "system_role"))
        return {roles.get(code) or code: value for code, value in self.entry(entry_id).items()}

    # ---------- Employees and salaries ----------

    def test_an_employee_is_added_with_the_first_salary(self):
        employee = self.hire()
        self.assertEqual((employee["number"], employee["monthly_salary"], employee["owes"]), ("EMP-00001", "5000.00", "0.00"))
        self.assertIsNone(self.hire("Noor", basic=None)["monthly_salary"])

    def test_a_raise_keeps_the_salary_of_the_months_before(self):
        employee = self.hire()
        path = f"employees/{employee['id']}/salaries/"
        self.call("post", path, {"effective_from": "2026-10-15", "basic": "5000", "housing": "1000"})
        self.assertEqual(self.run_for("2026-09-01")["net"], "5000.00")
        october = self.run_for("2026-10-01")
        self.assertEqual(october["net"], "6000.00")
        self.call("post", f"runs/{october['id']}/approve/")
        reply = self.call("post", path, {"effective_from": "2026-10-01", "basic": "9000"}, 400)
        self.assertIn("2026-10", str(reply["effective_from"]))
        rows = self.call("get", path)
        self.assertEqual([row["is_used"] for row in rows], [True, True])
        self.call("delete", f"{path}{rows[0]['id']}/", status=400)

    def test_an_employee_with_records_is_not_deleted(self):
        free, paid = self.hire("Free"), self.hire("Paid")
        self.lend(paid)
        self.call("delete", f"employees/{free['id']}/", status=204)
        self.call("delete", f"employees/{paid['id']}/", status=400)

    def test_days_of_a_month_that_was_not_worked_whole(self):
        def days(hired, left=None, month=date(2026, 10, 1)):
            return days_worked(Employee(hired_on=hired, left_on=left), month)

        self.assertEqual(days(date(2025, 1, 1)), 30)
        self.assertEqual(days(date(2026, 10, 31)), 1)
        self.assertEqual(days(date(2026, 10, 2)), 30)
        self.assertEqual(days(date(2025, 1, 1), date(2026, 10, 10)), 10)
        self.assertEqual(days(date(2025, 1, 1), month=date(2026, 2, 1)), 30)
        self.assertEqual(days(date(2026, 2, 15), month=date(2026, 2, 1)), 14)

    # ---------- Advances ----------

    def test_an_advance_is_asked_for_approved_and_paid(self):
        employee = self.hire()
        body = {"employee": employee["id"], "date": "2026-11-02", "amount": "900", "instalment": "300", "first_month": "2026-12-01"}
        advance = self.call("post", "advances/", body, 201, by=self.boss)
        self.assertEqual((advance["status"], advance["employee_money"]), ("requested", None))
        path = f"advances/{advance['id']}/"
        self.call("post", f"{path}approve/", status=403, by=self.accountant)
        self.call("post", f"{path}pay/", {"account": self.bank.pk, "date": "2026-11-03"}, 409)
        self.call("post", f"{path}approve/")
        self.call("post", f"{path}pay/", {"account": self.cash.pk, "date": "2026-11-03"}, 400)  # empty
        paid = self.call("post", f"{path}pay/", {"account": self.bank.pk, "date": "2026-11-03"}, by=self.accountant)
        self.assertEqual((paid["status"], paid["balance"]), ("paid", "900.00"))
        self.assertEqual(self.codes(paid["journal_entry"]), {"employee_advances": "900.00", "1001": "-900.00"})

    def test_a_rejection_needs_a_reason(self):
        employee = self.hire()
        body = {"employee": employee["id"], "date": "2026-11-02", "amount": "900", "instalment": "300", "first_month": "2026-12-01"}
        advance = self.call("post", "advances/", body, 201)
        self.call("post", f"advances/{advance['id']}/reject/", {}, 400)
        reply = self.call("post", f"advances/{advance['id']}/reject/", {"reason": "Not this month"})
        self.assertEqual((reply["status"], reply["decision_note"]), ("rejected", "Not this month"))

    def test_cash_that_comes_back_and_a_mistake_in_it(self):
        advance = self.lend(self.hire())
        path = f"advances/{advance['id']}/"
        body = {"account": self.bank.pk, "date": "2026-11-10", "amount": "250"}
        self.call("post", f"{path}repay/", {**body, "amount": "1000.01"}, 400)
        reply = self.call("post", f"{path}repay/", body)
        self.assertEqual(reply["balance"], "750.00")
        self.assertEqual(self.codes(reply["repayments"][0]["journal_entry"]), {"employee_advances": "-250.00", "1001": "250.00"})
        self.call("post", f"{path}cancel/", {"reason": ""}, 400)
        self.assertEqual(books_difference(self.company), 0)
        reply = self.call("post", f"{path}repayments/{reply['repayments'][0]['id']}/cancel/")
        self.assertEqual(reply["balance"], "1000.00")
        self.assertEqual(self.call("post", f"{path}cancel/", {"reason": "Typed twice"})["status"], "cancelled")
        self.assertEqual(books_difference(self.company), 0)

    # ---------- The monthly payroll ----------

    def test_the_whole_month_with_its_entries(self):
        self.lend(self.hire())
        run = self.run_for(by=self.accountant)
        self.assertEqual((run["totals"]["advance"], run["net"], run["lines"][0]["owes"]), ("400.00", "4600.00", "1000.00"))
        run = self.change(run, addition="200", addition_note="Overtime", deduction="100", deduction_note="Late")
        self.assertEqual((run["cost"], run["net"]), ("5100.00", "4700.00"))
        path = f"runs/{run['id']}/"
        self.call("post", f"{path}submit/", by=self.accountant)
        self.change(run, 409)
        self.call("post", f"{path}approve/", status=403, by=self.manager)
        run = self.call("post", f"{path}approve/")
        self.assertEqual(
            self.codes(run["journal_entry"]),
            {"salaries": "5100.00", "salaries_payable": "-4700.00", "employee_advances": "-400.00"},
        )
        self.assertEqual(self.call("get", "advances/?open=true")["results"][0]["balance"], "600.00")
        run = self.call("post", f"{path}pay/", {"account": self.bank.pk, "date": "2026-11-20"}, by=self.accountant)
        self.assertEqual(run["status"], "paid")
        self.assertEqual(self.codes(run["payment_entry"]), {"salaries_payable": "4700.00", "1001": "-4700.00"})
        self.assertEqual(books_difference(self.company), 0)

    def test_taking_a_payroll_back(self):
        advance = self.lend(self.hire())
        path = f"runs/{self.run_for()['id']}/"
        self.call("post", f"{path}approve/")
        self.call("post", f"{path}pay/", {"account": self.bank.pk, "date": "2026-11-20"})
        self.call("post", f"{path}cancel/", {"reason": ""}, 409)
        self.assertEqual(self.call("post", f"{path}cancel-payment/", {"reason": "Wrong bank"})["status"], "approved")
        self.assertEqual(self.call("post", f"{path}cancel/", {"reason": "Wrong days"})["status"], "cancelled")
        self.assertEqual(self.call("get", f"advances/{advance['id']}/")["balance"], "1000.00")
        self.assertEqual(books_difference(self.company), 0)
        balances = Account.objects.filter(company=self.company, system_role__in=["salaries", "salaries_payable"])
        self.assertEqual({account.current_balance for account in balances}, {Decimal("0.00")})
        self.run_for()  # and the month can be written again

    def test_one_payroll_a_month_and_none_for_a_month_to_come(self):
        self.run_for(status=400)  # nobody works here yet
        self.assertFalse(PayrollRun.objects.exists())
        self.hire()
        self.run_for()
        self.assertIn("month", self.run_for(status=400))
        self.assertIn("month", self.run_for("2026-12-01", 400))

    def test_who_is_in_a_payroll(self):
        self.hire("Whole")
        self.hire("Joined", hired_on="2026-10-16", salary=None)
        self.hire("Left", left_on="2026-09-30")
        self.hire("Unknown", basic=None)
        run = self.run_for("2026-10-01")
        self.assertEqual({line["employee_name"]: line["days"] for line in run["lines"]}, {"Whole": 30, "Joined": 16})
        self.assertEqual([person["name"] for person in run["missing"]], ["Unknown"])
        self.assertEqual({line["due"] for line in run["lines"]}, {"5000.00", "2666.67"})

    def test_refreshing_keeps_what_was_typed(self):
        employee = self.hire()
        run = self.change(self.run_for(), addition="300", addition_note="Overtime")
        self.call("post", f"employees/{employee['id']}/salaries/", {"effective_from": "2026-11-01", "basic": "6000"})
        run = self.call("post", f"runs/{run['id']}/refresh/")
        self.assertEqual((run["lines"][0]["basic"], run["net"]), ("6000.00", "6300.00"))

    def test_instalments_stop_at_the_balance_and_at_the_salary(self):
        first = self.hire("First")
        self.lend(first, amount="1000", instalment="1000", first_month="2026-12-01")
        self.lend(first, amount="300", instalment="200")
        run = self.run_for()
        self.assertEqual(run["totals"]["advance"], "200.00")  # the first one starts in December
        self.assertEqual(self.change(run, advance="1300")["net"], "3700.00")  # earlier by choice
        self.change(run, 400, advance="1300.01")
        self.change(run, 400, deduction="5000.01", deduction_note="Too much", advance="0")

    def test_the_last_month_takes_the_whole_balance(self):
        employee = self.hire()
        self.lend(employee)
        self.call("patch", f"employees/{employee['id']}/", {"left_on": "2026-11-15"})
        line = self.run_for()["lines"][0]
        self.assertEqual((line["days"], line["due"], line["advance"]), (15, "2500.00", "1000.00"))
        self.assertEqual(line["warnings"], ["loan_over_tenth"])

    def test_an_addition_or_a_deduction_says_what_it_is_for(self):
        self.hire()
        run = self.run_for()
        self.change(run, 400, addition="10")
        self.change(run, 400, deduction="10", deduction_note=" ")
        run = self.change(run, deduction="2600", deduction_note="Damage")
        self.assertEqual(run["lines"][0]["warnings"], ["over_half"])

    def test_sending_a_payroll_back(self):
        self.hire()
        path = f"runs/{self.run_for(by=self.accountant)['id']}/"
        self.call("post", f"{path}submit/", by=self.accountant)
        self.assertEqual(self.call("get", "runs/summary/")["waiting"]["runs_to_approve"], 1)
        run = self.call("post", f"{path}return/", {"reason": "Ali was away for two days"})
        self.assertEqual((run["status"], run["returned_note"]), ("draft", "Ali was away for two days"))

    # ---------- Who sees what ----------

    def test_salaries_are_private(self):
        employee = self.hire()
        for path in ("employees/", "runs/", "runs/summary/", f"employees/{employee['id']}/salaries/"):
            self.call("get", path, status=403, by=self.boss)
        names = self.call("get", "employees/names/", by=self.boss)
        self.assertEqual(set(names[0]), {"id", "name", "job_title", "branch_name"})
        seller = self.person("seller", ROLE_SALES_USER)
        self.call("get", "employees/names/", status=403, by=seller)
        self.call("get", "advances/", status=403, by=seller)

    def test_a_branch_user_stays_in_the_branch(self):
        here, there = self.hire("Here"), self.hire("There", branch=self.other.pk)
        self.assertEqual([row["name"] for row in self.call("get", "employees/", by=self.accountant)["results"]], ["Here"])
        self.call("get", f"employees/{there['id']}/", status=404, by=self.accountant)
        body = {"date": "2026-11-02", "amount": "900", "instalment": "300", "first_month": "2026-12-01"}
        self.call("post", "advances/", {**body, "employee": there["id"]}, 400, by=self.boss)
        self.call("post", "advances/", {**body, "employee": here["id"]}, 201, by=self.boss)
        self.run_for(status=400, by=self.accountant, branch=self.other.pk)

    def test_another_company_and_an_auditor(self):
        employee = self.hire()
        stranger = self.person("stranger", ROLE_ACCOUNTING_MANAGER)
        stranger.company = Company.objects.create(name="Other")
        stranger.branch = None
        stranger.save()
        self.call("get", f"employees/{employee['id']}/", status=404, by=stranger)
        auditor = self.person("auditor", ROLE_AUDITOR)
        self.assertEqual(self.call("get", "employees/", by=auditor)["count"], 1)
        self.call("post", "runs/", {"branch": self.branch.pk, "month": "2026-11-01"}, 403, by=auditor)

    def test_the_summary_and_the_dashboard(self):
        self.lend(self.hire())
        Advance.objects.create(
            company=self.company, branch=self.branch, employee=Employee.objects.get(), date=date(2026, 11, 5),
            amount=100, instalment=50, first_month=date(2026, 12, 1),
        )  # fmt: skip
        run = self.run_for()
        summary = self.call("get", "runs/summary/")
        self.assertEqual((summary["employees"], summary["salaries"]), (1, "5000.00"))
        self.assertEqual(summary["branches"][0]["run"]["number"], run["number"])
        self.assertEqual((len(summary["months"]), summary["advances"]), (12, {"left": "1000.00", "count": 1}))
        dashboard = self.as_user(self.admin).get("/api/dashboard/").data
        self.assertEqual((dashboard["payroll"]["advances_to_approve"], dashboard["payroll"]["runs_to_approve"]), (1, 0))
        self.assertIsNone(self.as_user(self.boss).get("/api/dashboard/").data["payroll"]["runs_to_approve"])
        closing = self.as_user(self.admin).get("/api/accounting/closing/?until=2026-11-30").data
        self.assertEqual(closing["drafts"]["payroll"], 1)
