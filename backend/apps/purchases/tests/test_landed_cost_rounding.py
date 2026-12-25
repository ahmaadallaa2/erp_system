"""Landed-cost rounding: a purchase invoice posts even when two-decimal unit costs
do not add up to its total; the difference goes to account 5003 (F-05, F-18)."""

import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from django.db.models import Sum
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounting.models import JournalEntry, JournalItem
from apps.accounting.services.chart_of_accounts_seed import seed_standard_chart_of_accounts
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockBalance, StockMovement, StockTransaction, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.purchases.services.purchase_service import PurchaseService
from apps.users.models import User
from apps.users.roles import ROLE_PURCHASE_MANAGER, assign_role

ZERO = Decimal("0.00")


class LandedCostFixture:
    def setUp(self):
        self.company = Company.objects.create(name="Rounding Co")
        self.branch = Branch.objects.create(company=self.company, name="Main Branch")
        self.accounts = seed_standard_chart_of_accounts(self.company)
        self.category = Category.objects.create(company=self.company, name="Goods")
        self.unit = Unit.objects.create(name="Piece", short_name="PCS")
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="Main Warehouse")
        self.supplier = Partner.objects.create(company=self.company, partner_type="supplier", name="Supplier A")
        self._products = 0

    def product(self):
        self._products += 1
        return Product.objects.create(
            company=self.company,
            category=self.category,
            unit=self.unit,
            name=f"Product {self._products}",
            product_type="storable",
        )

    def invoice(self, lines, shipping="0.00", clearance="0.00", ids=None):
        """lines = [(product, quantity, unit_price)]; ids forces the item UUIDs."""
        invoice = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            supplier=self.supplier,
            warehouse=self.warehouse,
            status="draft",
            shipping_cost=Decimal(shipping),
            clearance_cost=Decimal(clearance),
        )
        for index, (product, quantity, unit_price) in enumerate(lines):
            extra = {"id": ids[index]} if ids else {}
            PurchaseInvoiceItem.objects.create(
                invoice=invoice,
                product=product,
                quantity=Decimal(quantity),
                unit_price=Decimal(unit_price),
                **extra,
            )
        invoice.refresh_from_db()
        return invoice

    def lines_by_code(self, entry):
        return {item.account.code: item for item in entry.items.select_related("account")}

    def movement_value(self, stock_tx):
        return sum((m.quantity * m.unit_cost for m in stock_tx.items.all()), ZERO)

    def costs(self, stock_tx):
        return {m.product_id: m.unit_cost for m in stock_tx.items.all()}


