from uuid import uuid4

from rest_framework import status
from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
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
    set_user_roles,
)

PARTNERS = {
    "/api/partners/partners/",
    "/api/partners/partners/customers/",
    "/api/partners/partners/suppliers/",
}
STOCK_LOOKUP = {
    "/api/inventory/products/",
    "/api/inventory/categories/",
    "/api/inventory/warehouses/",
    "/api/inventory/stock-balances/",
    "/api/inventory/reports/warehouse-balances/",
}
STOCK_DOCUMENTS = {
    "/api/inventory/stock-transactions/",
    "/api/inventory/stock-movements/",
    "/api/inventory/reports/product-movements/",
}
SALES = {"/api/sales/invoices/", "/api/sales/invoice-items/"}
PURCHASES = {"/api/purchases/invoices/", "/api/purchases/invoice-items/"}
ACCOUNTING = {
    "/api/accounting/payments/",
    "/api/accounting/accounts/",
    "/api/accounting/journal-entries/",
    f"/api/accounting/journal-entries/{uuid4()}/",
}
SUMMARY = {"/api/dashboard/summary/"}
COMPANY = {"/api/company/"}
OPEN = {"/api/dashboard/", "/api/branches/", "/api/inventory/units/", "/api/auth/me/"}
ALL = PARTNERS | STOCK_LOOKUP | STOCK_DOCUMENTS | SALES | PURCHASES | ACCOUNTING | SUMMARY | COMPANY

# Written out by hand, not derived from roles.py: a change of the mapping must be a decision.
READABLE = {
    ROLE_COMPANY_ADMIN: ALL,
    ROLE_BRANCH_MANAGER: ALL - COMPANY,
    ROLE_AUDITOR: ALL,
    ROLE_SALES_USER: PARTNERS | STOCK_LOOKUP | SALES,
    ROLE_SALES_MANAGER: PARTNERS | STOCK_LOOKUP | SALES,
    ROLE_PURCHASE_USER: PARTNERS | STOCK_LOOKUP | PURCHASES,
    ROLE_PURCHASE_MANAGER: PARTNERS | STOCK_LOOKUP | PURCHASES,
    ROLE_INVENTORY_USER: STOCK_LOOKUP | STOCK_DOCUMENTS,
    ROLE_INVENTORY_MANAGER: STOCK_LOOKUP | STOCK_DOCUMENTS,
    ROLE_ACCOUNTANT: PARTNERS | SALES | PURCHASES | ACCOUNTING,
    ROLE_ACCOUNTING_MANAGER: PARTNERS | SALES | PURCHASES | ACCOUNTING,
    ROLE_AI_USER: set(),
    ROLE_AI_ADMIN: set(),
}

SECTIONS = {
    "sales": SALES,
    "purchases": PURCHASES,
    "inventory": STOCK_LOOKUP,
    "stock_transactions": STOCK_DOCUMENTS,
    "payments": ACCOUNTING,
}


class APIReadRolesTestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Main Branch")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="password",
            full_name="User",
            company=self.company,
            branch=self.branch,
        )

    def assert_reads(self, user, readable):
        self.client.force_authenticate(user)
        for url in ALL:
            with self.subTest(url=url):
                code = self.client.get(url).status_code
                self.assertIn(code, {200, 403, 404})
                self.assertEqual(code != status.HTTP_403_FORBIDDEN, url in readable)
        for url in OPEN:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, status.HTTP_200_OK)

    def assert_sections(self, readable):
        dashboard = self.client.get("/api/dashboard/").data
        shown = {name for name in SECTIONS if dashboard[name] is not None}
        self.assertEqual(shown, {name for name, urls in SECTIONS.items() if urls <= readable})

    def test_every_role(self):
        self.assertEqual(set(READABLE), set(SYSTEM_ROLES))
        for role, readable in READABLE.items():
            with self.subTest(role=role):
                set_user_roles(self.user, [role])
                self.assert_reads(self.user, readable)
                self.assert_sections(readable)

    def test_a_user_without_a_role_reads_only_the_open_endpoints(self):
        self.assert_reads(self.user, set())
        self.assert_sections(set())

    def test_roles_add_up(self):
        set_user_roles(self.user, [ROLE_SALES_USER, ROLE_INVENTORY_USER])

        readable = PARTNERS | STOCK_LOOKUP | SALES | STOCK_DOCUMENTS
        self.assert_reads(self.user, readable)
        self.assert_sections(readable)

    def test_company_admin_user_type(self):
        admin = User.objects.create_user(
            email="admin@example.com",
            password="password",
            full_name="Admin",
            company=self.company,
            user_type="company_admin",
        )
        self.assert_reads(admin, ALL)
        self.assert_sections(ALL)

    def test_single_records_follow_the_same_rule(self):
        set_user_roles(self.user, [ROLE_SALES_USER])
        self.client.force_authenticate(self.user)

        for url, code in (
            ("/api/sales/invoices/", status.HTTP_404_NOT_FOUND),
            ("/api/purchases/invoices/", status.HTTP_403_FORBIDDEN),
            ("/api/accounting/payments/", status.HTTP_403_FORBIDDEN),
        ):
            self.assertEqual(self.client.get(f"{url}{uuid4()}/").status_code, code, url)
