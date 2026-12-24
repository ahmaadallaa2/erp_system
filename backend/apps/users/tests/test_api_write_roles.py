from decimal import Decimal
from uuid import uuid4

from rest_framework import status
from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, Unit, Warehouse
from apps.partners.models import Partner
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import (
    ROLE_ACCOUNTANT,
    ROLE_ACCOUNTING_MANAGER,
    ROLE_AI_ADMIN,
    ROLE_AI_USER,
    ROLE_AUDITOR,
    ROLE_BRANCH_MANAGER,
    ROLE_COMPANY_ADMIN,
    ROLE_INVENTORY_MANAGER,
    ROLE_INVENTORY_USER,
    ROLE_PURCHASE_MANAGER,
    ROLE_PURCHASE_USER,
    ROLE_SALES_MANAGER,
    ROLE_SALES_USER,
    SYSTEM_ROLES,
    allowed_erp_actions,
    set_user_roles,
)

PARTNERS = "/api/partners/partners/"
PRODUCTS = "/api/inventory/products/"
WAREHOUSES = "/api/inventory/warehouses/"
UNITS = "/api/inventory/units/"
CATEGORIES = "/api/inventory/categories/"
BRANCHES = "/api/branches/"
STOCK = "/api/inventory/stock-transactions/"
STOCK_LINES = "/api/inventory/stock-movements/"
SALES = "/api/sales/invoices/"
SALES_LINES = "/api/sales/invoice-items/"
PURCHASES = "/api/purchases/invoices/"
PURCHASE_LINES = "/api/purchases/invoice-items/"
PAYMENTS = "/api/accounting/payments/"

MASTER_DATA = {PARTNERS, PRODUCTS, WAREHOUSES, UNITS, CATEGORIES}
DOCUMENTS = {STOCK, STOCK_LINES, SALES, SALES_LINES, PURCHASES, PURCHASE_LINES, PAYMENTS}
ALL = MASTER_DATA | DOCUMENTS | {BRANCHES}

# Written out by hand, not derived from roles.py: a change of the mapping must be a decision.
CREATE_AND_EDIT = {
    ROLE_COMPANY_ADMIN: ALL,
    ROLE_BRANCH_MANAGER: {PARTNERS, STOCK, STOCK_LINES, SALES, SALES_LINES, PURCHASES, PURCHASE_LINES},
    ROLE_SALES_USER: {PARTNERS, SALES, SALES_LINES},
    ROLE_SALES_MANAGER: {PARTNERS, SALES, SALES_LINES},
    ROLE_PURCHASE_USER: {PARTNERS, PURCHASES, PURCHASE_LINES},
    ROLE_PURCHASE_MANAGER: {PARTNERS, PURCHASES, PURCHASE_LINES},
    ROLE_INVENTORY_USER: {STOCK, STOCK_LINES},
    ROLE_INVENTORY_MANAGER: {PRODUCTS, WAREHOUSES, UNITS, CATEGORIES, STOCK, STOCK_LINES},
    ROLE_ACCOUNTANT: {PAYMENTS},
    ROLE_ACCOUNTING_MANAGER: {PAYMENTS},
    ROLE_AUDITOR: set(),
    ROLE_AI_USER: set(),
    ROLE_AI_ADMIN: set(),
}


class APIWriteRolesTestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Main Branch")
        self.user = self.create_user("user@example.com")

    def create_user(self, email, **fields):
        return User.objects.create_user(
            email=email,
            password="password",
            full_name="User",
            company=self.company,
            branch=self.branch,
            **fields,
        )

    def is_refused(self, method, url):
        """403 means the role check refused; 400 and 404 mean that it let the request in."""
        response = getattr(self.client, method)(url, {}, format="json")
        self.assertIn(response.status_code, {400, 403, 404}, f"{method} {url}: {response.data}")
        return response.status_code == status.HTTP_403_FORBIDDEN

    def assert_writes(self, user, create_and_edit, delete):
        self.client.force_authenticate(user)
        for url in ALL:
            detail = f"{url}{uuid4()}/"
            with self.subTest(url=url):
                self.assertEqual(self.is_refused("post", url), url not in create_and_edit, "create")
                self.assertEqual(self.is_refused("patch", detail), url not in create_and_edit, "edit")
                self.assertEqual(self.is_refused("put", detail), url not in create_and_edit, "replace")
                if url == BRANCHES:  # closed, never deleted
                    self.assertIn(self.client.delete(detail).status_code, {403, 405})
                else:
                    self.assertEqual(self.is_refused("delete", detail), url not in delete, "delete")

    def test_every_role(self):
        self.assertEqual(set(CREATE_AND_EDIT), set(SYSTEM_ROLES))
        for role, writable in CREATE_AND_EDIT.items():
            with self.subTest(role=role):
                set_user_roles(self.user, [role])
                delete = writable & DOCUMENTS
                if role == ROLE_COMPANY_ADMIN:
                    delete = ALL - {UNITS}  # units are shared by all companies
                self.assert_writes(self.user, writable, delete)

    def test_a_user_without_a_role_cannot_write(self):
        self.assert_writes(self.user, set(), set())

    def test_roles_add_up(self):
        set_user_roles(self.user, [ROLE_SALES_USER, ROLE_INVENTORY_USER])

        writable = {PARTNERS, SALES, SALES_LINES, STOCK, STOCK_LINES}
        self.assert_writes(self.user, writable, writable & DOCUMENTS)

    def test_company_admin_user_type_and_system_admin(self):
        self.assert_writes(self.create_user("admin@example.com", user_type="company_admin"), ALL, ALL - {UNITS})
        self.assert_writes(self.create_user("system@example.com", user_type="system_admin"), ALL, ALL)

    def test_branch_manager_does_not_post(self):
        set_user_roles(self.user, [ROLE_BRANCH_MANAGER])

        actions = allowed_erp_actions(self.user)

        self.assertIn("sales.invoice.create", actions)
        self.assertEqual([action for action in actions if action.endswith(".post")], [])

    def test_only_drafts_can_be_deleted(self):
        customer = Partner.objects.create(company=self.company, partner_type="customer", name="Customer")
        draft, posted = (
            SalesInvoice.objects.create(company=self.company, branch=self.branch, customer=customer)
            for _ in range(2)
        )
        SalesInvoice.objects.filter(pk=posted.pk).update(status="posted")
        set_user_roles(self.user, [ROLE_SALES_USER])
        self.client.force_authenticate(self.user)

        self.assertEqual(self.client.delete(f"{SALES}{draft.id}/").status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(self.client.delete(f"{SALES}{posted.id}/").status_code, status.HTTP_400_BAD_REQUEST)

    def test_editing_an_invoice_includes_removing_its_lines(self):
        invoice = SalesInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            customer=Partner.objects.create(company=self.company, partner_type="customer", name="Customer"),
        )
        item = SalesInvoiceItem.objects.create(
            invoice=invoice,
            product=Product.objects.create(
                company=self.company,
                category=Category.objects.create(company=self.company, name="Main"),
                unit=Unit.objects.create(name="Piece", short_name="PCS"),
                name="Product",
            ),
            quantity=Decimal("1.00"),
            unit_price=Decimal("10.00"),
        )
        self.client.force_authenticate(self.user)
        url = f"{SALES_LINES}{item.id}/"

        self.assertEqual(self.client.delete(url).status_code, status.HTTP_403_FORBIDDEN)
        set_user_roles(self.user, [ROLE_SALES_USER])
        self.assertEqual(self.client.delete(url).status_code, status.HTTP_204_NO_CONTENT)

    def test_branch_user_writes_only_the_warehouses_of_the_own_branch(self):
        other_branch = Branch.objects.create(company=self.company, name="Second Branch")
        own, other = (
            f"{WAREHOUSES}{Warehouse.objects.create(company=self.company, branch=branch, name='WH').id}/"
            for branch in (self.branch, other_branch)
        )
        self.client.force_authenticate(self.user)

        set_user_roles(self.user, [ROLE_INVENTORY_MANAGER])
        self.assertEqual(self.client.get(other).status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.patch(own, {"name": "New"}).status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.patch(other, {"name": "New"}).status_code, status.HTTP_403_FORBIDDEN)

        set_user_roles(self.user, [ROLE_COMPANY_ADMIN])
        self.assertEqual(self.client.patch(other, {"name": "New"}).status_code, status.HTTP_200_OK)
