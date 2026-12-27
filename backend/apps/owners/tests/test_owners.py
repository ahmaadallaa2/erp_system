from decimal import Decimal

from django.test import override_settings

from apps.accounting.models import Account, Expense
from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpTestCase
from apps.owners.models import Distribution, Movement, Owner
from apps.owners.services import split
from apps.users.models import User
from apps.users.roles import (
    ROLE_ACCOUNTANT,
    ROLE_ACCOUNTING_MANAGER,
    ROLE_AUDITOR,
    ROLE_BRANCH_MANAGER,
    ROLE_COMPANY_ADMIN,
    assign_role,
)

OWNERS = "/api/owners/"
SHARES = f"{OWNERS}shares/"
MOVES = f"{OWNERS}movements/"
PROFIT = f"{OWNERS}distributions/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-12-31")
class OwnersCase(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.cash = Account.objects.get(company=cls.company, code="1002")
        cls.chief = cls.person("chief", ROLE_ACCOUNTING_MANAGER)
        cls.ali, cls.sara = (
            Owner.objects.create(company=cls.company, name=name, agreed_capital=Decimal(capital))
            for name, capital in (("Ali", "6000"), ("Sara", "4000"))
        )

    def send(self, url, body=None, code=200, method="post"):
        reply = getattr(self.client, method)(url, body or {}, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def shares(self, *parts, day="2026-01-01", code=201):
        parts = parts or ((self.ali, "60", "60"), (self.sara, "40", "40"))
        rows = [{"owner": str(o.pk), "ownership": own, "profit": profit} for o, own, profit in parts]
        return self.send(SHARES, {"effective_from": day, "shares": rows}, code)

    def draft(self, kind, amount, owner=None, day="2026-01-02", code=201):
        body = {"owner": str((owner or self.ali).pk), "kind": kind, "amount": amount, "date": day, "account": str(self.cash.pk)}
        return self.send(MOVES, body, code)

    def move(self, kind, amount, owner=None, code=200, **fields):
        return self.send(f"{MOVES}{self.draft(kind, amount, owner, **fields)['id']}/approve/", code=code)

    def distribution(self, amount, start="2026-01-01", end="2026-12-31", code=201):
        body = {"date": end, "period_start": start, "period_end": end, "amount": amount}
        return self.send(PROFIT, body, code)

    def profit(self, quantity="100", price="20"):
        """Sells for quantity * (price - 10) of profit, in October."""
        self.sale((self.product, quantity, price))

    def row(self, owner):
        return next(r for r in self.client.get(OWNERS).data["owners"] if r["id"] == str(owner.pk))


class CapitalTests(OwnersCase):
    def test_capital_is_paid_in_up_to_what_was_agreed(self):
        paid = self.move("capital_in", "5000")
        self.assertEqual(self.entry(paid["journal_entry"]), {"1002": "5000.00", "3001": "-5000.00"})
        row = self.row(self.ali)
        self.assertEqual((row["paid"], row["left"], row["balance"]), ("5000.00", "1000.00", "0.00"))
        self.assertIn("1000.00", str(self.move("capital_in", "1000.01", code=400)))
        self.move("capital_out", "2000")
        self.assertEqual(self.row(self.ali)["paid"], "3000.00")
        self.assertIn("3000.00", str(self.move("capital_out", "3000.01", code=400)))
        # What was paid back cannot lose what it was paid from.
        self.assertIn("Cancel that first", str(self.send(f"{MOVES}{paid['id']}/cancel/", code=400)))

    def test_capital_from_before_the_system_makes_no_entry_and_the_books_are_compared(self):
        self.send(f"{OWNERS}{self.ali.pk}/", {"opening_capital": "6000"}, method="patch")
        books = self.client.get(OWNERS).data["books"]
        self.assertEqual((books["capital"], books["capital_difference"]), ("0.00", "-6000.00"))
        self.assertIn("agreed", str(self.send(f"{OWNERS}{self.ali.pk}/", {"agreed_capital": "10"}, 400, "patch")))

    def test_a_withdrawal_may_go_below_zero_but_not_below_the_cash(self):
        self.move("deposit", "300", self.sara)
        self.move("withdrawal", "200")
        self.assertEqual((self.row(self.ali)["balance"], self.row(self.sara)["balance"]), ("-200.00", "300.00"))
        self.assertIn("100.00", str(self.move("withdrawal", "100.01", code=400)))
        books = self.client.get(OWNERS).data["books"]
        self.assertEqual((books["current"], books["current_difference"]), ("100.00", "0.00"))

    def test_a_movement_waits_for_approval_and_is_reversed_when_cancelled(self):
        draft = self.draft("deposit", "300")
        self.assertEqual((draft["status"], self.row(self.ali)["balance"]), ("draft", "0.00"))
        self.assertEqual(self.client.get(OWNERS).data["waiting"], 1)
        self.assertEqual(self.client.get("/api/dashboard/").data["owners"], {"waiting_count": 1})
        self.send(f"{MOVES}{draft['id']}/", {"amount": "350"}, method="patch")
        self.send(f"{MOVES}{draft['id']}/approve/")
        self.send(f"{MOVES}{draft['id']}/approve/", code=409)
        self.send(f"{MOVES}{draft['id']}/", {"amount": "1"}, 409, "patch")
        self.send(f"{MOVES}{draft['id']}/", code=409, method="delete")
        self.assertEqual(self.cash.current_balance, Decimal("350"))
        self.assertEqual(self.send(f"{MOVES}{draft['id']}/cancel/", {"reason": "Twice"})["status"], "cancelled")
        self.assertEqual((self.cash.current_balance, self.row(self.ali)["balance"]), (Decimal("0"), "0.00"))

    def test_only_a_cash_or_bank_account(self):
        body = {"owner": str(self.ali.pk), "kind": "deposit", "amount": "5", "date": "2026-01-02"}
        stock = Account.objects.get(company=self.company, code="5002")
        self.assertIn("account", self.send(MOVES, {**body, "account": str(stock.pk)}, 400))


class ShareTests(OwnersCase):
    def test_each_column_adds_up_to_100(self):
        self.assertIn("ownership", str(self.shares((self.ali, "60", "60"), (self.sara, "39.9999", "40"), code=400)))
        self.assertIn("profit", str(self.shares((self.ali, "60", "70"), (self.sara, "40", "40"), code=400)))
        self.shares((self.ali, "60", "60"), (self.ali, "40", "40"), code=400)
        self.shares((self.ali, "50", "65.5"), (self.sara, "50", "34.5"))
        self.assertEqual((self.row(self.ali)["ownership"], self.row(self.ali)["profit"]), ("50.0000", "65.5000"))
        self.assertIn("effective_from", self.shares(code=400))

    def test_a_table_that_divided_profit_stays_and_nothing_starts_before_it(self):
        table = self.shares()
        self.profit()
        paid = self.distribution("100")
        self.send(f"{PROFIT}{paid['id']}/approve/")
        self.assertIn("stay", str(self.send(f"{SHARES}{table['id']}/", code=400, method="delete")))
        self.assertIn("divided already", str(self.shares(day="2026-06-01", code=400)))
        later = self.shares((self.ali, "10", "10"), (self.sara, "90", "90"), day="2027-01-01")
        self.assertEqual(self.row(self.ali)["ownership"], "60.0000")
        self.send(f"{SHARES}{later['id']}/", code=204, method="delete")
        self.send(f"{OWNERS}{self.ali.pk}/", code=400, method="delete")

    def test_an_owner_without_records_is_deleted(self):
        new = self.send(OWNERS, {"name": "Omar", "agreed_capital": "0"}, 201)
        self.assertIn("name", self.send(OWNERS, {"name": "Omar"}, 400))
        self.send(f"{OWNERS}{new['id']}/", code=204, method="delete")

    def test_an_owner_with_only_a_movement_is_not_deleted(self):
        new = self.send(OWNERS, {"name": "New", "agreed_capital": "100"}, 201)
        body = {"owner": new["id"], "kind": "deposit", "amount": "10", "date": "2026-10-10", "account": self.cash.pk}
        self.send(MOVES, body, 201)
        self.assertIn("stays", str(self.send(f"{OWNERS}{new['id']}/", code=400, method="delete")))


class DistributionTests(OwnersCase):
    def test_from_profit_to_the_pocket_of_each_owner(self):
        self.shares()
        self.profit()  # 1000
        plan = self.client.get(f"{PROFIT}preview/?period_start=2026-01-01&period_end=2026-12-31").data
        self.assertEqual((plan["net_profit"], plan["available"], plan["amount"]), ("1000.00",) * 3)
        paid = self.distribution("700")
        self.assertEqual(self.row(self.ali)["entitled"], "0.00")
        self.assertEqual(self.send(f"{PROFIT}{paid['id']}/approve/")["status"], "approved")
        entry = Distribution.objects.get(pk=paid["id"]).journal_entry
        accounts = {a.system_role: a.code for a in Account.objects.filter(company=self.company).exclude(system_role=None)}
        self.assertEqual(
            self.entry(entry), {accounts["distributed_profits"]: "700.00", accounts["owners_current"]: "-700.00"}
        )
        self.assertEqual((self.row(self.ali)["balance"], self.row(self.sara)["balance"]), ("420.00", "280.00"))
        self.move("deposit", "1000", self.sara)
        self.move("withdrawal", "420")
        row = self.row(self.ali)
        self.assertEqual((row["entitled"], row["withdrawn"], row["balance"]), ("420.00", "420.00", "0.00"))
        self.assertEqual(self.client.get(OWNERS).data["available"], "300.00")

        sheet = self.client.get("/api/accounting/reports/balance-sheet/?start_date=2026-01-01&end_date=2026-12-31").data
        self.assertEqual(sheet["assets"]["total"], sheet["total_liabilities_and_equity"])
        income = self.client.get("/api/accounting/reports/income-statement/").data
        self.assertEqual(Decimal(income["net_profit"]), Decimal("1000"))

        story = self.client.get(f"{OWNERS}{self.ali.pk}/statement/").data
        self.assertEqual([(r["kind"], r["current"]) for r in story["rows"]], [("withdrawal", "-420.00"), ("profit", "0.00")])

    def test_nobody_divides_more_than_the_profit_that_is_left(self):
        self.shares()
        self.profit()
        self.assertIn("1000.00", str(self.distribution("1000.01", code=400)))
        first, second = self.distribution("600"), self.distribution("600")
        self.send(f"{PROFIT}{first['id']}/approve/")
        # The second draft was right when it was written.
        self.assertIn("400.00", str(self.send(f"{PROFIT}{second['id']}/approve/", code=400)))
        plan = self.client.get(f"{PROFIT}preview/?period_start=2026-01-01&period_end=2026-12-31").data
        self.assertEqual((plan["earlier"], plan["available"], plan["amount"]), ("600.00", "400.00", "400.00"))
        self.send(f"{PROFIT}{first['id']}/cancel/", {"reason": "Wrong"})
        self.send(f"{PROFIT}{second['id']}/approve/")

    def test_a_later_loss_is_not_divided(self):
        self.shares()
        self.profit()
        self.move("deposit", "5000")
        rent = Expense.objects.create(
            company=self.company, branch=self.branch, date="2026-11-01", amount=Decimal("900"), paid_from=self.cash,
            account=Account.objects.get(company=self.company, code="5002"),
        )  # fmt: skip
        self.send(f"/api/accounting/expenses/{rent.pk}/post/")
        plan = self.client.get(f"{PROFIT}preview/?period_start=2026-01-01&period_end=2026-10-31").data
        self.assertEqual((plan["net_profit"], plan["available"], plan["amount"]), ("1000.00", "100.00", "100.00"))
        self.distribution("101", end="2026-10-31", code=400)

    def test_a_period_has_one_set_of_shares(self):
        self.profit()
        self.assertIn("No shares", str(self.distribution("10", code=400)))
        self.shares()
        self.shares((self.ali, "50", "50"), (self.sara, "50", "50"), day="2026-07-01")
        self.assertIn("2026-06-30", str(self.distribution("10", code=400)))
        half = self.distribution("10", start="2026-07-01")
        self.assertEqual([line["amount"] for line in half["lines"]], ["5.00", "5.00"])
        self.assertIn("over", str(self.distribution("10", start="2026-07-01", end="2027-01-31", code=400)))

    def test_shares_that_changed_since_the_draft(self):
        table = self.shares()
        self.profit()
        paid = self.distribution("100")
        self.assertIn("stay", str(self.send(f"{SHARES}{table['id']}/", code=400, method="delete")))
        self.shares((self.ali, "50", "50"), (self.sara, "50", "50"), day="2026-07-01")
        self.assertIn("2026-06-30", str(self.send(f"{PROFIT}{paid['id']}/approve/", code=400)))
        body = {"date": "2026-12-31", "period_start": "2026-07-01", "period_end": "2026-12-31", "amount": "100"}
        self.assertEqual(self.send(f"{PROFIT}{paid['id']}/", body, method="put")["lines"][0]["amount"], "50.00")
        self.send(f"{PROFIT}{paid['id']}/approve/")

    def test_the_parts_add_up_to_the_amount(self):
        thirds = {"a": Decimal("33.3333"), "b": Decimal("33.3333"), "c": Decimal("33.3334")}
        for amount in ("100", "0.01", "0.02", "999999.99"):
            parts = split(Decimal(amount), thirds)
            self.assertEqual(sum(parts.values()), Decimal(amount))
            self.assertLessEqual(max(parts.values()) - min(parts.values()), Decimal("0.02") + Decimal(amount) / 1000000)


class AccessTests(OwnersCase):
    def test_who_may_do_what(self):
        self.shares()
        self.profit()
        accountant, auditor = self.person("clerk", ROLE_ACCOUNTANT), self.person("auditor", ROLE_AUDITOR)
        manager = self.person("manager", ROLE_BRANCH_MANAGER)
        for user in (accountant, manager):
            for url in (OWNERS, SHARES, MOVES, PROFIT, f"{OWNERS}{self.ali.pk}/statement/"):
                self.assertEqual(self.as_user(user).get(url).status_code, 403, url)
        self.as_user(auditor)
        self.assertEqual(self.client.get(OWNERS).status_code, 200)
        self.assertEqual(self.client.post(OWNERS, {"name": "X"}).status_code, 403)

        # The accounting manager prepares, the company admin approves.
        self.as_user(self.chief)
        self.shares(day="2026-03-01", code=403)
        draft, profit = self.draft("deposit", "10"), self.distribution("10")
        for url in (f"{MOVES}{draft['id']}/approve/", f"{PROFIT}{profit['id']}/approve/"):
            self.send(url, code=403)
        self.as_user(self.admin)
        self.assertEqual(self.send(f"{MOVES}{draft['id']}/approve/")["created_by_name"], "Chief")
        self.send(f"{PROFIT}{profit['id']}/approve/")
        self.as_user(self.chief)
        self.send(f"{MOVES}{draft['id']}/cancel/", code=403)

    def test_another_company_sees_nothing(self):
        draft = self.draft("deposit", "10")
        other = Company.objects.create(name="Other")
        stranger = User.objects.create_user(
            email="s@example.com", password="password", full_name="S", company=other,
            branch=Branch.objects.create(company=other, name="B"),
        )  # fmt: skip
        assign_role(stranger, ROLE_COMPANY_ADMIN)
        self.as_user(stranger)
        self.assertEqual(self.client.get(OWNERS).data["owners"], [])
        self.assertEqual(self.client.get(MOVES).data["count"], 0)
        self.send(f"{MOVES}{draft['id']}/approve/", code=404)
        self.assertIn("owner", self.draft("deposit", "10", code=400))
        self.assertFalse(Account.objects.filter(company=other, system_role__startswith="owners").exists())

    def test_a_closed_period_takes_no_entry(self):
        draft = self.draft("deposit", "10", day="2026-01-05")
        self.company.books_closed_until = "2026-01-31"
        self.company.save()
        self.assertIn("closed", str(self.send(f"{MOVES}{draft['id']}/approve/", code=400)))
        self.assertEqual(Movement.objects.get(pk=draft["id"]).status, "draft")
