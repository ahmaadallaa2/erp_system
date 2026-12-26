"""A small company whose stock and sales go through the real posting services."""

from datetime import date, timedelta
from decimal import Decimal

from django.test import override_settings
from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
from apps.inventory.models import Product, StockTransaction, Unit, Warehouse
from apps.inventory.services.stock_service import StockService
from apps.partners.models import Partner
from apps.sales.models.sales_invoice import SalesInvoice
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.sales.services.sales_service import SalesService
from apps.users.models import User
from apps.users.roles import set_user_roles

TODAY = date(2026, 11, 15)
URL = "/api/purchases/decisions/"


def ago(days):
    return TODAY - timedelta(days=days)


@override_settings(ANALYTICS_FIXED_TODAY=TODAY.isoformat(), ANALYTICS_DEFAULT_TIMEZONE="Asia/Riyadh")
class DecisionTestCase(APITestCase):
    """Riyadh sells 2 fans every week and a heater now and then; 8 fans are left. Jeddah has its own store."""

    @classmethod
    def setUpTestData(cls):
        cls.company = Company.objects.create(name="Wethaq Test")
        cls.riyadh = Branch.objects.create(company=cls.company, name="Riyadh")
        cls.jeddah = Branch.objects.create(company=cls.company, name="Jeddah")
        cls.piece = Unit.objects.create(name="Piece", short_name="PCS")
        cls.meter = Unit.objects.create(name="Meter", short_name="M")
        cls.store = Warehouse.objects.create(company=cls.company, branch=cls.riyadh, name="Riyadh store")
        cls.jeddah_store = Warehouse.objects.create(company=cls.company, branch=cls.jeddah, name="Jeddah store")
        cls.customer = Partner.objects.create(company=cls.company, partner_type="customer", name="Gulf Cooling")
        cls.fan = cls.product("Fan", "50.00")
        cls.heater = cls.product("Heater", "100.00")
        cls.cable = cls.product("Cable", "3.00", unit=cls.meter)

        cls.stock("IN", ago(200), cls.fan, 60)
        cls.stock("IN", ago(200), cls.heater, 5)
        for week in range(1, 27):
            cls.sell(ago(week * 7), cls.fan, 2)
        for days in (20, 90, 150):
            cls.sell(ago(days), cls.heater, 1)

        other = Company.objects.create(name="Other")
        cls.other_branch = Branch.objects.create(company=other, name="Riyadh")
        cls.other_store = Warehouse.objects.create(company=other, branch=cls.other_branch, name="Store")
        cls.other_fan = cls.product("Fan", "50.00", company=other)

        cls.owner = cls.make_user("owner", None, "CompanyAdmin")
        cls.buyer = cls.make_user("buyer", cls.riyadh, "PurchaseUser")

    def setUp(self):
        self.client.force_authenticate(self.buyer)

    @classmethod
    def product(cls, name, cost, *, unit=None, company=None, **fields):
        return Product.objects.create(
            company=company or cls.company, unit=unit or cls.piece, name=name, average_cost=Decimal(cost), **fields
        )

    @classmethod
    def make_user(cls, name, branch, *roles, company=None):
        user = User.objects.create_user(
            email=f"{name}@example.com", password="x", full_name=name, company=company or cls.company, branch=branch
        )
        set_user_roles(user, roles)
        return user

    @classmethod
    def stock(cls, kind, day, product, quantity, warehouse=None, to=None):
        document = StockTransaction.objects.create(
            company=product.company,
            transaction_type=kind,
            source_warehouse=warehouse or cls.store,
            destination_warehouse=to,
            date=day,
        )
        StockService.create_movement(document, product, Decimal(str(quantity)), unit_cost=product.average_cost)
        return StockService.post_transaction(document)

    @classmethod
    def sell(cls, day, product, quantity, warehouse=None, post=True):
        warehouse = warehouse or cls.store
        invoice = SalesInvoice.objects.create(
            company=cls.company, branch=warehouse.branch, customer=cls.customer, warehouse=warehouse, date=day
        )
        SalesInvoiceItem.objects.create(
            invoice=invoice, product=product, quantity=Decimal(str(quantity)), unit_price=Decimal("150.00")
        )
        if post:
            SalesService.post_invoice(invoice)
        return invoice

    def inputs(self, *products, **changes):
        lines = [
            {"product": str(product.pk), "lead_time_days": 7, "minimum_order": None}
            for product in products or (self.fan, self.heater)
        ]
        return {
            "warehouse": str(self.store.pk),
            "budget": "2000.00",
            "start_date": TODAY.isoformat(),
            "end_date": (TODAY + timedelta(days=27)).isoformat(),
            "lines": lines,
        } | changes

    def post(self, path, body, status=200):
        response = self.client.post(URL + path, body, format="json")
        self.assertEqual(response.status_code, status, response.content.decode()[:600])
        return response.json()

    def get(self, path="", status=200):
        response = self.client.get(URL + path)
        self.assertEqual(response.status_code, status, response.content.decode()[:600])
        return response.json()

    def create(self, *products, **changes):
        return self.post("", self.inputs(*products, **changes), 201)

    def quantities(self, decision, *values):
        return [{"line": line["id"], "quantity": value} for line, value in zip(decision["lines"], values, strict=True)]

    def proposed(self, *products, own=("10.00", "1.00"), **changes):
        decision = self.create(*products, **changes)
        return self.post(f"{decision['id']}/own-plan/", {"lines": self.quantities(decision, *own)})
