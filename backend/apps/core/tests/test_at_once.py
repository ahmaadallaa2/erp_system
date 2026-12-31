"""Two requests at the same moment, on real connections (ENG-01). A document is posted, cancelled or changed once."""

from datetime import date
from decimal import Decimal
from io import BytesIO
from threading import Thread
from unittest import mock
from uuid import UUID

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import override_settings
from openpyxl import Workbook

from apps.accounting.models import Account, Expense, JournalEntry, Payment
from apps.accounting.services.accounting_service import AccountingService
from apps.accounting.services.entries import Line, journal, write_entry
from apps.accounting.services.payment_allocation_service import PaymentAllocationService
from apps.core.api.company import CompanySerializer
from apps.core.models import Sequence
from apps.core.tests.erp import ErpAtOnceTestCase, ErpTestCase
from apps.inventory.api.serializers import ProductSerializer
from apps.inventory.models import StockBalance, StockCount, StockMovement, StockTransaction, TransferRequest, Warehouse
from apps.inventory.services.stock_service import StockService
from apps.owners.models import Distribution, Movement, Owner, ShareTable
from apps.partners.api.serializers import PartnerSerializer
from apps.partners.models import Partner
from apps.payroll.models import Advance, Employee, PayrollRun
from apps.users.roles import ROLE_ACCOUNTING_MANAGER, ROLE_COMPANY_ADMIN, ROLE_SALES_USER

D = Decimal
SALES = "/api/sales/invoices/"
PURCHASES = "/api/purchases/invoices/"
PAYMENTS = "/api/accounting/payments/"
STOCK = "/api/inventory/stock-transactions/"


def products_file(rows):
    return excel(["Code", "Name", "Unit"], rows)


def excel(titles, rows):
    book = Workbook()
    for row in (titles, *rows):
        book.active.append(row)
    file = BytesIO()
    book.save(file)
    return SimpleUploadedFile("products.xlsx", file.getvalue())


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

    def stock_document(self, kind="IN", quantity="5", cost="10", product=None, warehouse=None, **fields):
        document = StockTransaction.objects.create(
            company=self.company, transaction_type=kind, source_warehouse=warehouse or self.warehouse, date="2026-10-12",
            **fields,
        )  # fmt: skip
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
        owner, _ = Owner.objects.get_or_create(
            company=self.company, name="Ali", defaults={"agreed_capital": D("6000"), "opening_capital": D("6000")}
        )
        body = {
            "owner": str(owner.pk), "kind": kind, "amount": "100", "date": "2026-10-02",
            "account": str(self.accounts["1002"].pk),
        }  # fmt: skip
        reply = self.client.post("/api/owners/movements/", body, format="json")
        assert reply.status_code == 201, reply.data
        return Movement.objects.get(pk=reply.data["id"])

    def distribution(self):
        """A part of the profit of a sale, for one owner."""
        self.sale((self.service, "1", "9000"))
        owner = Owner.objects.create(company=self.company, name="Sara", agreed_capital=D("1"))
        ShareTable.objects.filter(company=self.company).delete()
        share = {"owner": str(owner.pk), "ownership": "100", "profit": "100"}
        self.client.post("/api/owners/shares/", {"effective_from": "2026-01-01", "shares": [share]}, format="json")
        body = {"date": "2026-10-31", "period_start": "2026-10-01", "period_end": "2026-10-31", "amount": "50"}
        reply = self.client.post("/api/owners/distributions/", body, format="json")
        assert reply.status_code == 201, reply.data
        return Distribution.objects.get(pk=reply.data["id"])

    def employee(self):
        known = Employee.objects.filter(company=self.company).first()
        if known:
            return str(known.pk)
        salary = {"effective_from": "2025-01-01", "basic": "1000"}
        body = {"name": "Ali", "branch": str(self.branch.pk), "hired_on": "2025-01-01", "salary": salary}
        reply = self.client.post("/api/payroll/employees/", body, format="json")
        assert reply.status_code == 201, reply.data
        return reply.data["id"]

    def advance(self):
        body = {
            "employee": self.employee(), "date": "2026-10-02", "amount": "100", "instalment": "50",
            "first_month": "2026-11-01", "reason": "Rent",
        }  # fmt: skip
        reply = self.client.post("/api/payroll/advances/", body, format="json")
        assert reply.status_code == 201, reply.data
        return Advance.objects.get(pk=reply.data["id"])

    def payroll(self):
        self.employee()
        reply = self.client.post("/api/payroll/runs/", {"branch": str(self.branch.pk), "month": "2026-10-01"}, format="json")
        assert reply.status_code == 201, reply.data
        return PayrollRun.objects.get(pk=reply.data["id"])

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
        run = self.payroll()
        for step in ("submit", "approve"):
            self.twice(f"/api/payroll/runs/{run.pk}/{step}/", hold=run)
        pay = {"account": str(self.accounts["1002"].pk), "date": "2026-11-02"}
        self.twice(f"/api/payroll/runs/{run.pk}/pay/", pay, hold=run)
        self.assertEqual(self.accounts["1002"].current_balance, D("4000"))


