"""One small company that trades, for the tests of a feature that runs through several apps."""

from decimal import Decimal
from threading import Thread
from time import monotonic, sleep

from django.db import connection, transaction
from rest_framework.test import APIClient, APITestCase, APITransactionTestCase

from apps.accounting.models import JournalItem
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockBalance, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import ROLE_COMPANY_ADMIN, assign_role


class Erp:
    """The company and the helpers. Use ErpTestCase, or ErpAtOnceTestCase for requests at the same moment."""

    @classmethod
    def setUpTestData(cls):
        cls.company = Company.objects.create(name="Company")
        cls.branch = Branch.objects.create(company=cls.company, name="Riyadh")
        cls.warehouse = Warehouse.objects.create(company=cls.company, branch=cls.branch, name="Main")
        cls.unit = Unit.objects.create(name="Piece", short_name="PCS")
        cls.category = Category.objects.create(company=cls.company, name="Goods")
        cls.product = cls.new_product("Pump", stock="100", cost="10")
        cls.customer = Partner.objects.create(company=cls.company, name="Customer", partner_type="customer")
        cls.supplier = Partner.objects.create(company=cls.company, name="Supplier", partner_type="supplier")
        cls.admin = cls.person("admin", ROLE_COMPANY_ADMIN)

    def setUp(self):
        self.client.force_authenticate(self.admin)

    @classmethod
    def person(cls, name, *roles, branch=None):
        user = User.objects.create_user(
            email=f"{name}@example.com", password="password", full_name=name.title(), company=cls.company,
            branch=branch or cls.branch,
        )  # fmt: skip
        for role in roles:
            assign_role(user, role)
        return user

    @classmethod
    def new_product(cls, name, stock="0", cost="0", kind="storable", **fields):
        product = Product.objects.create(
            company=cls.company, category=cls.category, unit=cls.unit, name=name, product_type=kind,
            average_cost=Decimal(cost), sale_price=Decimal("20"), **fields,
        )  # fmt: skip
        if Decimal(stock):
            StockBalance.objects.create(
                company=cls.company, warehouse=cls.warehouse, product=product, quantity=Decimal(stock)
            )
        return product

    def as_user(self, user):
        self.client.force_authenticate(user)
        return self.client

    def sale(self, *lines, post=True, **fields):
        """A sales invoice of (product, quantity, price) lines, posted through the API."""
        fields = {"customer": self.customer, "date": "2026-10-10", **fields}
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=self.branch, warehouse=self.warehouse, **fields
        )
        for product, quantity, price in lines or [(self.product, "2", "20")]:
            SalesInvoiceItem.objects.create(
                invoice=invoice, product=product, quantity=Decimal(quantity), unit_price=Decimal(price)
            )
        return self._posted(invoice, "sales", post)

    def purchase(self, *lines, post=True, **fields):
        fields = {"supplier": self.supplier, "invoice_date": "2026-10-01", **fields}
        invoice = PurchaseInvoice.objects.create(
            company=self.company, branch=self.branch, warehouse=self.warehouse, **fields
        )
        for product, quantity, price in lines or [(self.product, "10", "10")]:
            PurchaseInvoiceItem.objects.create(
                invoice=invoice, product=product, quantity=Decimal(quantity), unit_price=Decimal(price)
            )
        return self._posted(invoice, "purchases", post)

    def _posted(self, invoice, kind, post):
        if post:
            reply = self.client.post(f"/api/{kind}/invoices/{invoice.pk}/post/")
            assert reply.status_code == 200, reply.data
        invoice.refresh_from_db()
        return invoice

    def stock_of(self, product=None, warehouse=None):
        balance = StockBalance.objects.filter(
            product=product or self.product, warehouse=warehouse or self.warehouse
        ).first()
        return balance.quantity if balance else Decimal("0.00")

    def entry(self, entry):
        """The lines of an entry as {account code: debit minus credit}."""
        lines = {}
        for item in JournalItem.objects.filter(entry=entry).select_related("account"):
            lines[item.account.code] = lines.get(item.account.code, Decimal("0")) + item.debit - item.credit
        return {code: str(value) for code, value in lines.items()}


class ErpTestCase(Erp, APITestCase):
    pass


class ErpAtOnceTestCase(Erp, APITransactionTestCase):
    """
    Requests that really run at the same moment, each in its own thread and with its own database connection.

    Luck does not decide the order. The test holds the rows in `hold`, starts the requests one after the other, and
    lets go when each of them waits for a lock or has ended. So a status that is read before the lock is always old.
    """

    def setUp(self):
        self.setUpTestData()
        super().setUp()

    def at_once(self, *requests, hold, by=None):
        """Each request is (method, path) or (method, path, body). Returns their replies in the same order."""
        workers = [_Request(by or self.admin, *request) for request in requests]
        with transaction.atomic():
            for row in hold:
                type(row)._base_manager.select_for_update().get(pk=row.pk)
            for worker in workers:
                worker.start()
                worker.wait_until_it_waits()
        for worker in workers:
            worker.join(timeout=30)
            assert not worker.is_alive(), "The request did not end."
        return [worker.reply for worker in workers]

    def twice(self, path, body=None, *, hold):
        """The same step twice at once: one does it, and the other is refused with a reason."""
        replies = self.at_once(("post", path, body), ("post", path, body), hold=[hold])
        done = [reply for reply in replies if reply.status_code in (200, 201)]
        refused = [reply for reply in replies if reply.status_code in (400, 409)]
        self.assertEqual((len(done), len(refused)), (1, 1), [(r.status_code, getattr(r, "data", r)) for r in replies])
        return done[0].data


class _Request(Thread):
    def __init__(self, user, method, path, body=None):
        super().__init__(daemon=True)
        self.user, self.method, self.path, self.body = user, method, path, body
        self.pid = self.reply = None

    def run(self):
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT pg_backend_pid()")
                self.pid = cursor.fetchone()[0]
            # A fault answers 500, as on a server, and does not end the thread.
            client = APIClient(raise_request_exception=False)
            client.force_authenticate(self.user)
            body = self.body or {}
            has_file = any(hasattr(value, "read") for value in body.values())
            self.reply = getattr(client, self.method)(self.path, body, format="multipart" if has_file else "json")
        finally:
            connection.close()

    def wait_until_it_waits(self):
        end = monotonic() + 30
        while self.is_alive() and monotonic() < end:
            with connection.cursor() as cursor:
                cursor.execute("SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid = %s AND NOT granted)", [self.pid])
                if cursor.fetchone()[0]:
                    return
            sleep(0.01)
        assert not self.is_alive(), "The request neither waited nor ended."
