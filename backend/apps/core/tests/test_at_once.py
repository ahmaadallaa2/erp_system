"""Two requests at the same moment, on real connections (ENG-01). A document is posted, cancelled or changed once."""

from datetime import date
from decimal import Decimal
from threading import Thread
from unittest import mock
from uuid import UUID

from django.db import connection
from django.test import override_settings

from apps.accounting.models import Account, Expense, JournalEntry, Payment
from apps.accounting.services.accounting_service import AccountingService
from apps.accounting.services.entries import Line, journal, write_entry
from apps.accounting.services.payment_allocation_service import PaymentAllocationService
from apps.core.models import Sequence
from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.inventory.models import StockBalance, StockCount, StockMovement, StockTransaction, TransferRequest, Warehouse
from apps.inventory.services.stock_service import StockService
from apps.owners.models import Movement, Owner
from apps.partners.models import Partner
from apps.payroll.models import PayrollRun

D = Decimal
SALES = "/api/sales/invoices/"
PURCHASES = "/api/purchases/invoices/"
PAYMENTS = "/api/accounting/payments/"
STOCK = "/api/inventory/stock-transactions/"


@override_settings(ANALYTICS_FIXED_TODAY="2026-11-20")
class AtOnceCase(ErpAtOnceTestCase):
    def setUp(self):
        super().setUp()
        self.accounts = {account.code: account for account in Account.objects.filter(company=self.company)}
        self.service = self.new_product("Repair", kind="service")
        # The first document of a journal makes the journal and its counter, and a second one waits for that. Without
        # this, two requests would wait for each other here and never show the fault.
        for code, kind in (("SAL", "sale"), ("PUR", "purchase"), ("CSH", "cash"), ("GEN", "general")):
            AccountingService._get_or_create_journal(self.company, code, code, kind)
            Sequence.next_number(f"journal_{self.company.pk}_{code}", prefix=f"{code}-", padding=4)
        self.fund()

    def fund(self, amount="5000"):
        cash, capital = self.accounts["1002"], self.accounts["3001"]
        write_entry(
            company=self.company, branch=None, journal=journal(self.company, "GEN"), date=date(2026, 1, 1), reference="",
            notes="Start", lines=[Line(cash, D(amount), "Start"), Line(capital, -D(amount), "Start")],
        )  # fmt: skip

    def payment(self, amount="50", kind="inbound", post=False, **fields):
        partner = self.customer if kind == "inbound" else self.supplier
        fields = {"partner": partner, "account": self.accounts["1002"], "date": "2026-10-12", **fields}
        payment = Payment.objects.create(
            company=self.company, branch=self.branch, payment_type=kind, payment_method="cash", amount=D(amount), **fields
        )
        if post:
            reply = self.client.post(f"{PAYMENTS}{payment.pk}/post/")
            assert reply.status_code == 200, reply.data
            payment.refresh_from_db()
        return payment

    def stock_document(self, kind="IN", quantity="5", cost="10", product=None, warehouse=None):
        document = StockTransaction.objects.create(
            company=self.company, transaction_type=kind, source_warehouse=warehouse or self.warehouse, date="2026-10-12"
        )
        StockMovement.objects.create(
            transaction=document, product=product or self.product, quantity=D(quantity), unit_cost=D(cost)
        )
        return document

    def expense(self):
        return Expense.objects.create(
            company=self.company, branch=self.branch, account=self.accounts["5002"], paid_from=self.accounts["1002"],
            amount=D("70"), date="2026-10-12",
        )  # fmt: skip

    def owner_movement(self, kind="withdrawal"):
        owner = Owner.objects.create(company=self.company, name="Ali", agreed_capital=D("6000"), opening_capital=D("6000"))
        body = {
            "owner": str(owner.pk), "kind": kind, "amount": "100", "date": "2026-10-02",
            "account": str(self.accounts["1002"].pk),
        }  # fmt: skip
        reply = self.client.post("/api/owners/movements/", body, format="json")
        assert reply.status_code == 201, reply.data
        return Movement.objects.get(pk=reply.data["id"])

    def entries(self, reference):
        return JournalEntry.objects.filter(company=self.company, reference=reference).count()