class PostingAgainstAnotherStepTests(AtOnceCase):
    def test_a_draft_that_is_being_posted_is_not_changed_or_deleted(self):
        """The change was read as a draft. Saved after the posting, it would make the document a draft again."""
        cases = [
            (SALES, "post", lambda: self.sale(post=False), {"notes": "Late"}),
            (PURCHASES, "post", lambda: self.purchase(post=False), {"notes": "Late"}),
            (PAYMENTS, "post", self.payment, {"notes": "Late"}),
            (STOCK, "post", self.stock_document, {"notes": "Late"}),
            ("/api/accounting/expenses/", "post", self.expense, {"notes": "Late"}),
            ("/api/owners/movements/", "approve", self.owner_movement, {"notes": "Late"}),
            ("/api/payroll/advances/", "approve", self.advance, {"reason": "Late"}),
            ("/api/payroll/runs/", "approve", self.payroll, None),
            ("/api/owners/distributions/", "approve", self.distribution, None),
        ]
        for url, step, write, change in cases:
            for method in ("patch", "delete") if change else ("delete",):
                with self.subTest(url=url, method=method):
                    document = write()
                    posted, changed = self.at_once(
                        ("post", f"{url}{document.pk}/{step}/"), (method, f"{url}{document.pk}/", change), hold=[document]
                    )
                    self.assertEqual(posted.status_code, 200, posted.data)
                    self.assertIn(changed.status_code, (400, 409), getattr(changed, "data", ""))
                    document.refresh_from_db()
                    self.assertIn(document.status, ("posted", "approved"))
                    self.assertNotIn("Late", (getattr(document, "notes", ""), getattr(document, "reason", "")))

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
        for url, document in (
            (SALES, self.sale(post=False)),
            (STOCK, self.stock_document()),
            ("/api/accounting/expenses/", self.expense()),
        ):
            with self.subTest(url=url):
                deleted, posted = self.at_once(
                    ("delete", f"{url}{document.pk}/"), ("post", f"{url}{document.pk}/post/"), hold=[document]
                )
                self.assertEqual((deleted.status_code, posted.status_code), (204, 400))

    def test_a_line_that_was_moved_meanwhile_is_not_deleted(self):
        first, second = self.sale(post=False), self.sale(post=False)
        path = f"/api/sales/invoice-items/{first.items.get().pk}/"
        moved, deleted = self.at_once(("patch", path, {"invoice": str(second.pk)}), ("delete", path), hold=[first])
        self.assertEqual((moved.status_code, deleted.status_code), (200, 400))
        second.refresh_from_db()
        self.assertEqual((second.items.count(), second.total_amount), (2, D("80")))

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

    def test_a_transfer_and_the_transfer_back_do_not_block_each_other(self):
        other = Warehouse.objects.create(company=self.company, branch=self.branch, name="Second")
        StockBalance.objects.create(company=self.company, warehouse=other, product=self.product, quantity=D("50"))
        there, back = sorted((self.warehouse, other), key=lambda place: place.pk)
        documents = []
        for source, destination in ((there, back), (back, there)):
            document = self.stock_document("TRANSFER", "3", warehouse=source, destination_warehouse=destination)
            documents.append(document)
        # Both wait for this balance. The second one would already hold the other balance, which the first one needs next.
        first = StockBalance.objects.get(product=self.product, warehouse=there)
        replies = self.at_once(*(("post", f"{STOCK}{d.pk}/post/") for d in documents), hold=[first])
        self.assertEqual([reply.status_code for reply in replies], [200, 200])

    def test_a_stock_count_and_a_sale_do_not_block_each_other(self):
        found, lost = self.product, self.new_product("Valve", stock="100", cost="10")
        body = {"warehouse": str(self.warehouse.pk), "date": "2026-10-12"}
        count = self.client.post("/api/inventory/stock-counts/", body, format="json").data["id"]
        lines = [{"product": str(found.pk), "counted": "101"}, {"product": str(lost.pk), "counted": "99"}]
        self.client.put(f"/api/inventory/stock-counts/{count}/lines/", {"lines": lines}, format="json")
        sale = self.sale(post=False)
        balance = StockBalance.objects.get(product=found)
        replies = self.at_once(
            ("post", f"/api/inventory/stock-counts/{count}/post/"), ("post", f"{SALES}{sale.pk}/post/"), hold=[balance]
        )
        self.assertEqual([reply.status_code for reply in replies], [200, 200])
        self.assertEqual((self.stock_of(found), self.stock_of(lost)), (D("99"), D("99")))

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

    def test_a_new_vat_rate_and_a_posting_do_not_block_each_other(self):
        type(self.company).objects.filter(pk=self.company.pk).update(vat_registered=True, tax_number="300000000000003")
        self.company.refresh_from_db()
        sale = self.sale(post=False)
        posted, changed = self.at_once(
            ("post", f"{SALES}{sale.pk}/post/"), ("patch", "/api/company/", {"vat_rate": "5"}), hold=[sale]
        )
        self.assertEqual((posted.status_code, changed.status_code), (200, 200))
        sale.refresh_from_db()
        entry = self.entry(JournalEntry.objects.get(sales_invoice=sale))
        self.assertEqual((sale.tax_amount, D(entry["1003"])), (D("6.00"), D("46.00")))

    def test_a_line_that_moves_and_a_new_vat_rate_do_not_block_each_other(self):
        type(self.company).objects.filter(pk=self.company.pk).update(vat_registered=True, tax_number="300000000000003")
        self.company.refresh_from_db()
        # Newest first is not the order of the ids.
        low, high = sorted((self.sale(post=False), self.sale(post=False)), key=lambda sale: sale.pk)
        type(high).objects.filter(pk=high.pk).update(date="2026-11-01")
        line = low.items.get()
        replies = self.at_once(
            ("patch", f"/api/sales/invoice-items/{line.pk}/", {"invoice": str(high.pk)}),
            ("patch", "/api/company/", {"vat_rate": "5"}),
            hold=[low],
        )  # fmt: skip
        self.assertEqual([reply.status_code for reply in replies], [200, 200])

    def test_two_imports_in_another_order_do_not_block_each_other(self):
        products = sorted((self.new_product(name) for name in "ABC"), key=lambda product: product.pk)

        def request(order, name):
            rows = [[product.sku, f"{product.name} {name}", "Piece"] for product in order]
            return ("post", "/api/imports/products/", {"file": products_file(rows), "save": "true"})

        # Each of them has the first product of its file, and waits for the one in the middle.
        replies = self.at_once(request(products, "one"), request(products[::-1], "two"), hold=[products[1]])
        self.assertEqual([(reply.status_code, reply.data["error_count"]) for reply in replies], [(200, 0), (200, 0)])

    def test_books_that_were_just_closed_are_not_opened_by_who_may_not(self):
        manager = self.person("manager", ROLE_ACCOUNTING_MANAGER)
        replies = self.at_once(
            ("post", "/api/accounting/closing/", {"closed_until": "2026-09-30"}),
            ("post", "/api/accounting/closing/", {"closed_until": "2026-06-30"}),
            hold=[self.company], by=manager,
        )  # fmt: skip
        self.assertEqual([reply.status_code for reply in replies], [200, 403])
        self.company.refresh_from_db()
        self.assertEqual(str(self.company.books_closed_until), "2026-09-30")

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


