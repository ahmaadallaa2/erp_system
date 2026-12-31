"""Sales reps, their targets, collections, and profit from the cost of the sale (FEAT-004)."""

from decimal import Decimal
from unittest import mock

from django.db import connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounting.models import Account, Payment
from apps.core.models import AuditLog
from apps.core.models.company import Branch, Company
from apps.core.tests.erp import ErpTestCase
from apps.inventory.models import StockMovement, StockTransaction, Warehouse
from apps.partners.models import Partner
from apps.sales.models import SalesInvoice, SalesInvoiceItem, SalesRep, SalesTarget
from apps.users.roles import (
    ROLE_ACCOUNTANT,
    ROLE_AUDITOR,
    ROLE_BRANCH_MANAGER,
    ROLE_INVENTORY_MANAGER,
    ROLE_PURCHASE_USER,
    ROLE_SALES_MANAGER,
    ROLE_SALES_USER,
    has_erp_action_permission,
)

D = Decimal
REPS, TARGETS, PROFIT = "/api/sales/reps/", "/api/sales/targets/", "/api/sales/profit/"
INVOICES, PAYMENTS = "/api/sales/invoices/", "/api/accounting/payments/"
YEAR = {"start_date": "2026-01-01", "end_date": "2026-12-31"}


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-20")
class RepsCase(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.jeddah = Branch.objects.create(company=cls.company, name="Jeddah")
        cls.sami = SalesRep.objects.create(company=cls.company, name="Sami")
        cls.huda = SalesRep.objects.create(company=cls.company, name="Huda", branch=cls.jeddah)
        cls.seller = cls.person("seller", ROLE_SALES_USER)
        cls.head = cls.person("head", ROLE_SALES_MANAGER)
        cls.far = cls.person("far", ROLE_BRANCH_MANAGER, branch=cls.jeddah)
        cls.other = Company.objects.create(name="Other")
        cls.other_rep = SalesRep.objects.create(company=cls.other, name="Stranger")

    def send(self, method, path, body=None, status=200, by=None):
        reply = getattr(self.as_user(by or self.admin), method)(path, body, format="json")
        self.client.force_authenticate(self.admin)
        self.assertEqual(reply.status_code, status, getattr(reply, "data", ""))
        return getattr(reply, "data", None)

    def read(self, path, user=None, status=200, **params):
        reply = self.as_user(user or self.admin).get(path, params)
        self.client.force_authenticate(self.admin)
        self.assertEqual(reply.status_code, status, reply.data)
        return reply.data

    def give_back(self, invoice, quantity, date="2026-10-20", moved=True):
        body = {
            "kind": "sales", "invoice": str(invoice.pk), "date": date, "reason": "Broken",
            "warehouse": str(self.warehouse.pk) if moved else None,
            "lines": [{"item": str(invoice.items.first().pk), "quantity": quantity}],
        }  # fmt: skip
        document = self.send("post", "/api/returns/", body, 201)
        return self.send("post", f"/api/returns/{document['id']}/post/")


class RepOnDocumentsTests(RepsCase):
    def invoice(self, status=201, by=None, **fields):
        body = {"customer": str(self.customer.pk), "warehouse": str(self.warehouse.pk), "branch": str(self.branch.pk), **fields}
        return self.send("post", INVOICES, body, status, by)

    def usual(self, rep):
        self.send("patch", f"/api/partners/partners/{self.customer.pk}/", {"sales_rep": str(rep.pk)})
        self.customer.refresh_from_db()

    def test_a_new_invoice_takes_the_rep_of_its_customer(self):
        self.assertIsNone(self.invoice()["sales_rep"])
        self.usual(self.sami)
        self.assertEqual(self.invoice()["sales_rep_name"], "Sami")
        self.assertIsNone(self.invoice(sales_rep=None)["sales_rep"])

    def test_a_closed_rep_or_one_of_another_branch_is_not_the_usual_one(self):
        self.usual(self.huda)
        self.assertIsNone(self.invoice()["sales_rep"])
        self.usual(self.sami)
        SalesRep.objects.filter(pk=self.sami.pk).update(is_active=False)
        self.assertIsNone(self.invoice()["sales_rep"])

    def test_a_rep_that_does_not_fit_is_refused(self):
        self.assertIn("another branch", str(self.invoice(400, sales_rep=str(self.huda.pk))["sales_rep"]))
        self.assertIn("does not exist", str(self.invoice(400, sales_rep=str(self.other_rep.pk))["sales_rep"]))
        SalesRep.objects.filter(pk=self.sami.pk).update(is_active=False)
        self.assertIn("closed", str(self.invoice(400, sales_rep=str(self.sami.pk))["sales_rep"]))

    def test_an_old_document_keeps_a_rep_that_was_closed_later(self):
        invoice = self.invoice(sales_rep=str(self.sami.pk))
        SalesRep.objects.filter(pk=self.sami.pk).update(is_active=False)
        kept = self.send("patch", f"{INVOICES}{invoice['id']}/", {"sales_rep": str(self.sami.pk), "notes": "x"})
        self.assertEqual(kept["sales_rep_name"], "Sami")

    def test_the_invoices_of_one_rep(self):
        mine = self.invoice(sales_rep=str(self.sami.pk))
        self.invoice()
        found = self.read(INVOICES, sales_rep=str(self.sami.pk), page=1)["results"]
        self.assertEqual([row["id"] for row in found], [mine["id"]])
        self.read(INVOICES, sales_rep="x", status=400)

    def test_a_posted_invoice_does_not_change_its_rep(self):
        invoice = self.sale(sales_rep=self.sami)
        self.send("patch", f"{INVOICES}{invoice.pk}/", {"sales_rep": None}, 400)

    def test_a_receipt_has_a_rep_and_a_payment_to_a_supplier_has_none(self):
        self.usual(self.sami)
        cash = str(Account.objects.get(company=self.company, code="1002").pk)
        body = {"branch": str(self.branch.pk), "payment_method": "cash", "account": cash, "amount": "10"}
        receipt = {**body, "partner": str(self.customer.pk), "payment_type": "inbound"}
        self.assertEqual(self.send("post", PAYMENTS, receipt, 201)["sales_rep_name"], "Sami")
        payout = {**body, "partner": str(self.supplier.pk), "payment_type": "outbound"}
        self.assertIsNone(self.send("post", PAYMENTS, payout, 201)["sales_rep"])
        self.send("post", PAYMENTS, {**payout, "sales_rep": str(self.sami.pk)}, 400)

    def test_the_rep_goes_from_the_quotation_to_the_invoice_and_to_its_return(self):
        self.usual(self.sami)
        line = {"product": str(self.product.pk), "quantity": "2", "unit_price": "20"}
        body = {"kind": "sales", "partner": str(self.customer.pk), "branch": str(self.branch.pk), "date": "2026-10-01", "lines": [line]}
        order = self.send("post", "/api/orders/", body, 201)
        self.assertEqual(order["sales_rep_name"], "Sami")
        self.usual(self.huda)  # the customer changes hands: what was agreed stays with Sami
        self.send("post", f"/api/orders/{order['id']}/open/")
        made = self.send(
            "post", f"/api/orders/{order['id']}/invoice/",
            {"warehouse": str(self.warehouse.pk), "lines": [{"line": order["lines"][0]["id"], "quantity": "2"}]}, 201,
        )  # fmt: skip
        invoice = SalesInvoice.objects.get(pk=made["invoice"])
        self.assertEqual(invoice.sales_rep, self.sami)
        self.send("post", f"{INVOICES}{invoice.pk}/post/")
        returned = self.give_back(invoice, "1", date=str(invoice.date))
        self.assertEqual(returned["sales_rep_name"], "Sami")
        purchase = {**body, "kind": "purchases", "partner": str(self.supplier.pk), "sales_rep": str(self.sami.pk)}
        self.send("post", "/api/orders/", purchase, 400)

    def test_a_supplier_has_no_rep(self):
        self.send("patch", f"/api/partners/partners/{self.supplier.pk}/", {"sales_rep": str(self.sami.pk)}, 400)


class RepAndTargetApiTests(RepsCase):
    def test_who_reads_and_writes_reps(self):
        self.assertEqual([r["name"] for r in self.read(REPS)], ["Huda", "Sami"])
        self.assertEqual([r["name"] for r in self.read(REPS, user=self.seller, page=1)["results"]], ["Sami"])
        self.send("post", REPS, {"name": "New"}, 403, by=self.seller)
        self.read(REPS, user=self.person("buyer", ROLE_PURCHASE_USER), status=403)
        self.read(f"{REPS}{self.huda.pk}/", user=self.seller, status=404)
        self.read(f"{REPS}{self.other_rep.pk}/", status=404)

    def test_the_foreign_keys_belong_to_the_company(self):
        branch = Branch.objects.create(company=self.other, name="Far")
        self.assertIn("branch", self.send("post", REPS, {"name": "New", "branch": str(branch.pk)}, 400))
        self.assertIn("branch", self.send("post", REPS, {"name": "New", "branch": str(self.jeddah.pk)}, 400, by=self.head))
        stranger = Partner.objects.create(company=self.other, name="X", partner_type="customer")
        for party in ({"customer": str(stranger.pk)}, {"sales_rep": str(self.other_rep.pk)}):
            self.send("post", TARGETS, {"month": "2026-10-01", "amount": "5", **party}, 400)

    def test_names_and_users_are_used_once(self):
        self.assertIn("name", self.send("post", REPS, {"name": "Sami"}, 400))
        self.send("post", REPS, {"name": "One", "user": str(self.seller.pk)}, 201)
        self.assertIn("user", self.send("post", REPS, {"name": "Two", "user": str(self.seller.pk)}, 400))

    def test_a_rep_on_a_document_is_closed_and_not_deleted(self):
        self.sale(sales_rep=self.sami)
        self.assertIn("Close the rep", str(self.send("delete", f"{REPS}{self.sami.pk}/", status=400)))
        self.send("patch", f"{REPS}{self.sami.pk}/", {"is_active": False})
        self.send("delete", f"{REPS}{self.huda.pk}/", status=204)

    def test_a_user_without_a_branch_writes_nothing(self):
        lost = self.person("lost", ROLE_SALES_MANAGER)
        type(lost).objects.filter(pk=lost.pk).update(branch=None)
        lost.refresh_from_db()
        target = SalesTarget.objects.create(company=self.company, customer=self.customer, month="2026-10-01", amount=D("5"))
        body = {"month": "2026-11-01", "customer": str(self.customer.pk), "amount": "9"}
        for method, path, data in (
            ("get", REPS, None), ("post", REPS, {"name": "New"}), ("get", TARGETS, None), ("post", TARGETS, body),
            ("patch", f"{TARGETS}{target.pk}/", {"amount": "777"}), ("delete", f"{TARGETS}{target.pk}/", None),
        ):  # fmt: skip
            self.send(method, path, data, 403, by=lost)
        self.assertEqual([t.amount for t in SalesTarget.objects.all()], [D("5")])
        self.assertFalse(SalesRep.objects.filter(name="New").exists())

    def test_a_user_of_one_branch_writes_only_what_is_of_the_branch(self):
        """Sami sells for every branch. Moving or closing him here would take him away from the others."""
        shared = self.read(f"{REPS}{self.sami.pk}/", user=self.head)
        self.assertFalse(shared["can_edit"])
        self.send("patch", f"{REPS}{self.sami.pk}/", {"branch": str(self.branch.pk)}, 403, by=self.head)
        self.send("delete", f"{REPS}{self.sami.pk}/", None, 403, by=self.head)
        self.assertIn("branch", self.send("post", REPS, {"name": "Nora"}, 400, by=self.head))
        nora = self.send("post", REPS, {"name": "Nora", "branch": str(self.branch.pk)}, 201, by=self.head)
        self.assertTrue(nora["can_edit"])
        self.assertIn("branch", self.send("patch", f"{REPS}{nora['id']}/", {"branch": None}, 400, by=self.head))
        target = {"month": "2026-10-01", "amount": "9"}
        self.assertIn("customer", self.send("post", TARGETS, {**target, "customer": str(self.customer.pk)}, 400, by=self.head))
        self.assertIn("sales_rep", self.send("post", TARGETS, {**target, "sales_rep": str(self.sami.pk)}, 400, by=self.head))
        made = self.send("post", TARGETS, {**target, "sales_rep": nora["id"]}, 201, by=self.head)
        self.send("patch", f"{TARGETS}{made['id']}/", {"amount": "10"}, by=self.head)

    def test_a_deleted_rep_or_target_is_in_the_log(self):
        target = SalesTarget.objects.create(company=self.company, sales_rep=self.sami, month="2026-10-01", amount=D("5"))
        for path, pk in ((TARGETS, target.pk), (REPS, self.sami.pk)):
            self.send("delete", f"{path}{pk}/", None, 204)
            self.assertTrue(AuditLog.objects.filter(object_id=str(pk), action="delete").exists())
        target = SalesTarget.objects.create(company=self.company, sales_rep=self.huda, month="2026-10-01", amount=D("5"))
        self.send("delete", f"{REPS}{self.huda.pk}/", None, 204)
        self.assertTrue(AuditLog.objects.filter(object_id=str(target.pk), action="delete").exists())

    def test_the_rep_of_a_customer_is_one_the_user_sees(self):
        path = f"/api/partners/partners/{self.customer.pk}/"
        self.assertIn("another branch", str(self.send("patch", path, {"sales_rep": str(self.huda.pk)}, 400, by=self.seller)))
        self.send("patch", path, {"sales_rep": str(self.huda.pk)})
        self.send("patch", path, {"sales_rep": str(self.huda.pk), "phone": "0500000000"}, by=self.seller)

    def test_a_tiny_target_and_a_search_that_no_text_can_hold(self):
        self.sale((self.product, "1", "90000000"))
        SalesTarget.objects.create(company=self.company, customer=self.customer, month="2026-10-01", amount=D("0.01"))
        self.assertEqual(self.read(TARGETS)["results"][0]["amount_percent"], "900000000000.0")
        self.read(REPS, search="\0")

    def test_a_target_and_what_was_achieved(self):
        target = self.send("post", TARGETS, {"month": "2026-10-15", "sales_rep": str(self.sami.pk), "amount": "200", "invoice_count": 4}, 201)
        self.assertEqual((target["month"], target["achieved_amount"], target["achieved_count"]), ("2026-10-01", "0.00", 0))
        sold = self.sale((self.product, "4", "20"), sales_rep=self.sami)
        self.sale((self.product, "1", "20"), sales_rep=self.sami, date="2026-10-31")
        self.sale((self.product, "1", "20"), sales_rep=self.sami, date="2026-11-01")
        self.sale((self.product, "1", "20"), sales_rep=self.sami, post=False)
        self.sale((self.product, "1", "20"))
        self.give_back(sold, "1")
        row = self.read(TARGETS, month="2026-10-01")["results"][0]
        self.assertEqual(
            (row["achieved_amount"], row["achieved_count"], row["amount_percent"], row["count_percent"]), ("80.00", 2, "40.0", "50.0")
        )

    def test_a_target_of_a_customer_and_its_rules(self):
        body = {"month": "2026-10-01", "customer": str(self.customer.pk), "amount": "100"}
        self.send("post", TARGETS, body, 201)
        self.sale((self.product, "5", "20"))
        self.assertEqual(self.read(TARGETS, of="customer")["results"][0]["amount_percent"], "100.0")
        self.assertIn("month", self.send("post", TARGETS, body, 400))
        self.send("post", TARGETS, {**body, "sales_rep": str(self.sami.pk)}, 400)
        self.send("post", TARGETS, {"month": "2026-10-01", "customer": str(self.supplier.pk), "amount": "1"}, 400)
        self.send("post", TARGETS, {"month": "2026-12-01", "customer": str(self.customer.pk)}, 400)
        self.read(TARGETS, user=self.seller, status=403)
        # A user of another branch sees the target, and only what their own branch sold.
        self.assertEqual(self.read(TARGETS, user=self.far)["results"][0]["achieved_amount"], "0.00")

    def test_the_list_asks_the_same_number_of_queries_for_more_targets(self):
        for month in range(1, 4):
            SalesTarget.objects.create(company=self.company, sales_rep=self.sami, month=f"2026-0{month}-01", amount=1)
        with CaptureQueriesContext(connection) as few:
            self.client.get(TARGETS)
        for month in range(4, 10):
            SalesTarget.objects.create(company=self.company, sales_rep=self.sami, month=f"2026-0{month}-01", amount=1)
        with self.assertNumQueries(len(few)):
            self.client.get(TARGETS)

    def test_collections_by_rep(self):
        cash = Account.objects.get(company=self.company, code="1002")

        def pay(amount, rep, kind="inbound", **fields):
            payment = Payment.objects.create(
                company=self.company, branch=self.branch, partner=self.customer, payment_type=kind, payment_method="cash",
                account=cash, amount=D(amount), date="2026-10-12", sales_rep=rep, **fields,
            )  # fmt: skip
            self.send("post", f"{PAYMENTS}{payment.pk}/post/")

        pay("100", self.sami)
        pay("40", self.sami)
        pay("30", None)
        pay("15", self.sami, "outbound", is_refund=True)
        found = self.read("/api/sales/collections/", **YEAR)
        rows = {row["name"]: (row["receipt_count"], row["received"], row["refunded"], row["net"]) for row in found["rows"]}
        self.assertEqual(rows, {"Sami": (2, "140.00", "15.00", "125.00"), "": (1, "30.00", "0.00", "30.00")})
        self.assertEqual(found["totals"]["net"], "155.00")
        self.assertEqual(self.read("/api/sales/collections/", user=self.far, **YEAR)["rows"], [])
        self.read("/api/sales/collections/", user=self.seller, status=403)


class ProfitTests(RepsCase):
    def profit(self, by="product", user=None, **params):
        return self.read(PROFIT, user=user, **{**YEAR, "by": by, **params})

    def agrees(self, **params):
        """The report and the ledger, with what explains the difference."""
        ledger = self.profit(**params)["ledger"]
        for name in ("sales", "cost"):
            self.assertEqual(ledger[name]["difference"], "0.00", ledger)
        return ledger

    def test_the_cost_is_that_of_the_sale_and_not_of_today(self):
        self.sale((self.product, "2", "20"))  # at 10
        self.purchase((self.product, "100", "40"))  # the average goes up
        self.sale((self.product, "1", "20"))
        row = self.profit()["results"][0]
        self.product.refresh_from_db()
        dear = self.product.average_cost
        self.assertGreater(dear, D("10"))
        self.assertEqual(D(row["cost"]), D("20") + dear)
        self.assertEqual(D(row["profit"]), D("60") - D("20") - dear)
        self.agrees()

    def test_every_grouping_adds_up_to_the_same_totals(self):
        valve = self.new_product("Valve", stock="50", cost="7.77")
        service = self.new_product("Repair", kind="service")
        self.client.patch("/api/company/", {"vat_registered": True}, format="json")
        self.company.refresh_from_db()
        first = self.sale((self.product, "3", "19.99"), (valve, "2.5", "11.11"), (service, "1", "100"), sales_rep=self.sami, discount_amount=D("7"))
        self.sale((valve, "1.35", "12"), date="2026-11-03")
        self.give_back(first, "1")
        for by in ("invoice", "product", "category", "customer", "rep", "branch", "month"):
            with self.subTest(by=by):
                page = self.profit(by)
                for name in ("sales", "cost", "profit", "sales_without_cost"):
                    self.assertEqual(sum(D(row[name]) for row in page["results"]), D(page["totals"][name]), name)
        self.assertEqual([row["id"] for row in self.profit("month")["results"]], ["2026-11-01", "2026-10-01"])
        self.assertEqual({row["name"] for row in self.profit("rep")["results"]}, {"Sami", ""})
        self.agrees()

    def test_a_service_and_goods_without_a_cost_are_apart(self):
        free = self.new_product("Sample", stock="5", cost="0")
        service = self.new_product("Repair", kind="service")
        self.sale((self.product, "1", "20"), (free, "1", "50"), (service, "1", "100"))
        totals = self.profit()["totals"]
        self.assertEqual(
            [totals[name] for name in ("sales", "sales_with_cost", "sales_without_cost", "cost", "profit", "margin")],
            ["170.00", "20.00", "150.00", "10.00", "10.00", "50.0"],
        )
        row = next(row for row in self.profit()["results"] if row["name"] == "Sample")
        self.assertIsNone(row["margin"])
        names = {problem: [line["product_name"] for line in self.lines(problem)] for problem in ("no_cost", "service")}
        self.assertEqual(names, {"no_cost": ["Sample"], "service": ["Repair"]})
        self.agrees()

    def lines(self, problem, **params):
        return self.read(f"{PROFIT}lines/", **{**YEAR, "problem": problem, **params})["results"]

    def test_a_product_that_became_a_service_keeps_the_cost_of_its_sales(self):
        invoice = self.sale((self.product, "2", "20"))
        self.give_back(invoice, "1")
        before = self.read(PROFIT, **YEAR)
        type(self.product).objects.filter(pk=self.product.pk).update(product_type="service")
        after = self.read(PROFIT, **YEAR)
        self.assertEqual(after["totals"], before["totals"])
        self.assertEqual(after["ledger"]["cost"]["difference"], "0.00")

    def test_a_warehouse_that_moved_to_another_branch(self):
        """Then two invoices have the same number, warehouse and day, and each keeps its own cost."""
        first = self.sale((self.product, "2", "20"))
        type(self.warehouse).objects.filter(pk=self.warehouse.pk).update(branch=self.jeddah)
        near = self.person("near", ROLE_BRANCH_MANAGER)
        self.assertEqual(self.read(PROFIT, user=near, **YEAR)["totals"]["cost"], "20.00")
        type(self.product).objects.filter(pk=self.product.pk).update(average_cost=D("15"))
        second = SalesInvoice.objects.create(
            company=self.company, branch=self.jeddah, warehouse=self.warehouse, customer=self.customer, date=first.date
        )
        SalesInvoiceItem.objects.create(invoice=second, product=self.product, quantity=D("2"), unit_price=D("20"))
        self.assertEqual(second.invoice_number, first.invoice_number)
        self._posted(second, "sales", True)
        rows = {row["id"]: row["cost"] for row in self.read(PROFIT, by="invoice", **YEAR)["results"]}
        self.assertEqual(rows, {str(first.pk): "20.00", str(second.pk): "30.00"})

    def test_lines_at_or_below_cost(self):
        self.sale((self.product, "2", "10"))
        self.sale((self.product, "1", "11"), discount_amount=D("2"))
        self.sale((self.product, "1", "11"))
        found = [(line["unit_price"], line["profit"]) for line in self.lines("below_cost", ordering="profit")]
        self.assertEqual(found, [("9.00", "-1.00"), ("10.00", "0.00")])

    def test_goods_that_did_not_come_back_keep_their_cost(self):
        invoice = self.sale((self.product, "4", "20"))
        self.give_back(invoice, "1")
        self.give_back(invoice, "1", moved=False)
        totals = self.profit()["totals"]
        self.assertEqual((totals["sales"], totals["cost"]), ("40.00", "30.00"))
        self.agrees()

    def test_the_ledger_of_a_month_with_returns_and_cancellations_of_other_months(self):
        july, august = {"start_date": "2026-07-01", "end_date": "2026-07-31"}, {"start_date": "2026-08-01", "end_date": "2026-08-31"}
        kept, cancelled = self.sale(date="2026-07-10"), self.sale(date="2026-07-11")
        self.give_back(kept, "1", date="2026-08-05")
        moment = timezone.make_aware(timezone.datetime(2026, 8, 20))
        with mock.patch("django.utils.timezone.now", return_value=moment):
            self.send("post", f"{INVOICES}{cancelled.pk}/cancel/")
        for days in (july, august):
            page = self.read(PROFIT, **days)
            with self.subTest(**days):
                for name in ("sales", "cost"):
                    self.assertEqual(page["ledger"][name]["difference"], "0.00", page["ledger"])
        self.assertEqual(self.read(PROFIT, **july)["totals"]["sales"], "20.00")
        self.assertEqual(self.read(PROFIT, **july)["ledger"]["sales"]["ledger"], "80.00")

    def test_an_entry_by_hand_is_named_and_not_hidden(self):
        self.sale()
        accounts = {a.code: str(a.pk) for a in Account.objects.filter(company=self.company)}
        items = [{"account": accounts["5001"], "debit": "3", "credit": "0"}, {"account": accounts["1004"], "debit": "0", "credit": "3"}]
        entry = self.send("post", "/api/accounting/journal-entries/", {"date": "2026-10-10", "description": "x", "items": items}, 201)
        self.send("post", f"/api/accounting/journal-entries/{entry['id']}/post/")
        self.assertEqual(self.agrees()["cost"]["other_entries"], "3.00")

    def test_an_issue_of_a_person_with_the_number_of_an_invoice_is_not_its_cost(self):
        invoice = self.sale()
        fake = StockTransaction.objects.create(
            company=self.company, transaction_type="OUT", source_warehouse=self.warehouse, date=invoice.date,
            reference=invoice.invoice_number, notes="Mine",
        )  # fmt: skip
        StockMovement.objects.create(transaction=fake, product=self.product, quantity=1, unit_cost=D("99"))
        self.send("post", f"/api/inventory/stock-transactions/{fake.pk}/post/")
        self.assertEqual(self.profit()["totals"]["cost"], "20.00")

    def test_the_same_invoice_number_in_another_branch_has_its_own_cost(self):
        self.sale()
        warehouse = Warehouse.objects.create(company=self.company, branch=self.jeddah, name="Jeddah")
        self.product.stock_balances.create(company=self.company, warehouse=warehouse, quantity=D("9"))
        type(self.product).objects.filter(pk=self.product.pk).update(average_cost=D("12"))
        far = SalesInvoice.objects.create(
            company=self.company, branch=self.jeddah, warehouse=warehouse, customer=self.customer, date="2026-10-10"
        )
        far.items.create(product=self.product, quantity=D("1"), unit_price=D("20"))
        self.send("post", f"{INVOICES}{far.pk}/post/")
        self.assertEqual(far.invoice_number, SalesInvoice.objects.exclude(pk=far.pk).get().invoice_number)
        rows = {row["name"]: row["cost"] for row in self.profit("branch")["results"]}
        self.assertEqual(rows, {"Riyadh": "20.00", "Jeddah": "12.00"})
        # A branch manager sees the branch, and its ledger agrees too.
        page = self.profit("branch", user=self.far)
        self.assertEqual([row["name"] for row in page["results"]], ["Jeddah"])
        self.assertEqual(page["ledger"]["cost"], {"report": "12.00", "ledger": "12.00", "other_days": "0.00", "other_entries": "0.00", "difference": "0.00"})
        self.read(PROFIT, user=self.far, status=403, branch=str(self.branch.pk))

    def test_filters_search_and_pages(self):
        valve = self.new_product("Valve", stock="50", cost="7")
        self.sale((self.product, "1", "20"), (valve, "1", "20"), sales_rep=self.sami)
        self.assertEqual([row["name"] for row in self.profit(search="valv")["results"]], ["Valve"])
        self.assertEqual([row["name"] for row in self.profit(ordering="profit")["results"]], ["Pump", "Valve"])
        page = self.profit(page_size=1, page=2)
        self.assertEqual((page["count"], len(page["results"]), page["totals"]["cost"]), (2, 1, "17.00"))
        self.assertIsNone(self.profit(product=str(valve.pk))["ledger"])
        self.assertEqual(self.profit(sales_rep=str(self.sami.pk))["totals"]["cost"], "17.00")
        self.assertEqual(self.profit(customer=str(self.supplier.pk))["count"], 0)
        self.read(PROFIT, status=400, ordering="secret", **YEAR)

    def test_another_company_sees_nothing(self):
        self.sale()
        user = self.person("elsewhere", ROLE_AUDITOR)
        type(user).objects.filter(pk=user.pk).update(company=self.other, branch=None)
        user = type(user).objects.get(pk=user.pk)
        page = self.profit(user=user)
        self.assertEqual((page["count"], page["totals"]["sales"], page["ledger"]["sales"]["ledger"]), (0, "0.00", "0.00"))


class CostIsPrivateTests(RepsCase):
    def test_a_sales_user_gets_no_cost_in_any_reply(self):
        self.product.cost_price = D("9.87")
        self.product.save()
        invoice = self.sale()
        for path in (
            "/api/inventory/products/", f"/api/inventory/products/{self.product.pk}/", "/api/inventory/reports/warehouse-balances/",
            "/api/dashboard/inventory/", "/api/dashboard/overview/", "/api/dashboard/", "/api/dashboard/sales/", f"{INVOICES}{invoice.pk}/",
            "/api/inventory/stock-balances/",
        ):  # fmt: skip
            with self.subTest(path=path):
                self._no_cost(self.read(path, user=self.seller))
        for path in (PROFIT, f"{PROFIT}lines/", "/api/inventory/stock-transactions/", "/api/inventory/reports/product-movements/"):
            self.read(path, user=self.seller, status=403)

    def _no_cost(self, data, name=""):
        if isinstance(data, dict):
            for key, value in data.items():
                if key in ("cost_price", "average_cost", "estimated_value", "value") and not isinstance(value, dict):
                    if key != "value" or name in ("", "inventory", "not_sold", "products"):
                        self.assertIsNone(value, f"{name}.{key}")
                self._no_cost(value, key)
        elif isinstance(data, list):
            for row in data:
                self._no_cost(row, name)

    def test_who_may_see_cost_still_does(self):
        for role in (ROLE_SALES_MANAGER, ROLE_INVENTORY_MANAGER, ROLE_PURCHASE_USER):
            user = self.person(role, role)
            row = self.read(f"/api/inventory/products/{self.product.pk}/", user=user)
            self.assertEqual(row["average_cost"], "10.00")
        self.assertEqual(self.read("/api/dashboard/inventory/")["value"], "1000.00")

    def test_the_permissions(self):
        allowed = {role: has_erp_action_permission(self.person(f"p{role}", role), "sales.profit.view") for role in (ROLE_ACCOUNTANT, ROLE_SALES_USER, ROLE_INVENTORY_MANAGER)}
        self.assertEqual(allowed, {ROLE_ACCOUNTANT: True, ROLE_SALES_USER: False, ROLE_INVENTORY_MANAGER: False})