class SameDocumentTwiceTests(AtOnceCase):
    def test_post_a_payment(self):
        payment = self.payment()
        self.twice(f"{PAYMENTS}{payment.pk}/post/", hold=payment)
        self.assertEqual(self.entries(payment.voucher_number), 1)
        self.assertEqual(self.customer.owes, D("-50"))

    def test_cancel_a_payment(self):
        payment = self.payment(post=True)
        self.twice(f"{PAYMENTS}{payment.pk}/cancel/", hold=payment)
        self.assertEqual(self.entries(f"REV-{payment.voucher_number}"), 1)
        self.assertEqual(self.customer.owes, D("0"))

    def test_post_a_sale_of_services(self):
        invoice = self.sale((self.service, "1", "100"), post=False)
        self.twice(f"{SALES}{invoice.pk}/post/", hold=invoice)
        self.assertEqual(self.entries(invoice.invoice_number), 1)

    def test_post_a_sale_of_goods(self):
        invoice = self.sale(post=False)
        self.twice(f"{SALES}{invoice.pk}/post/", hold=invoice)
        self.assertEqual((self.entries(invoice.invoice_number), self.stock_of()), (1, D("98")))

    def test_cancel_a_sale(self):
        for lines in ([(self.service, "1", "100")], [(self.product, "2", "20")]):
            invoice = self.sale(*lines)
            self.twice(f"{SALES}{invoice.pk}/cancel/", hold=invoice)
            self.assertEqual((self.entries(f"REV-{invoice.invoice_number}"), self.stock_of()), (1, D("100")))

    def test_post_and_cancel_a_purchase(self):
        invoice = self.purchase(post=False)
        self.twice(f"{PURCHASES}{invoice.pk}/post/", hold=invoice)
        self.assertEqual((self.entries(invoice.invoice_number), self.stock_of()), (1, D("110")))
        self.twice(f"{PURCHASES}{invoice.pk}/cancel/", hold=invoice)
        self.assertEqual((self.entries(f"REV-{invoice.invoice_number}"), self.stock_of()), (1, D("100")))

    def test_post_and_cancel_an_expense(self):
        expense = self.expense()
        self.twice(f"/api/accounting/expenses/{expense.pk}/post/", hold=expense)
        self.assertEqual(self.entries(expense.number), 1)
        self.twice(f"/api/accounting/expenses/{expense.pk}/cancel/", hold=expense)
        self.assertEqual(self.entries(f"REV-{expense.number}"), 1)

    def test_post_and_cancel_a_stock_document(self):
        document = self.stock_document()
        self.twice(f"{STOCK}{document.pk}/post/", hold=document)
        self.assertEqual(self.stock_of(), D("105"))
        self.twice(f"{STOCK}{document.pk}/cancel/", hold=document)
        self.assertEqual(self.stock_of(), D("100"))

    def test_post_and_reverse_a_manual_entry(self):
        items = [("1002", "10", "0"), ("3001", "0", "10")]
        body = {
            "date": "2026-10-01", "description": "Capital",
            "items": [{"account": str(self.accounts[a].pk), "debit": d, "credit": c} for a, d, c in items],
        }  # fmt: skip
        entry = JournalEntry.objects.get(
            pk=self.client.post("/api/accounting/journal-entries/", body, format="json").data["id"]
        )
        self.twice(f"/api/accounting/journal-entries/{entry.pk}/post/", hold=entry)
        self.twice(f"/api/accounting/journal-entries/{entry.pk}/reverse/", hold=entry)
        self.assertEqual(JournalEntry.objects.filter(reversal_of=entry).count(), 1)

    def test_post_a_return(self):
        invoice = self.sale()
        body = {
            "kind": "sales", "invoice": str(invoice.pk), "date": "2026-11-02", "reason": "Broken",
            "warehouse": str(self.warehouse.pk), "lines": [{"item": str(invoice.items.get().pk), "quantity": "1"}],
        }  # fmt: skip
        document = self.client.post("/api/returns/", body, format="json").data
        self.twice(f"/api/returns/{document['id']}/post/", hold=invoice)
        self.assertEqual((self.entries(document["number"]), self.stock_of()), (1, D("99")))

    def test_post_a_stock_count(self):
        body = {"warehouse": str(self.warehouse.pk), "date": "2026-10-12"}
        count = StockCount.objects.get(
            pk=self.client.post("/api/inventory/stock-counts/", body, format="json").data["id"]
        )
        lines = {"lines": [{"product": str(self.product.pk), "counted": "97"}]}
        self.client.put(f"/api/inventory/stock-counts/{count.pk}/lines/", lines, format="json")
        self.twice(f"/api/inventory/stock-counts/{count.pk}/post/", hold=count)
        self.assertEqual(self.stock_of(), D("97"))

    def test_approve_a_transfer_request(self):
        other = Warehouse.objects.create(company=self.company, branch=self.branch, name="Second")
        request = TransferRequest.objects.create(
            company=self.company, source_warehouse=self.warehouse, destination_warehouse=other,
            requested_by=self.person("rep"),
        )  # fmt: skip
        request.lines.create(product=self.product, quantity=D("4"), position=1)
        self.twice(f"/api/inventory/transfer-requests/{request.pk}/approve/", hold=request)
        self.assertEqual((self.stock_of(), self.stock_of(warehouse=other)), (D("96"), D("4")))

    def test_approve_and_cancel_a_movement_of_an_owner(self):
        movement = self.owner_movement()
        self.twice(f"/api/owners/movements/{movement.pk}/approve/", hold=movement)
        self.twice(f"/api/owners/movements/{movement.pk}/cancel/", {"reason": "Wrong"}, hold=movement)
        self.assertEqual((self.entries(movement.number), self.accounts["1002"].current_balance), (1, D("5000")))

    def test_approve_and_pay_a_payroll(self):
        salary = {"effective_from": "2025-01-01", "basic": "1000"}
        employee = {"name": "Ali", "branch": str(self.branch.pk), "hired_on": "2025-01-01", "salary": salary}
        self.assertEqual(self.client.post("/api/payroll/employees/", employee, format="json").status_code, 201)
        body = {"branch": str(self.branch.pk), "month": "2026-10-01"}
        run = PayrollRun.objects.get(pk=self.client.post("/api/payroll/runs/", body, format="json").data["id"])
        for step in ("submit", "approve"):
            self.twice(f"/api/payroll/runs/{run.pk}/{step}/", hold=run)
        pay = {"account": str(self.accounts["1002"].pk), "date": "2026-11-02"}
        self.twice(f"/api/payroll/runs/{run.pk}/pay/", pay, hold=run)
        self.assertEqual(self.accounts["1002"].current_balance, D("4000"))


