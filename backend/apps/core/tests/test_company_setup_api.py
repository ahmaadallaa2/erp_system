from rest_framework.test import APITestCase

from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, Unit
from apps.users.models import User
from apps.users.roles import ROLE_AUDITOR, ROLE_BRANCH_MANAGER, set_user_roles

BRANCHES = "/api/branches/"
CATEGORIES = "/api/inventory/categories/"
COMPANY = "/api/company/"


class CompanySetupTestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.other = Company.objects.create(name="Other Company")
        self.branch = Branch.objects.create(company=self.company, name="Main")
        self.admin = self.create_user("admin@example.com", user_type="company_admin")
        self.client.force_authenticate(self.admin)

    def create_user(self, email, **fields):
        return User.objects.create_user(
            email=email, password="password", full_name="User", company=self.company, **fields
        )


class BranchAPITests(CompanySetupTestCase):
    def test_create_generates_the_code_and_uses_the_users_company(self):
        response = self.client.post(
            BRANCHES, {"name": "Jeddah", "company": str(self.other.pk), "code": "X", "phone": "1"}, format="json"
        )

        self.assertEqual(response.status_code, 201, response.data)
        branch = Branch.objects.get(pk=response.data["id"])
        self.assertEqual((branch.company, branch.code, branch.phone), (self.company, "BR-002", "1"))

    def test_create_skips_a_code_that_was_typed_by_hand(self):
        Branch.objects.create(company=self.company, name="Typed", code="BR-002")

        response = self.client.post(BRANCHES, {"name": "Next"}, format="json")

        self.assertEqual((response.status_code, response.data["code"]), (201, "BR-003"))

    def test_rename_and_close(self):
        url = f"{BRANCHES}{self.branch.pk}/"
        response = self.client.patch(url, {"name": "Head office", "is_active": False}, format="json")

        self.assertEqual(response.status_code, 200, response.data)
        self.branch.refresh_from_db()
        self.assertEqual((self.branch.name, self.branch.is_active), ("Head office", False))
        self.assertEqual(self.client.delete(url).status_code, 405)

    def test_a_branch_of_another_company_is_not_found(self):
        foreign = Branch.objects.create(company=self.other, name="Foreign")
        url = f"{BRANCHES}{foreign.pk}/"

        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertEqual(self.client.patch(url, {"name": "Mine"}, format="json").status_code, 404)

    def test_a_branch_user_reads_only_the_own_branch(self):
        second = Branch.objects.create(company=self.company, name="Second")
        user = self.create_user("bm@example.com", branch=self.branch)
        set_user_roles(user, [ROLE_BRANCH_MANAGER])
        self.client.force_authenticate(user)

        self.assertEqual(self.client.get(f"{BRANCHES}{self.branch.pk}/").status_code, 200)
        self.assertEqual(self.client.get(f"{BRANCHES}{second.pk}/").status_code, 404)
        self.assertEqual(
            self.client.patch(f"{BRANCHES}{self.branch.pk}/", {"name": "X"}, format="json").status_code, 403
        )


class CategoryAPITests(CompanySetupTestCase):
    def create(self, **data):
        return self.client.post(CATEGORIES, data, format="json")

    def test_tree(self):
        parent = self.create(name="Tools")
        child = self.create(name="Drills", parent=parent.data["id"])

        self.assertEqual((parent.status_code, child.status_code), (201, 201))
        rows = {row["name"]: row["parent"] for row in self.client.get(CATEGORIES).data}
        self.assertEqual({name: parent and str(parent) for name, parent in rows.items()},
                         {"Tools": None, "Drills": parent.data["id"]})

    def test_the_same_name_is_refused_at_the_same_level_only(self):
        parent = self.create(name="Tools").data["id"]

        self.assertIn("name", self.create(name="Tools").data)
        self.assertEqual(self.create(name="Tools", parent=parent).status_code, 201)
        self.assertEqual(self.create(name="Tools", parent=parent).status_code, 400)
        self.assertEqual(self.client.patch(f"{CATEGORIES}{parent}/", {"name": "Tools"}, format="json").status_code, 200)

    def test_a_loop_is_refused(self):
        a = self.create(name="A").data["id"]
        b = self.create(name="B", parent=a).data["id"]
        c = self.create(name="C", parent=b).data["id"]

        for parent in (a, c):
            response = self.client.patch(f"{CATEGORIES}{a}/", {"parent": parent}, format="json")
            self.assertEqual(response.status_code, 400, response.data)

    def test_another_company_is_out_of_reach(self):
        foreign = Category.objects.create(company=self.other, name="Foreign")

        self.assertEqual(self.client.get(CATEGORIES).data, [])
        self.assertEqual(self.client.get(f"{CATEGORIES}{foreign.pk}/").status_code, 404)
        self.assertIn("parent", self.create(name="Mine", parent=str(foreign.pk)).data)

    def test_delete_is_refused_while_in_use(self):
        parent = self.create(name="Tools").data["id"]
        child = self.create(name="Drills", parent=parent).data["id"]
        unit = Unit.objects.create(name="Piece", short_name="pc")
        product = Product.objects.create(company=self.company, name="Drill", unit=unit, category_id=child)

        self.assertEqual(self.client.delete(f"{CATEGORIES}{parent}/").status_code, 400)
        self.assertEqual(self.client.delete(f"{CATEGORIES}{child}/").status_code, 400)
        product.delete()
        self.assertEqual(self.client.delete(f"{CATEGORIES}{child}/").status_code, 204)
        self.assertEqual(self.client.delete(f"{CATEGORIES}{parent}/").status_code, 204)
        self.assertEqual(self.client.get(CATEGORIES).data, [])


class CompanyAPITests(CompanySetupTestCase):
    def test_company_admin_and_auditor_read_their_own_company(self):
        auditor = self.create_user("auditor@example.com")
        set_user_roles(auditor, [ROLE_AUDITOR])
        for user in (self.admin, auditor):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(COMPANY).data["id"], str(self.company.pk))

        self.assertEqual(self.client.patch(COMPANY, {"phone": "1"}, format="json").status_code, 403)

    def test_company_admin_changes_the_contact_details_only(self):
        response = self.client.patch(
            COMPANY, {"name": "Test Company", "tax_number": "", "phone": "0501"}, format="json"
        )
        self.assertEqual((response.status_code, response.data["phone"]), (200, "0501"), response.data)

        for field in ("name", "tax_number", "commercial_record"):
            with self.subTest(field=field):
                response = self.client.patch(COMPANY, {field: "X", "phone": "0999"}, format="json")
                self.assertEqual(response.status_code, 403)
        self.company.refresh_from_db()
        self.assertEqual((self.company.name, self.company.phone), ("Test Company", "0501"))

    def test_system_admin_updates_it(self):
        self.client.force_authenticate(self.create_user("system@example.com", user_type="system_admin"))

        response = self.client.patch(COMPANY, {"tax_number": "300000000000003"}, format="json")

        self.assertEqual(response.status_code, 200, response.data)
        self.company.refresh_from_db()
        self.other.refresh_from_db()
        self.assertEqual((self.company.tax_number, self.other.tax_number), ("300000000000003", None))
