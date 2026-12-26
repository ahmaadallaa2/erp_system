from decimal import Decimal

from apps.accounting.models import Account
from apps.core.models import FiscalYear
from apps.core.tests.erp import ErpTestCase
from apps.inventory.models import StockMovement, StockTransaction, Warehouse
from apps.users.roles import ROLE_INVENTORY_MANAGER, ROLE_INVENTORY_USER, ROLE_SALES_USER

DOCUMENTS = "/api/inventory/stock-transactions/"
COUNTS = "/api/inventory/stock-counts/"
D = Decimal


class StockDocumentTests(ErpTestCase):
    def document(self, kind, quantity="5", cost="0", reason="", post=True, **fields):
        document = StockTransaction.objects.create(
            company=self.company, transaction_type=kind, source_warehouse=self.warehouse, reason=reason, **fields
        )
        StockMovement.objects.create(
            transaction=document, product=self.product, quantity=D(quantity), unit_cost=D(cost)
        )
        if post:
            reply = self.client.post(f"{DOCUMENTS}{document.pk}/post/")
            self.assertEqual(reply.status_code, 200, reply.data)
        document.refresh_from_db()
        return document

    def cancel(self, document, code=201):
        reply = self.client.post(f"{DOCUMENTS}{document.pk}/cancel/", {"reason": "Mistake"}, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def turn_entries_on(self):
        self.company.post_stock_entries = True
        self.company.save()

    def test_no_entry_until_the_company_turns_it_on(self):
        self.assertIsNone(self.document("IN", cost="12").journal_entry)

    def test_entries(self):
        self.turn_entries_on()
        opening = self.document("IN", "10", "12", "opening")
        self.assertEqual(self.entry(opening.journal_entry), {"1004": "120.00", "3001": "-120.00"})
        self.product.refresh_from_db()
        average = self.product.average_cost  # (100 x 10 + 10 x 12) / 110
        self.assertEqual(average, D("10.18"))
        damaged = self.document("OUT", "2", reason="damage")
        differences = Account.objects.get(company=self.company, system_role="stock_differences")
        self.assertEqual(self.entry(damaged.journal_entry), {"1004": "-20.36", differences.code: "20.36"})
        source = self.client.get(f"/api/accounting/journal-entries/{damaged.journal_entry_id}/").data["source"]
        self.assertEqual(source, {"type": "stock_transaction", "id": str(damaged.pk)})

    def test_the_account_gets_a_free_code(self):
        Account.objects.create(
            company=self.company, code="5004", name="Rent", account_type="expense", normal_balance="debit"
        )
        self.turn_entries_on()
        self.document("OUT", "1", reason="damage")
        self.assertEqual(Account.objects.get(company=self.company, system_role="stock_differences").code, "5005")

    def test_cancelling_brings_stock_and_books_back(self):
        self.turn_entries_on()
        damaged = self.document("OUT", "4", reason="damage")
        self.assertEqual(self.stock_of(), D("96"))
        reversal = self.cancel(damaged)
        self.assertEqual((reversal["transaction_type"], reversal["status"]), ("IN", "posted"))
        self.assertEqual(self.stock_of(), D("100"))
        self.assertEqual(Account.objects.get(company=self.company, code="1004").current_balance, D("0"))
        read = self.client.get(f"{DOCUMENTS}{damaged.pk}/").data
        self.assertEqual((read["reversed_by"], read["can_cancel"]), (reversal["id"], False))
        self.cancel(damaged, 400)

    def test_a_transfer_goes_back(self):
        other = Warehouse.objects.create(company=self.company, branch=self.branch, name="Shop")
        moved = self.document("TRANSFER", "30", destination_warehouse=other)
        self.cancel(moved)
        self.assertEqual((self.stock_of(), self.stock_of(warehouse=other)), (D("100"), D("0")))

    def test_what_is_gone_cannot_be_taken_back(self):
        received = self.document("IN", "5", "10")
        self.sale((self.product, "104", "20"))
        self.assertIn("Insufficient stock", str(self.cancel(received, 400)))

    def test_the_stock_of_an_invoice_is_cancelled_with_the_invoice(self):
        invoice = self.sale()
        document = StockTransaction.objects.get(reference=invoice.invoice_number)
        self.assertFalse(self.client.get(f"{DOCUMENTS}{document.pk}/").data["can_cancel"])
        self.assertIn("invoice", str(self.cancel(document, 400)))

    def test_a_reason_must_fit(self):
        body = {"transaction_type": "OUT", "source_warehouse": str(self.warehouse.pk), "reason": "opening"}
        self.assertEqual(self.client.post(DOCUMENTS, body, format="json").status_code, 400)


class StockCountTests(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.valve = cls.new_product("Valve", stock="20", cost="5")
        cls.counter = cls.person("counter", ROLE_INVENTORY_USER)
        cls.manager = cls.person("manager", ROLE_INVENTORY_MANAGER)

    def begin(self, **fields):
        body = {"warehouse": str(self.warehouse.pk), "date": "2026-10-10", **fields}
        reply = self.client.post(COUNTS, body, format="json")
        self.assertEqual(reply.status_code, 201, reply.data)
        return reply.data

    def record(self, count, code=200, **quantities):
        lines = [{"product": str(getattr(self, name).pk), "counted": q} for name, q in quantities.items()]
        reply = self.client.put(f"{COUNTS}{count['id']}/lines/", {"lines": lines}, format="json")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def post(self, count, code=200):
        reply = self.client.post(f"{COUNTS}{count['id']}/post/")
        self.assertEqual(reply.status_code, code, reply.data)
        return reply.data

    def test_the_balances_become_what_was_counted(self):
        self.company.post_stock_entries = True
        self.company.save()
        count = self.begin()
        self.assertEqual({line["product_name"]: line["expected"] for line in count["lines"]}, {"Pump": "100.00", "Valve": "20.00"})
        saved = self.record(count, product="97", valve="23")
        self.assertEqual((saved["summary"]["under_value"], saved["summary"]["over_value"]), ("30.00", "15.00"))
        posted = self.post(count)
        self.assertEqual((self.stock_of(), self.stock_of(self.valve)), (D("97"), D("23")))
        issue = StockTransaction.objects.get(pk=posted["issue"])
        self.assertEqual((issue.reference, issue.reason), ("CNT-00001", "shortage"))
        self.assertEqual(self.entry(issue.journal_entry)["1004"], "-30.00")
        self.valve.refresh_from_db()
        self.assertEqual(self.valve.average_cost, D("5"))
        self.post(count, 409)
        reply = self.client.post(f"{DOCUMENTS}{issue.pk}/cancel/", {}, format="json")
        self.assertIn("stock count", str(reply.data))

    def test_sales_during_the_count_are_kept(self):
        count = self.begin()
        self.sale((self.product, "10", "20"))  # after the shelf was counted
        self.record(count, product="98")
        self.post(count)
        self.assertEqual(self.stock_of(), D("88"))

    def test_what_was_not_counted_stays(self):
        count = self.begin()
        self.record(count, product="100")
        posted = self.post(count)
        self.assertEqual((posted["receipt"], posted["issue"]), (None, None))
        self.assertEqual(self.stock_of(self.valve), D("20"))

    def test_a_product_that_was_not_on_the_list(self):
        self.lost = self.new_product("Lost")
        count = self.begin()
        self.assertEqual(len(count["lines"]), 2)
        self.record(count, lost="3")
        self.post(count)
        self.assertEqual(self.stock_of(self.lost), D("3"))

    def test_the_counter_does_not_see_the_balance(self):
        self.as_user(self.counter)
        count = self.begin()
        self.assertEqual(count["created_by_name"], "Counter")
        self.assertEqual([line["expected"] for line in count["lines"]], [None, None])
        saved = self.record(count, product="90")
        self.assertEqual((saved["lines"][0]["difference"], saved["summary"]), (None, None))
        self.post(count, 403)
        self.as_user(self.manager)
        self.assertEqual(self.post(count)["status"], "posted")

    def test_an_empty_count_and_a_closed_period(self):
        count = self.begin()
        self.post(count, 400)
        self.record(count, product="90")
        FiscalYear.objects.create(
            company=self.company, name="2026", start_date="2026-01-01", end_date="2026-12-31", is_closed=True
        )
        self.assertIn("closed until", str(self.post(count, 400)))
        self.assertEqual(self.client.delete(f"{COUNTS}{count['id']}/").status_code, 204)

    def test_a_sales_user_has_no_counts(self):
        self.as_user(self.person("rep", ROLE_SALES_USER))
        self.assertEqual(self.client.get(COUNTS).status_code, 403)