class OldCopyTests(ErpTestCase):
    """A form that was read before a posting saves its own fields, and not the cost or the closing day of before."""

    def test_a_change_of_a_product_keeps_the_new_average_cost(self):
        self._beside_a_purchase("patch", f"/api/inventory/products/{self.product.pk}/", {"name": "Big pump"})

    def test_an_import_keeps_the_new_average_cost(self):
        upload = products_file([[self.product.sku, "Big pump", "Piece"]])
        self._beside_a_purchase("post", "/api/imports/products/", {"file": upload, "save": "true"}, "multipart")

    def _beside_a_purchase(self, method, path, body, form="json"):
        check = ProductSerializer.is_valid

        def with_a_purchase(serializer, **options):
            result = check(serializer, **options)
            type(self.product).objects.filter(pk=self.product.pk).update(average_cost=D("15"))
            return result

        with mock.patch.object(ProductSerializer, "is_valid", with_a_purchase):
            reply = getattr(self.client, method)(path, body, format=form)
        self.assertEqual(reply.status_code, 200, reply.data)
        self.product.refresh_from_db()
        self.assertEqual((self.product.name, self.product.average_cost), ("Big pump", D("15")))

    def test_a_change_of_the_company_does_not_open_closed_books(self):
        company = self.admin.company
        type(company).objects.filter(pk=company.pk).update(books_closed_until="2026-06-30")
        self.assertEqual(self.client.patch("/api/company/", {"phone": "0500000000"}, format="json").status_code, 200)
        company = type(company).objects.get(pk=company.pk)
        self.assertEqual((company.phone, str(company.books_closed_until)), ("0500000000", "2026-06-30"))

    def test_a_change_of_a_customer_does_not_put_an_old_credit_limit_back(self):
        path = f"/api/partners/partners/{self.customer.pk}/"
        self._beside_a_new_limit("patch", path, {"phone": "0500000000", "credit_limit": str(self.customer.credit_limit)})

    def test_an_import_does_not_put_an_old_credit_limit_back(self):
        upload = excel(["Code", "Name", "Type", "Phone", "Credit limit"], [[self.customer.code, self.customer.name, "customer", "0500000000", "0"]])
        self._beside_a_new_limit("post", "/api/imports/partners/", {"file": upload, "save": "true"}, "multipart")

    def _beside_a_new_limit(self, method, path, body, form="json"):
        check = PartnerSerializer.is_valid

        def with_a_new_limit(serializer, **options):
            result = check(serializer, **options)
            Partner.objects.filter(pk=self.customer.pk).update(credit_limit=D("700"))
            return result

        with mock.patch.object(PartnerSerializer, "is_valid", with_a_new_limit):
            seller = self.as_user(self.person("seller", ROLE_SALES_USER))
            reply = getattr(seller, method)(path, body, format=form)
        self.assertEqual(reply.status_code, 200, reply.data)
        self.customer.refresh_from_db()
        self.assertEqual((self.customer.phone, self.customer.credit_limit), ("0500000000", D("700")))

    def test_a_product_that_was_deleted_while_its_file_was_read(self):
        check = ProductSerializer.is_valid

        def deleted(serializer, **options):
            result = check(serializer, **options)
            type(self.product).objects.filter(pk=self.product.pk).update(is_deleted=True)
            return result

        body = {"file": products_file([[self.product.sku, "Big pump", "Piece"]]), "save": "true"}
        with mock.patch.object(ProductSerializer, "is_valid", deleted):
            reply = self.client.post("/api/imports/products/", body, format="multipart")
        self.assertEqual(reply.status_code, 400, reply.data)
        self.assertIn("Row 2", str(reply.data))

    def test_the_legal_name_is_compared_with_the_one_there_is_now(self):
        """An admin of the company sends the old name back after the system admin has changed it."""
        check, company = CompanySerializer.is_valid, self.admin.company

        def renamed(serializer, **options):
            result = check(serializer, **options)
            type(company).objects.filter(pk=company.pk).update(name="New name")
            return result

        manager = self.as_user(self.person("boss", ROLE_COMPANY_ADMIN))
        with mock.patch.object(CompanySerializer, "is_valid", renamed):
            reply = manager.patch("/api/company/", {"name": company.name, "phone": "1"}, format="json")
        self.assertEqual(reply.status_code, 403, reply.data)
        self.assertEqual(type(company).objects.get(pk=company.pk).name, "New name")

    def test_a_line_that_moves_takes_its_value_along(self):
        first, second = self.sale((self.product, "1", "100"), (self.product, "1", "50"), post=False), self.sale(post=False)
        line = first.items.get(unit_price=D("50"))
        reply = self.client.patch(f"/api/sales/invoice-items/{line.pk}/", {"invoice": str(second.pk)}, format="json")
        self.assertEqual(reply.status_code, 200, reply.data)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((first.total_amount, second.total_amount), (D("100"), D("90")))


class SameRecordTests(ErpAtOnceTestCase):
    def test_the_same_name_twice_at_one_moment(self):
        body = {"name": "Rep"}
        replies = self.at_once(("post", "/api/sales/reps/", body), ("post", "/api/sales/reps/", body), hold=[self.company])
        self.assertEqual(sorted(reply.status_code for reply in replies), [201, 409])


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
