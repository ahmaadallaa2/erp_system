from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounting.models import Account
from apps.core.models.company import Branch, Company
from apps.inventory.models import Warehouse
from apps.partners.models import Partner
from apps.users.models import User
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_BRANCH_MANAGER, ROLE_COMPANY_ADMIN, set_user_roles

SALES = "/api/sales/invoices/"
PURCHASES = "/api/purchases/invoices/"
PAYMENTS = "/api/accounting/payments/"
BRANCHES = "/api/branches/"


class DocumentBranchAPITestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Branch A")
        self.second_branch = Branch.objects.create(company=self.company, name="Branch B")
        self.closed_branch = Branch.objects.create(company=self.company, name="Branch C", is_active=False)
        other_company = Company.objects.create(name="Other Company")
        self.foreign_branch = Branch.objects.create(company=other_company, name="Foreign")

        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="A")
        self.second_warehouse = Warehouse.objects.create(
            company=self.company, branch=self.second_branch, name="B"
        )
        partner = Partner.objects.create(company=self.company, partner_type="both", name="Partner")
        account = Account.objects.get(company=self.company, code="1002", is_deleted=False)
        self.payloads = {
            SALES: {"customer": str(partner.id)},
            PURCHASES: {"supplier": str(partner.id), "warehouse": str(self.second_warehouse.id)},
            PAYMENTS: {
                "partner": str(partner.id),
                "payment_type": "inbound",
                "payment_method": "cash",
                "account": str(account.id),
                "amount": "10.00",
            },
        }

        self.admin = self.create_user("admin@example.com", None, [ROLE_COMPANY_ADMIN])
        self.member = self.create_user(
            "member@example.com", self.second_branch, [ROLE_BRANCH_MANAGER, ROLE_ACCOUNTANT]
        )

    def create_user(self, email, branch, roles):
        user = User.objects.create_user(
            email=email, password="password", full_name="User", company=self.company, branch=branch
        )
        set_user_roles(user, roles)
        return user

    def create(self, url, **extra):
        return self.client.post(url, {**self.payloads[url], **extra}, format="json")

    def test_admin_without_a_branch_chooses_one(self):
        self.client.force_authenticate(self.admin)
        for url in self.payloads:
            with self.subTest(url=url):
                response = self.create(url, branch=str(self.second_branch.id))

                self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
                self.assertEqual(response.data["branch"], self.second_branch.id)
                self.assertEqual(response.data["company"], self.company.id)

    def test_admin_without_a_branch_must_choose(self):
        self.client.force_authenticate(self.admin)
        for url in self.payloads:
            with self.subTest(url=url):
                response = self.create(url)

                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("branch", response.data)

    def test_branch_must_belong_to_the_company_and_be_active(self):
        self.client.force_authenticate(self.admin)
        for url in self.payloads:
            for branch in (self.foreign_branch, self.closed_branch):
                with self.subTest(url=url, branch=branch.name):
                    response = self.create(url, branch=str(branch.id))

                    self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                    self.assertIn("branch", response.data)

    def test_branch_user_gets_the_own_branch_and_no_other(self):
        self.client.force_authenticate(self.member)
        for url in self.payloads:
            with self.subTest(url=url):
                default = self.create(url)
                other = self.create(url, branch=str(self.branch.id))

                self.assertEqual(default.status_code, status.HTTP_201_CREATED, default.data)
                self.assertEqual(default.data["branch"], self.second_branch.id)
                self.assertEqual(other.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("branch", other.data)

    def test_branch_is_fixed_after_creation(self):
        self.client.force_authenticate(self.admin)
        for url in self.payloads:
            with self.subTest(url=url):
                detail = f"{url}{self.create(url, branch=str(self.second_branch.id)).data['id']}/"

                moved = self.client.patch(detail, {"branch": str(self.branch.id)}, format="json")
                same = self.client.patch(
                    detail, {"branch": str(self.second_branch.id), "notes": "Edited"}, format="json"
                )

                self.assertEqual(moved.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertEqual(same.status_code, status.HTTP_200_OK, same.data)

    def test_warehouse_must_be_in_the_branch_of_the_invoice(self):
        self.client.force_authenticate(self.admin)
        for url in (SALES, PURCHASES):
            with self.subTest(url=url):
                response = self.create(
                    url, branch=str(self.second_branch.id), warehouse=str(self.warehouse.id)
                )

                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("warehouse", response.data)

    def test_branch_list_follows_the_scope_of_the_user(self):
        nobody = self.create_user("nobranch@example.com", None, [])
        expected = (
            (self.admin, {self.branch.id, self.second_branch.id, self.closed_branch.id}),
            (self.member, {self.second_branch.id}),
            (nobody, set()),
        )
        for user, branches in expected:
            with self.subTest(user=user.email):
                self.client.force_authenticate(user)
                response = self.client.get(BRANCHES)

                self.assertEqual(response.status_code, status.HTTP_200_OK)
                self.assertEqual({row["id"] for row in response.data}, {str(pk) for pk in branches})
        self.assertEqual(self.client.post(BRANCHES, {}).status_code, status.HTTP_405_METHOD_NOT_ALLOWED)
