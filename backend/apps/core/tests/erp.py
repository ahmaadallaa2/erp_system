"""One small company that trades, for the tests of a feature that runs through several apps."""

from decimal import Decimal

from rest_framework.test import APITestCase

from apps.accounting.models import JournalItem
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockBalance, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import ROLE_COMPANY_ADMIN, assign_role


class ErpTestCase(APITestCase):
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
