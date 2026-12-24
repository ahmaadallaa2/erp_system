from datetime import date
from decimal import Decimal

from rest_framework import status
from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockMovement, StockTransaction, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.purchases.models.purchase_invoice_item import PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import (
    ROLE_BRANCH_MANAGER,
    ROLE_COMPANY_ADMIN,
    ROLE_INVENTORY_MANAGER,
    set_user_roles,
)


class CrossScopeWritesTestCase(APITestCase):
    """A write must not reach a document or warehouse the user cannot open."""

    def setUp(self):
        self.unit = Unit.objects.create(name="Piece", short_name="PCS")
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Branch A")
        self.other_branch = Branch.objects.create(company=self.company, name="Branch B")
        self.other_company = Company.objects.create(name="Other Company")
        self.foreign_branch = Branch.objects.create(company=self.other_company, name="Foreign")
        self.product = self.create_product(self.company)

        self.user = User.objects.create_user(
            email="user@example.com",
            password="password",
            full_name="User",
            company=self.company,
            branch=self.branch,
        )
        set_user_roles(self.user, [ROLE_BRANCH_MANAGER, ROLE_INVENTORY_MANAGER])
        self.client.force_authenticate(self.user)

    def create_product(self, company):
        return Product.objects.create(
            company=company,
            category=Category.objects.create(company=company, name="Main"),
            unit=self.unit,
            name="Product",
            product_type="storable",
        )

    def create_scope(self, branch):
        """A draft of each kind, with its warehouse, in the given branch."""
        company = branch.company
        partner = Partner.objects.create(company=company, partner_type="both", name="Partner")
        warehouse = Warehouse.objects.create(company=company, branch=branch, name=f"WH {branch.name}")
        return {
            "warehouse": warehouse,
            "sales": SalesInvoice.objects.create(company=company, branch=branch, customer=partner),
            "purchase": PurchaseInvoice.objects.create(
                company=company,
                branch=branch,
                supplier=partner,
                warehouse=warehouse,
                invoice_date=date(2026, 11, 1),
            ),
            "stock": StockTransaction.objects.create(
                company=company, transaction_type="IN", source_warehouse=warehouse
            ),
        }

    def test_lines_cannot_be_added_to_or_moved_into_another_scope(self):
        own = self.create_scope(self.branch)
        line = {"product": self.product, "quantity": Decimal("1.00")}
        price = {"unit_price": Decimal("10.00")}
        cases = (
            ("/api/sales/invoice-items/", "invoice", "sales", SalesInvoiceItem, price),
            ("/api/purchases/invoice-items/", "invoice", "purchase", PurchaseInvoiceItem, price),
            ("/api/inventory/stock-movements/", "transaction", "stock", StockMovement, {}),
        )
        for branch in (self.other_branch, self.foreign_branch):
            outside = self.create_scope(branch)
            for url, field, kind, model, extra in cases:
                with self.subTest(branch=branch.name, url=url):
                    target = str(outside[kind].id)
                    payload = {field: target, "product": str(self.product.id), "quantity": "1.00"}
                    payload.update({key: str(value) for key, value in extra.items()})
                    item = model.objects.create(**{field: own[kind]}, **line, **extra)

                    added = self.client.post(url, payload, format="json")
                    moved = self.client.patch(f"{url}{item.id}/", {field: target}, format="json")

                    self.assertEqual(added.status_code, status.HTTP_400_BAD_REQUEST, added.data)
                    self.assertEqual(moved.status_code, status.HTTP_400_BAD_REQUEST, moved.data)
                    self.assertFalse(model.objects.filter(**{field: outside[kind]}).exists())

    def test_branch_user_cannot_put_a_warehouse_in_another_branch(self):
        own = self.create_scope(self.branch)["warehouse"]
        url = "/api/inventory/warehouses/"

        def patch(warehouse, **data):
            return self.client.patch(f"{url}{warehouse.id}/", data, format="json").status_code

        self.assertEqual(patch(own, name="Renamed"), status.HTTP_200_OK)
        for branch in (self.other_branch, self.foreign_branch):
            with self.subTest(branch=branch.name):
                created = self.client.post(url, {"name": "New", "branch": str(branch.id)}, format="json")
                self.assertEqual(created.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertEqual(patch(own, branch=str(branch.id)), status.HTTP_400_BAD_REQUEST)

        set_user_roles(self.user, [ROLE_COMPANY_ADMIN])
        self.assertEqual(patch(own, branch=str(self.other_branch.id)), status.HTTP_200_OK)

    def test_a_rule_of_the_model_is_a_validation_error(self):
        # Models raise Django's ValidationError from save(); it used to end as a 500.
        foreign_category = Category.objects.create(company=self.other_company, name="Foreign")

        response = self.client.post(
            "/api/inventory/products/",
            {"name": "New", "unit": str(self.unit.id), "category": str(foreign_category.id)},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Product.objects.filter(name="New").exists())
