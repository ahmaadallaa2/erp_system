"""A small company with figures that can be added up by hand, and a model that says what the test tells it to say."""

import json
from datetime import date
from decimal import Decimal

from django.test import override_settings
from rest_framework.test import APITestCase

from apps.accounting.models.payment import Payment
from apps.accounting.tests.helpers import ensure_account
from apps.analytics_agent.agent.llm_client import LLMReply
from apps.analytics_agent.agent.orchestrator import ask
from apps.analytics_agent.errors import LLMError
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockBalance, Unit, Warehouse
from apps.partners.models import Partner
from apps.sales.models.sales_invoice import SalesInvoice
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import set_user_roles

TODAY = date(2026, 11, 15)
LAST_MONTH = {"relative": "last_month"}
SALES = {"period": LAST_MONTH, "metric": "revenue", "group_by": "none", "customer_id": None, "product_id": None, "top_n": None}


def call(tool, **params):
    return {"tool": tool, "params": params}


def sales(**params):
    return call("sales_summary", **SALES | params)


def plan(*calls, action="call_tools", intent="kpi", final=True, clarification=None, reason_code=None):
    return json.dumps(
        {"action": action, "intent": intent, "tool_calls": list(calls), "final": final, "clarification": clarification, "reason_code": reason_code},
        ensure_ascii=False,
    )


class FakeModel:
    """Gives the replies in order. A reply that is an exception is raised, and the last text can be left out."""

    def __init__(self, *plans, text=None):
        self.plans, self.text, self.asked = list(plans), text, []

    def chat(self, messages, *, schema, timeout_s):
        self.asked.append((messages, schema))
        reply = self.plans.pop(0) if schema else self.text
        if reply is None:
            raise LLMError("no text in this test", code="llm_unavailable")
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, LLMReply) else LLMReply(reply)

    def digest(self):
        return "sha256:test"


@override_settings(ANALYTICS_FIXED_TODAY=TODAY.isoformat(), ANALYTICS_DEFAULT_TIMEZONE="Asia/Riyadh")
class AgentTestCase(APITestCase):
    """October, the month before "today": Riyadh sold 1,000.00 and 200.00, Jeddah 300.00. September: Riyadh 800.00."""

    @classmethod
    def setUpTestData(cls):
        cls.company = Company.objects.create(name="Wethaq Test")
        cls.riyadh = Branch.objects.create(company=cls.company, name="Riyadh HQ")
        cls.jeddah = Branch.objects.create(company=cls.company, name="Jeddah")
        cls.unit = Unit.objects.create(name="Piece", short_name="PCS")
        appliances = Category.objects.create(company=cls.company, name="Appliances")
        cooling = Category.objects.create(company=cls.company, name="Cooling", parent=appliances)
        cls.fridge = Product.objects.create(company=cls.company, category=cooling, unit=cls.unit, name="Fridge 500 L", sku="FR-500")
        cls.fan = Product.objects.create(company=cls.company, category=None, unit=cls.unit, name="Fan", sku="FAN-1")
        cls.noor = Partner.objects.create(company=cls.company, partner_type="customer", name="مؤسسة النور")
        cls.noor2 = Partner.objects.create(company=cls.company, partner_type="customer", name="النور للتجارة")
        cls.gulf = Partner.objects.create(company=cls.company, partner_type="customer", name="Gulf Cooling")
        cls.stores = {b.pk: Warehouse.objects.create(company=cls.company, branch=b, name=f"{b.name} store") for b in (cls.riyadh, cls.jeddah)}
        cls.cash = ensure_account(cls.company, "1002", name="Cash", account_type="asset", normal_balance="debit", is_postable=True)

        cls.first = cls.invoice(cls.riyadh, cls.noor, "2026-10-05", (cls.fridge, 2, "500.00"))
        cls.invoice(cls.riyadh, cls.gulf, "2026-10-20", (cls.fan, 4, "25.00"), (cls.fridge, 1, "100.00"))
        cls.invoice(cls.jeddah, cls.gulf, "2026-10-31", (cls.fan, 3, "100.00"))
        cls.invoice(cls.riyadh, cls.noor, "2026-09-10", (cls.fridge, 1, "800.00"))
        cls.invoice(cls.riyadh, cls.noor, "2026-10-06", (cls.fridge, 9, "999.00"), status="draft")
        cls.invoice(cls.riyadh, cls.noor, "2026-10-07", (cls.fridge, 9, "999.00"), status="cancelled")
        Payment.objects.create(
            company=cls.company, branch=cls.riyadh, partner=cls.noor, payment_type="inbound", payment_method="cash", account=cls.cash,
            amount=Decimal("150.00"), date=date(2026, 10, 8), status="posted",
        )  # fmt: skip
        StockBalance.objects.create(company=cls.company, product=cls.fridge, warehouse=cls.stores[cls.riyadh.pk], quantity=3, reorder_point=5)
        StockBalance.objects.create(company=cls.company, product=cls.fan, warehouse=cls.stores[cls.jeddah.pk], quantity=10, reorder_point=5)

        # Another company with the same names: none of its figures may ever show.
        cls.other_company = Company.objects.create(name="Other")
        cls.other_branch = Branch.objects.create(company=cls.other_company, name="Riyadh HQ")
        cls.other_customer = Partner.objects.create(company=cls.other_company, partner_type="customer", name="مؤسسة النور")
        other_product = Product.objects.create(company=cls.other_company, unit=cls.unit, name="Fridge 500 L", sku="FR-500")
        store = Warehouse.objects.create(company=cls.other_company, branch=cls.other_branch, name="Store")
        cls.stores[cls.other_branch.pk] = store
        cls.invoice(cls.other_branch, cls.other_customer, "2026-10-05", (other_product, 7, "7777.00"))

        cls.owner = cls.make_user("owner", None, "AIUser", "CompanyAdmin")
        cls.seller = cls.make_user("seller", cls.riyadh, "AIUser", "SalesUser")
        cls.accountant = cls.make_user("accountant", cls.jeddah, "AIUser", "Accountant")

    @classmethod
    def make_user(cls, name, branch, *roles, company=None):
        user = User.objects.create_user(email=f"{name}@example.com", password="x", full_name=name, company=company or cls.company, branch=branch)
        set_user_roles(user, roles)
        return user

    @classmethod
    def invoice(cls, branch, customer, day, *lines, status="posted"):
        invoice = SalesInvoice.objects.create(
            company=branch.company, branch=branch, customer=customer, warehouse=cls.stores[branch.pk], date=date.fromisoformat(day), status="draft"
        )
        for product, quantity, price in lines:
            SalesInvoiceItem.objects.create(invoice=invoice, product=product, quantity=Decimal(quantity), unit_price=Decimal(price))
        SalesInvoice.objects.filter(pk=invoice.pk).update(status=status)
        return invoice

    def ask(self, question, *plans, user=None, text=None, conversation=None, candidate_id=None):
        self.model = FakeModel(*plans, text=text)
        self.turn, self.calls = ask(user or self.owner, question, conversation, candidate_id, client=self.model)
        return self.turn