class LandedCostRoundingTests(LandedCostFixture, APITestCase):
    def test_ten_and_three_units_post_with_a_credit_difference(self):
        a, b = self.product(), self.product()
        invoice = self.invoice([(a, "10", "10.00"), (b, "3", "10.00")], shipping="10.00")

        stock_tx = PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        entry = invoice.journal_entry
        lines = self.lines_by_code(entry)
        self.assertEqual(invoice.status, "posted")
        self.assertEqual(invoice.total_amount, Decimal("140.00"))
        self.assertEqual(self.costs(stock_tx), {a.id: Decimal("10.77"), b.id: Decimal("10.77")})
        self.assertEqual(entry.total_debit, entry.total_credit)
        self.assertEqual(lines["1004"].debit, self.movement_value(stock_tx))
        self.assertEqual(lines["1004"].debit, Decimal("140.01"))
        self.assertEqual(lines["5003"].credit, Decimal("0.01"))
        self.assertEqual(lines["5003"].debit, ZERO)
        self.assertIn("فرق تقريب", lines["5003"].description)
        self.assertIn(invoice.invoice_number, lines["5003"].description)
        self.assertEqual(lines["2001"].credit, Decimal("140.00"))
        self.assertEqual(lines["2001"].partner, self.supplier)

    def test_positive_difference_is_debited_to_5003(self):
        a = self.product()
        invoice = self.invoice([(a, "3", "10.00")], shipping="0.01")

        stock_tx = PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        lines = self.lines_by_code(invoice.journal_entry)
        self.assertEqual(self.costs(stock_tx), {a.id: Decimal("10.00")})
        self.assertEqual(lines["1004"].debit, Decimal("30.00"))
        self.assertEqual(lines["5003"].debit, Decimal("0.01"))
        self.assertEqual(lines["5003"].credit, ZERO)
        self.assertEqual(lines["2001"].credit, Decimal("30.01"))

    def test_no_difference_keeps_exactly_two_lines(self):
        a = self.product()
        invoice = self.invoice([(a, "2", "120.00")], shipping="20.00", clearance="10.00")

        stock_tx = PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        lines = self.lines_by_code(invoice.journal_entry)
        self.assertEqual(sorted(lines), ["1004", "2001"])
        self.assertEqual(invoice.journal_entry.items.count(), 2)
        self.assertFalse(JournalItem.objects.filter(account=self.accounts["5003"]).exists())
        self.assertEqual(self.costs(stock_tx), {a.id: Decimal("135.00")})
        self.assertEqual(lines["1004"].debit, Decimal("270.00"))
        self.assertEqual(lines["2001"].credit, Decimal("270.00"))

    def test_same_costs_whatever_the_item_uuids(self):
        # F-18: in UUID order this invoice was accepted one way round and refused the other.
        a, b = self.product(), self.product()
        lines = [(a, "1", "3.78"), (b, "2", "1.81")]
        low, high = uuid.UUID(int=1), uuid.UUID(int=2)
        first = self.invoice(lines, shipping="1.85", ids=[low, high])
        second = self.invoice(lines, shipping="1.85", ids=[uuid.UUID(int=4), uuid.UUID(int=3)])
        self.assertEqual(first.total_amount, Decimal("9.25"))

        costs_first = self.costs(PurchaseService.post_invoice(first))
        costs_second = self.costs(PurchaseService.post_invoice(second))

        self.assertEqual(costs_first, costs_second)
        for invoice in (first, second):
            invoice.refresh_from_db()
            entry = invoice.journal_entry
            self.assertEqual(entry.total_debit, entry.total_credit)
            self.assertEqual(self.lines_by_code(entry)["2001"].credit, Decimal("9.25"))

    def test_many_cheap_lines_never_get_a_negative_unit_cost(self):
        expensive = self.product()  # lowest SKU
        cheap = [self.product() for _ in range(6)]
        lines = [(expensive, "1", "1.00")] + [(p, "1", "0.01") for p in cheap]
        # Premise: in SKU order a cheap line is last and the remainder makes its cost negative.
        items = [
            SimpleNamespace(id=i, quantity=Decimal(q), unit_price=Decimal(u), line_total=Decimal(q) * Decimal(u))
            for i, (_, q, u) in enumerate(lines)
        ]
        self.assertLess(min(PurchaseService._allocated_unit_costs(items, Decimal("1.59")).values()), ZERO)

        invoice = self.invoice(lines, shipping="0.53")
        self.assertEqual(invoice.total_amount, Decimal("1.59"))
        stock_tx = PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        entry = invoice.journal_entry
        self.assertTrue(all(cost >= ZERO for cost in self.costs(stock_tx).values()))
        self.assertEqual(entry.total_debit, entry.total_credit)
        self.assertEqual(self.lines_by_code(entry)["1004"].debit, self.movement_value(stock_tx))
        self.assertEqual(self.lines_by_code(entry)["2001"].credit, Decimal("1.59"))

    def test_free_goods_with_shipping_are_refused_and_nothing_is_saved(self):
        a = self.product()
        invoice = self.invoice([(a, "5", "0.00")], shipping="5.00")

        with self.assertRaisesMessage(
            ValueError, "Shipping and clearance cannot be allocated: the invoice lines have no value."
        ):
            PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        self.assertEqual(invoice.status, "draft")
        self.assertIsNone(invoice.journal_entry_id)
        self.assertFalse(StockTransaction.objects.filter(company=self.company).exists())
        self.assertFalse(StockBalance.objects.filter(company=self.company).exists())
        self.assertFalse(JournalEntry.objects.filter(company=self.company).exists())

    def test_negative_shipping_with_larger_clearance_posts(self):
        a = self.product()
        invoice = self.invoice([(a, "1", "10.00")], shipping="-2.00", clearance="5.00")

        stock_tx = PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        self.assertEqual(invoice.status, "posted")
        self.assertEqual(self.costs(stock_tx), {a.id: Decimal("13.00")})
        self.assertEqual(sorted(self.lines_by_code(invoice.journal_entry)), ["1004", "2001"])

    def test_negative_extras_in_total_are_refused(self):
        a = self.product()
        invoice = self.invoice([(a, "1", "10.00")], shipping="-5.00", clearance="2.00")

        with self.assertRaisesMessage(ValueError, "Shipping and clearance cannot be negative in total."):
            PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        self.assertEqual(invoice.status, "draft")
        self.assertFalse(StockTransaction.objects.filter(company=self.company).exists())

    def test_difference_above_the_bound_is_refused(self):
        a = self.product()
        invoice = self.invoice([(a, "3", "10.00")], shipping="0.01")

        item_id = invoice.items.get().id
        with patch.object(PurchaseService, "_allocated_unit_costs", return_value={item_id: Decimal("9.00")}):
            with self.assertRaisesMessage(ValueError, "Landed-cost rounding difference 3.01 exceeds the limit 0.02."):
                PurchaseService.post_invoice(invoice)

        invoice.refresh_from_db()
        self.assertEqual(invoice.status, "draft")
        self.assertFalse(JournalEntry.objects.filter(company=self.company).exists())

    def test_cancel_returns_stock_and_accounts_to_zero(self):
        a, b = self.product(), self.product()
        invoice = self.invoice([(a, "10", "10.00"), (b, "3", "10.00")], shipping="10.00")
        PurchaseService.post_invoice(invoice)
        invoice.refresh_from_db()

        PurchaseService.cancel_invoice(invoice)

        for product in (a, b):
            balance = StockBalance.objects.get(company=self.company, product=product, warehouse=self.warehouse)
            self.assertEqual(balance.quantity, ZERO)
        value = ZERO
        for movement in StockMovement.objects.filter(transaction__company=self.company).select_related("transaction"):
            sign = 1 if movement.transaction.transaction_type == "IN" else -1
            value += sign * movement.quantity * movement.unit_cost
        self.assertEqual(value, ZERO)
        for code in ("1004", "2001", "5003"):
            totals = JournalItem.objects.filter(
                entry__company=self.company, entry__status="posted", account__code=code
            ).aggregate(debit=Sum("debit"), credit=Sum("credit"))
            self.assertEqual(totals["debit"], totals["credit"], code)
            self.assertNotEqual(totals["debit"], ZERO, code)

    def test_post_endpoint_returns_200_for_ten_and_three_units(self):
        user = User.objects.create_user(
            email="rounding@example.com",
            password="password",
            full_name="Rounding User",
            company=self.company,
            branch=self.branch,
        )
        assign_role(user, ROLE_PURCHASE_MANAGER)
        self.client.force_authenticate(user)
        a, b = self.product(), self.product()
        invoice = self.invoice([(a, "10", "10.00"), (b, "3", "10.00")], shipping="10.00")

        response = self.client.post(f"/api/purchases/invoices/{invoice.id}/post/", {}, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["status"], "posted")
        self.assertEqual(Decimal(str(response.data["total_amount"])), Decimal("140.00"))
