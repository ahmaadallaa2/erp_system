"""Cost centers: a tree, on documents and entries, and what each of them earned and cost (FEAT-008)."""

from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.accounting.models import Account, CostCenter, JournalItem, Payment
from apps.accounting.services.payment_service import PaymentService
from apps.core.models.audit import AuditLog
from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.purchases.services.purchase_service import PurchaseService
from apps.sales.services.sales_service import SalesService
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_ACCOUNTING_MANAGER, ROLE_INVENTORY_USER, ROLE_SALES_USER

D = Decimal
CENTERS, REPORTS = "/api/accounting/cost-centers/", "/api/accounting/reports/"
DAY = "2026-11-10"


class CostCenterTests(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.shops = cls.center("10", "Shops")
        cls.north = cls.center("11", "North shop", parent=cls.shops)
        cls.works = cls.center("20", "Works")
        cls.rent = Account.objects.get(company=cls.company, code="5002")
        cls.cash = Account.objects.get(company=cls.company, code="1002")
        cls.stranger = CostCenter.objects.create(company=Company.objects.create(name="Other"), code="10", name="Theirs")

    @classmethod
    def center(cls, code, name, **fields):
        return CostCenter.objects.create(company=cls.company, code=code, name=name, **fields)

    def call(self, method, path, body=None, status=200, by=None):
        reply = getattr(self.as_user(by or self.admin), method)(path, body, format="json")
        self.assertEqual(reply.status_code, status, getattr(reply, "data", ""))
        return getattr(reply, "data", None)

    def read(self, path, by=None, status=200, **params):
        reply = self.as_user(by or self.admin).get(path, params)
        self.assertEqual(reply.status_code, status, reply.data)
        return reply.data

    def write(self, *lines, post=200, **fields):
        """Lines of (account, debit less credit, center)."""
        body = {
            "date": DAY, "description": "An entry", **fields,
            "items": [
                {"account": str(a.pk), "debit": str(max(D(n), 0)), "credit": str(max(-D(n), 0)), "cost_center": center and str(center.pk)}
                for a, n, center in lines
            ],
        }  # fmt: skip
        entry = self.call("post", "/api/accounting/journal-entries/", body, 201)
        return self.call("post", f"/api/accounting/journal-entries/{entry['id']}/post/", status=post)

    def expense(self, amount="100", center=None, post=200, by=None):
        body = {"date": DAY, "branch": str(self.branch.pk), "account": str(self.rent.pk), "paid_from": str(self.cash.pk), "amount": amount}
        made = self.call("post", "/api/accounting/expenses/", {**body, "cost_center": center and str(center.pk)}, 201, by=by)
        return self.call("post", f"/api/accounting/expenses/{made['id']}/post/", status=post, by=by)

    def fund(self, amount="10000"):
        capital = Account.objects.filter(company=self.company, account_type="equity", is_postable=True).first()
        self.write((self.cash, amount, None), (capital, "-" + amount, None))

    def payment(self, amount, partner, kind="inbound", center=None):
        body = {
            "partner": str(partner.pk), "branch": str(self.branch.pk), "account": str(self.cash.pk), "amount": amount,
            "date": DAY, "payment_type": kind, "payment_method": "cash", "cost_center": str(center.pk),
        }  # fmt: skip
        made = self.call("post", "/api/accounting/payments/", body, 201)
        self.call("post", f"/api/accounting/payments/{made['id']}/post/")
        return Payment.objects.get(pk=made["id"])

    def report(self, by=None, **params):
        return self.read(REPORTS + "cost-centers/", by=by, **params)

    def agrees(self, **params):
        """The centers and the rest add up to the income statement."""
        report, statement = self.report(**params), self.read(REPORTS + "income-statement/", **params)
        self.assertEqual(report["total"], {"income": statement["income"]["total"], "expenses": statement["expenses"]["total"], "net": statement["net_profit"]})
        own = sum((D(row["own"]["net"]) for row in report["rows"]), D(report["without_center"]["net"]))
        self.assertEqual(own, D(statement["net_profit"]))
        return report

    # --- The tree --------------------------------------------------------------

    def test_the_tree(self):
        made = self.call("post", CENTERS, {"code": "12", "name": "South", "parent": str(self.shops.pk)}, 201)
        self.assertEqual(made["parent_name"], "Shops")
        self.call("post", CENTERS, {"code": "12", "name": "Again"}, 400)
        self.call("patch", f"{CENTERS}{self.shops.pk}/", {"parent": str(self.north.pk)}, 400)
        self.call("patch", f"{CENTERS}{self.shops.pk}/", {"parent": str(self.shops.pk)}, 400)
        self.call("delete", f"{CENTERS}{self.shops.pk}/", status=400)
        self.call("delete", f"{CENTERS}{made['id']}/", status=204)
        self.assertTrue(AuditLog.objects.filter(object_id=made["id"], action=AuditLog.ACTION_DELETE).exists())
        self.assertEqual([row["code"] for row in self.read(CENTERS, search="shop")], ["10", "11"])

    def test_who_reads_and_who_changes(self):
        for role, reads, writes in (
            (ROLE_ACCOUNTING_MANAGER, 200, 201), (ROLE_ACCOUNTANT, 200, 403), (ROLE_SALES_USER, 200, 403), (ROLE_INVENTORY_USER, 403, 403),
        ):  # fmt: skip
            person = self.person("p" + role, role)
            self.read(CENTERS, by=person, status=reads)
            self.call("post", CENTERS, {"code": role[:20], "name": role}, writes, by=person)
        self.read(REPORTS + "cost-centers/", by=self.person("s2", ROLE_SALES_USER), status=403)

    def test_a_center_of_another_company(self):
        path = f"{CENTERS}{self.stranger.pk}/"
        self.read(path, status=404)
        self.call("patch", path, {"name": "Mine"}, 404)
        self.call("post", CENTERS, {"code": "13", "name": "X", "parent": str(self.stranger.pk)}, 400)
        self.read(REPORTS + "income-statement/", cost_center=str(self.stranger.pk), status=400)
        self.read(REPORTS + "general-ledger/", cost_center=str(self.stranger.pk), status=400)
        self.read(REPORTS + "general-ledger/", cost_center="x", status=400)
        body = {"date": DAY, "branch": str(self.branch.pk), "account": str(self.rent.pk), "paid_from": str(self.cash.pk), "amount": "1"}
        self.call("post", "/api/accounting/expenses/", {**body, "cost_center": str(self.stranger.pk)}, 400)
        items = [{"account": str(self.rent.pk), "debit": "1", "cost_center": str(self.stranger.pk)}, {"account": str(self.cash.pk), "credit": "1"}]
        self.call("post", "/api/accounting/journal-entries/", {"date": DAY, "description": "x", "items": items}, 400)

    def test_a_closed_center(self):
        self.fund()
        body = {"date": DAY, "branch": str(self.branch.pk), "account": str(self.rent.pk), "paid_from": str(self.cash.pk), "amount": "5"}
        draft = self.call("post", "/api/accounting/expenses/", {**body, "cost_center": str(self.works.pk)}, 201)
        CostCenter.objects.filter(pk=self.works.pk).update(is_active=False)
        self.call("post", "/api/accounting/expenses/", {**body, "cost_center": str(self.works.pk)}, 400)
        self.call("patch", f"/api/accounting/expenses/{draft['id']}/", {"cost_center": str(self.works.pk), "amount": "6"})
        self.call("post", f"/api/accounting/expenses/{draft['id']}/post/")
        self.assertIn("Works", [row["name"] for row in self.agrees()["rows"]])

    # --- Documents -------------------------------------------------------------

    def test_the_whole_entry_of_a_document_belongs_to_its_center(self):
        goods = self.new_product("Lamp", "20", "10")
        sale = self.sale((goods, "2", "50"), date=DAY, cost_center=self.north)
        entry = sale.journal_entry
        self.assertEqual({item.cost_center_id for item in entry.items.all()}, {self.north.pk})
        payment = self.payment("30", partner=self.customer, center=self.north)
        self.assertEqual({item.cost_center_id for item in payment.journal_entry.items.all()}, {self.north.pk})
        report = self.agrees()
        rows = {row["name"]: row for row in report["rows"]}
        self.assertEqual(rows["North shop"]["own"], {"income": "100.00", "expenses": "20.00", "net": "80.00"})
        self.assertEqual((rows["Shops"]["own"]["net"], rows["Shops"]["total"]["net"], rows["North shop"]["level"]), ("0.00", "80.00", 1))

    def test_a_return_and_a_cancellation_go_back_to_the_same_center(self):
        goods = self.new_product("Lamp", "20", "10")
        sale = self.sale((goods, "2", "50"), date=DAY, cost_center=self.north)
        CostCenter.objects.filter(pk=self.north.pk).update(is_active=False)
        # The account asks for a center from now on: what the system takes back is not held up by it.
        Account.objects.filter(company=self.company).update(requires_cost_center=True)
        body = {"kind": "sales", "invoice": str(sale.pk), "date": DAY, "reason": "Broken", "warehouse": str(self.warehouse.pk), "lines": [{"item": sale.items.get().pk, "quantity": "1"}]}
        made = self.call("post", "/api/returns/", body, 201)
        self.call("post", f"/api/returns/{made['id']}/post/")
        rows = {row["name"]: row["own"]["net"] for row in self.agrees()["rows"]}
        self.assertEqual(rows["North shop"], "40.00")

    def test_a_cancelled_sale(self):
        sale = self.sale((self.new_product("Lamp", "20", "10"), "2", "50"), date=DAY, cost_center=self.north)
        Account.objects.filter(company=self.company).update(requires_cost_center=True)
        sale.refresh_from_db()
        SalesService.cancel_invoice(sale, user=self.admin)
        rows = {row["name"]: row["own"]["net"] for row in self.agrees()["rows"]}
        self.assertEqual(rows["North shop"], "0.00")

    def test_purchases_and_payments_that_are_cancelled(self):
        self.fund()
        bill = self.purchase((self.product, "5", "10"), invoice_date=DAY, cost_center=self.works)
        paid = self.payment("20", partner=self.supplier, kind="outbound", center=self.works)
        PaymentService.cancel_payment(paid, user=self.admin)
        PurchaseService.cancel_invoice(bill, user=self.admin)
        sums = {}
        for item in JournalItem.objects.filter(cost_center=self.works):
            sums[item.account_id] = sums.get(item.account_id, 0) + item.debit - item.credit
        self.assertTrue(sums)
        self.assertEqual(set(sums.values()), {D("0.00")})

    # --- Accounts that ask for one ---------------------------------------------

    def test_an_account_that_needs_a_center(self):
        self.fund()
        self.call("patch", f"/api/accounting/accounts/{self.rent.pk}/", {"requires_cost_center": True})
        reply = self.expense(post=400)
        self.assertIn("needs a cost center", str(reply))
        self.expense(center=self.works)
        self.write((self.rent, "10", None), (self.cash, "-10", None), post=400)
        self.write((self.rent, "10", self.north), (self.cash, "-10", None))
        self.agrees()

    def test_an_old_cost_moves_to_a_center_on_an_account_that_asks(self):
        self.fund()
        self.expense("100")
        self.call("patch", f"/api/accounting/accounts/{self.rent.pk}/", {"requires_cost_center": True})
        self.write((self.rent, "60", self.works), (self.rent, "-60", None))
        rows = {row["name"]: row["own"]["expenses"] for row in self.agrees()["rows"]}
        self.assertEqual(rows["Works"], "60.00")
        # The other way would put a cost where the company does not want one.
        self.write((self.rent, "100", None), (self.rent, "-60", self.works), (self.cash, "-40", None), post=400)
        self.write((self.rent, "100", None), (self.rent, "-100", None), post=400)
        self.write((self.rent, "60", None), (self.rent, "-60", self.works), post=400)
        # Only 40 is left without a center.
        self.write((self.rent, "50", self.works), (self.rent, "-50", None), post=400)
        self.write((self.rent, "40", self.works), (self.rent, "-40", None))

    def test_two_accounts_of_one_name_are_two(self):
        self.fund()
        twin = Account.objects.create(company=self.company, code="5102", name=self.rent.name, parent=self.rent.parent, account_type="expense", normal_balance="debit")
        Account.objects.filter(pk__in=[twin.pk, self.rent.pk]).update(requires_cost_center=True)
        self.write((self.rent, "100", self.works), (twin, "-40", None), (self.cash, "-60", None), post=400)

    def test_there_is_always_a_center_to_choose(self):
        account = f"/api/accounting/accounts/{self.rent.pk}/"
        for center in (self.shops, self.north):
            self.call("patch", f"{CENTERS}{center.pk}/", {"is_active": False})
        self.call("patch", account, {"requires_cost_center": True})
        self.call("patch", f"{CENTERS}{self.works.pk}/", {"is_active": False}, 400)
        self.call("delete", f"{CENTERS}{self.works.pk}/", status=400)
        self.call("patch", account, {"requires_cost_center": False})
        self.call("patch", f"{CENTERS}{self.works.pk}/", {"is_active": False})
        self.assertIn("requires_cost_center", self.call("patch", account, {"requires_cost_center": True}, 400))
        # Nobody can post to an account that is closed, so it does not hold the last center.
        self.call("patch", f"{CENTERS}{self.works.pk}/", {"is_active": True})
        self.call("patch", account, {"requires_cost_center": True})
        Account.objects.filter(pk=self.rent.pk).update(is_active=False)
        self.call("patch", f"{CENTERS}{self.works.pk}/", {"is_active": False})

    def test_a_closed_parent_with_figures_of_its_own(self):
        self.fund()
        self.expense("100", self.shops)
        self.write((self.rent, "100", self.north), (self.rent, "-100", self.shops))
        self.write((self.rent, "100", self.shops), (self.cash, "-100", None))
        self.write((self.rent, "-200", self.shops), (self.cash, "200", None))
        CostCenter.objects.filter(pk=self.shops.pk).update(is_active=False)
        self.assertEqual([row["name"] for row in self.agrees()["rows"]], ["Shops", "North shop", "Works"])

    def test_the_tree_is_not_deeper_than_its_limit(self):
        parent = None
        for n in range(20):
            parent = self.center(f"D{n}", f"Level {n}", parent=parent)
        self.call("post", CENTERS, {"code": "D20", "name": "x", "parent": str(parent.pk)}, 400)
        self.call("patch", f"{CENTERS}{self.shops.pk}/", {"parent": str(parent.parent.pk)}, 400)
        self.call("patch", f"{CENTERS}{self.works.pk}/", {"parent": str(parent.parent.pk)})

    # --- Reports ---------------------------------------------------------------

    def test_filters_take_the_centers_under_one(self):
        self.fund()
        for amount, center in (("100", self.north), ("30", self.shops), ("7", self.works), ("5", None)):
            self.expense(amount, center)
        costs = {}
        for name, value in (("shops", self.shops.pk), ("north", self.north.pk), ("none", "none")):
            costs[name] = self.read(REPORTS + "income-statement/", cost_center=str(value))["expenses"]["total"]
        self.assertEqual(costs, {"shops": "130.00", "north": "100.00", "none": "5.00"})
        rows = self.read(REPORTS + "general-ledger/", cost_center=str(self.shops.pk), account=str(self.rent.pk))
        self.assertEqual([(row["debit"], row["cost_center"]) for row in rows], [("100.00", "North shop"), ("30.00", "Shops")])
        self.agrees()
        self.agrees(start_date="2026-12-01")

    def test_a_branch_sees_its_own_figures(self):
        self.fund()
        self.expense("100", self.north)
        away = Branch.objects.create(company=self.company, name="Away")
        accountant = self.person("away", ROLE_ACCOUNTANT, branch=away)
        self.assertEqual(self.report(by=accountant)["total"]["expenses"], "0.00")

    def test_moving_a_cost_to_another_center(self):
        """An entry with the same account on both sides corrects a wrong choice."""
        self.fund()
        self.expense("100", self.north)
        self.write((self.rent, "100", self.works), (self.rent, "-100", self.north))
        rows = {row["name"]: row["own"]["expenses"] for row in self.agrees()["rows"]}
        self.assertEqual((rows["North shop"], rows["Works"]), ("0.00", "100.00"))

    def test_the_number_of_queries_does_not_grow(self):
        self.fund()
        self.expense("1", self.north)
        with CaptureQueriesContext(connection) as before:
            self.report()
        known = len(before)
        for n in range(8):
            self.expense("1", self.center(f"3{n}", f"C{n}", parent=self.north))
        with self.assertNumQueries(known):
            self.report()


class AtOnceTests(ErpAtOnceTestCase):
    def test_two_changes_of_one_center(self):
        center = CostCenter.objects.create(company=self.company, code="1", name="Shops")
        path = f"{CENTERS}{center.pk}/"
        replies = self.at_once(("patch", path, {"name": "Shop"}), ("patch", path, {"is_active": False}), hold=[self.company])
        center.refresh_from_db()
        self.assertEqual(([reply.status_code for reply in replies], center.name, center.is_active), ([200, 200], "Shop", False))

    def test_the_last_two_centers_are_not_closed_together(self):
        account = Account.objects.get(company=self.company, code="5002")
        centers = [CostCenter.objects.create(company=self.company, code=code, name=code) for code in "12"]
        Account.objects.filter(pk=account.pk).update(requires_cost_center=True)
        shut = [("patch", f"{CENTERS}{center.pk}/", {"is_active": False}) for center in centers]
        self.assertEqual(sorted(reply.status_code for reply in self.at_once(*shut, hold=[self.company])), [200, 400])
        Account.objects.filter(pk=account.pk).update(requires_cost_center=False)
        last = CostCenter.objects.get(is_active=True)
        asks = ("patch", f"/api/accounting/accounts/{account.pk}/", {"requires_cost_center": True})
        for second in (("patch", f"{CENTERS}{last.pk}/", {"is_active": False}), ("delete", f"{CENTERS}{last.pk}/")):
            self.assertEqual(self.at_once(asks, second, hold=[self.company])[1].status_code, 400)
            Account.objects.filter(pk=account.pk).update(requires_cost_center=False)