class PostingAgainstAnotherStepTests(AtOnceCase):
    def test_a_draft_that_is_being_posted_is_not_changed(self):
        """The change was read as a draft. Saved after the posting, it would make the document a draft again."""
        cases = [
            (SALES, self.sale(post=False), {"notes": "Late"}),
            (PURCHASES, self.purchase(post=False), {"notes": "Late"}),
            (PAYMENTS, self.payment(), {"amount": "900"}),
            (STOCK, self.stock_document(), {"notes": "Late"}),
        ]
        for url, document, change in cases:
            for method in ("patch", "delete"):
                with self.subTest(url=url, method=method):
                    posted, changed = self.at_once(
                        ("post", f"{url}{document.pk}/post/"), (method, f"{url}{document.pk}/", change), hold=[document]
                    )
                    document.refresh_from_db()
                    self.assertEqual((changed.status_code, document.status), (400, "posted"))
                    if method == "patch":
                        self.assertEqual(posted.status_code, 200, posted.data)
                        self.assertNotEqual(getattr(document, "notes", ""), "Late")

    def test_an_expense_that_is_being_posted_is_not_changed(self):
        expense = self.expense()
        url = f"/api/accounting/expenses/{expense.pk}/"
        _, changed = self.at_once(("post", f"{url}post/"), ("patch", url, {"amount": "900"}), hold=[expense])
        expense.refresh_from_db()
        self.assertEqual((changed.status_code, expense.status, expense.amount), (400, "posted", D("70")))

    def test_the_lines_of_a_document_that_is_being_posted_do_not_change(self):
        def cases():
            sale, purchase, stock = self.sale(post=False), self.purchase(post=False), self.stock_document()
            yield sale, SALES, "/api/sales/invoice-items/", {"invoice": sale.pk, "unit_price": "20"}
            yield purchase, PURCHASES, "/api/purchases/invoice-items/", {"invoice": purchase.pk, "unit_price": "10"}
            yield stock, STOCK, "/api/inventory/stock-movements/", {"transaction": stock.pk, "unit_cost": "10"}

        for method in ("post", "patch", "delete"):
            for document, url, lines, body in cases():
                with self.subTest(lines=lines, method=method):
                    line = document.items.get()
                    path = lines if method == "post" else f"{lines}{line.pk}/"
                    body = {**{k: str(v) for k, v in body.items()}, "product": str(self.product.pk), "quantity": "7"}
                    posted, changed = self.at_once(
                        ("post", f"{url}{document.pk}/post/"), (method, path, body), hold=[document]
                    )
                    self.assertEqual((posted.status_code, changed.status_code), (200, 400), getattr(changed, "data", ""))
                    self.assertEqual([item.quantity for item in document.items.all()], [line.quantity])

    def test_a_draft_that_was_deleted_meanwhile_is_not_posted(self):
        invoice = self.sale(post=False)
        deleted, posted = self.at_once(
            ("delete", f"{SALES}{invoice.pk}/"), ("post", f"{SALES}{invoice.pk}/post/"), hold=[invoice]
        )
        self.assertEqual((deleted.status_code, posted.status_code), (204, 400))
        self.assertEqual(self.entries(invoice.invoice_number), 0)

    def test_a_line_that_was_deleted_meanwhile_does_not_come_back(self):
        invoice = self.sale(post=False)
        path = f"/api/sales/invoice-items/{invoice.items.get().pk}/"
        deleted, changed = self.at_once(("delete", path), ("patch", path, {"quantity": "7"}), hold=[invoice])
        self.assertEqual((deleted.status_code, changed.status_code, invoice.items.count()), (204, 400, 0))

    def test_an_invoice_and_its_payment_cancelled_together_free_the_amount_once(self):
        invoice, payment = self.sale(), self.payment("40", post=True)
        PaymentAllocationService.allocate_payment(payment.pk, invoice.pk, "sales", "40")
        replies = self.at_once(
            ("post", f"{SALES}{invoice.pk}/cancel/"), ("post", f"{PAYMENTS}{payment.pk}/cancel/"), hold=[invoice]
        )
        invoice.refresh_from_db()
        self.assertEqual([reply.status_code for reply in replies], [200, 200])
        self.assertEqual(invoice.amount_paid, D("0"))


class TwoDocumentsTests(AtOnceCase):
    def test_two_payments_do_not_spend_the_same_money(self):
        first, second = (self.payment("3000", "outbound") for _ in range(2))
        replies = self.at_once(
            *(("post", f"{PAYMENTS}{payment.pk}/post/") for payment in (first, second)), hold=[self.accounts["1002"]]
        )
        self.assertEqual(sorted(reply.status_code for reply in replies), [200, 400])
        self.assertEqual(self.accounts["1002"].current_balance, D("2000"))

    def test_two_refunds_do_not_give_the_same_credit_back(self):
        self.payment("50", post=True)
        refunds = [self.payment("50", "outbound", partner=self.customer, is_refund=True) for _ in range(2)]
        partner = Partner.objects.get(pk=self.customer.pk)
        replies = self.at_once(*(("post", f"{PAYMENTS}{refund.pk}/post/") for refund in refunds), hold=[partner])
        self.assertEqual(sorted(reply.status_code for reply in replies), [200, 400])

    def test_two_receipts_of_one_product_both_count_in_its_average_cost(self):
        other = Warehouse.objects.create(company=self.company, branch=self.branch, name="Second")
        receipts = [
            self.stock_document(quantity="100", cost="20"),
            self.stock_document(quantity="200", cost="40", warehouse=other),
        ]
        replies = self.at_once(*(("post", f"{STOCK}{r.pk}/post/") for r in receipts), hold=[self.product])
        self.product.refresh_from_db()
        self.assertEqual([reply.status_code for reply in replies], [200, 200])
        # 100 at 10, 100 at 20 and 200 at 40.
        self.assertEqual(self.product.average_cost, D("27.50"))

    def test_documents_with_the_same_products_in_another_order_do_not_block_each_other(self):
        """The lines have random ids, so their order is random too. Here the two documents have opposite orders."""
        first, second = self.product, self.new_product("Valve", stock="100", cost="10")
        documents = [self.stock_document("OUT", "1", product=product) for product in (second, first)]
        for document, product in zip(documents, (first, second)):
            document.items.update(id=UUID(int=1 + documents.index(document)))
            StockMovement.objects.create(
                id=UUID(int=11 + documents.index(document)), transaction=document, product=product, quantity=D("1")
            )
        balance = StockBalance.objects.get(product=second)
        replies = self.at_once(*(("post", f"{STOCK}{d.pk}/post/") for d in documents), hold=[balance])
        self.assertEqual([reply.status_code for reply in replies], [200, 200])

    def test_the_first_account_of_a_kind_and_another_document_do_not_block_each_other(self):
        """
        The first withdrawal of an owner makes an account and holds the company, then waits for the next entry number.
        The receipt has that number, and needs its company when it ends.
        """
        receipt, movement = self.payment(), self.owner_movement()
        counter = Sequence.objects.get(key=f"journal_{self.company.pk}_CSH")
        replies = self.at_once(
            ("post", f"{PAYMENTS}{receipt.pk}/post/"),
            ("post", f"/api/owners/movements/{movement.pk}/approve/"),
            hold=[counter],
        )
        self.assertEqual([reply.status_code for reply in replies], [200, 200])

    def test_a_receipt_and_an_expense_of_one_cash_account_do_not_block_each_other(self):
        """The expense holds the account and waits for the entry number; the receipt has it and needs the account."""
        receipt, expense = self.payment(), self.expense()
        counter = Sequence.objects.get(key=f"journal_{self.company.pk}_CSH")
        replies = self.at_once(
            ("post", f"{PAYMENTS}{receipt.pk}/post/"),
            ("post", f"/api/accounting/expenses/{expense.pk}/post/"),
            hold=[counter],
        )
        self.assertEqual([reply.status_code for reply in replies], [200, 200])

    def test_two_sales_of_a_customer_with_a_limit_fit_under_it_together_or_not_at_all(self):
        self.client.patch("/api/company/", {"enforce_credit_limit": True}, format="json")
        self.customer.credit_limit = D("150")
        self.customer.save()
        invoices = [self.sale((self.service, "1", "100"), post=False) for _ in range(2)]
        replies = self.at_once(*(("post", f"{SALES}{i.pk}/post/") for i in invoices), hold=[self.customer])
        self.assertEqual(sorted(reply.status_code for reply in replies), [200, 400])

    def test_the_first_number_of_a_kind_is_given_once(self):
        """Nobody has made the counter yet, and another request makes it just before this one does."""
        make = Sequence.objects.create

        def late(**fields):
            def other_request():
                make(**{**fields, "current_value": 1})
                connection.close()

            other = Thread(target=other_request)
            other.start()
            other.join()
            return make(**fields)

        with mock.patch.object(Sequence.objects, "create", side_effect=late):
            self.assertEqual(Sequence.next_number("first_of_all", prefix="N-", padding=3), "N-002")


class CostTests(ErpTestCase):
    def test_a_product_twice_on_one_receipt(self):
        """The second line starts from the cost that the first one left, not from the one before the document."""
        self.purchase((self.product, "100", "20"), (self.product, "100", "40"))
        self.product.refresh_from_db()
        # 100 at 10, 100 at 20 and 100 at 40, whichever line comes first.
        self.assertAlmostEqual(self.product.average_cost, D("23.33"), delta=D("0.01"))

    def test_the_entry_and_the_stock_document_have_the_same_cost(self):
        """A purchase that is posted while the sale runs changes the average cost between the two."""
        invoice, post = self.sale(post=False), StockService.post_transaction

        def with_a_purchase(document, user=None):
            result = post(document, user=user)
            type(self.product).objects.filter(pk=self.product.pk).update(average_cost=D("15"))
            return result

        with mock.patch.object(StockService, "post_transaction", side_effect=with_a_purchase):
            self._posted(invoice, "sales", True)
        movement = StockMovement.objects.get(transaction__reference=invoice.invoice_number)
        self.assertEqual((movement.unit_cost, self.entry(invoice.journal_entry)["5001"]), (D("10"), "20.00"))
