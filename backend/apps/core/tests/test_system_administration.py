"""The system administration: only system admins, and nothing that a company cannot go on with (ADR-0019)."""

import os
from datetime import date
from unittest.mock import patch
from urllib.parse import quote

from django.core.management import call_command
from django.test import override_settings
from django.utils.html import escapejs

from apps.accounting.models import Account, Payment
from apps.core.models import AuditLog, Branch, Company, FiscalYear, Sequence
from apps.core.services.system import NUMBERED
from apps.core.tests.erp import ErpTestCase
from apps.users.models import User
from apps.users.roles import ROLE_ACCOUNTING_MANAGER, ROLE_AUDITOR, ROLE_INVENTORY_MANAGER, ROLE_SALES_USER
from apps.zatca.services import qr_of

API = "/api/system/"
NEW = {
    "name": "Gulf Trading", "tax_number": "300000000000003", "branch_name": "Riyadh", "admin_name": "Sara",
    "admin_email": "sara@gulf.example", "admin_password": "a-Good-one-812",
}  # fmt: skip


class SystemTestCase(ErpTestCase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.root = User.objects.create_user(
            email="root@example.com", password="a-Good-one-812", full_name="Root", user_type="system_admin"
        )

    def setUp(self):
        self.client.force_authenticate(self.root)

    def send(self, method, path, body=None):
        return getattr(self.client, method)(API + path, body, format="json")


class AccessTests(SystemTestCase):
    def test_nobody_else_gets_in(self):
        paths = [
            ("get", "companies/"), ("post", "companies/"), ("get", f"companies/{self.company.pk}/"),
            ("patch", f"companies/{self.company.pk}/"), ("get", f"companies/{self.company.pk}/years/"),
            ("post", f"companies/{self.company.pk}/years/"), ("get", f"companies/{self.company.pk}/numbers/"),
            ("put", f"companies/{self.company.pk}/numbers/"), ("post", "docs/"),
        ]  # fmt: skip
        for user in (self.admin, self.person("auditor", ROLE_AUDITOR), self.person("books", ROLE_ACCOUNTING_MANAGER)):
            self.client.force_authenticate(user)
            for method, path in paths:
                with self.subTest(user=user.email, method=method, path=path):
                    self.assertEqual(self.send(method, path, {}).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.send("get", "companies/").status_code, 401)

    def test_the_permission_reaches_a_system_admin_without_a_company(self):
        self.assertEqual(self.client.get("/api/auth/me/").data["permissions"], ["core.system.manage"])
        self.client.force_authenticate(self.admin)
        self.assertNotIn("core.system.manage", self.client.get("/api/auth/me/").data["permissions"])

    def test_the_first_system_admin_comes_from_the_command_line(self):
        with patch.dict(os.environ, {"DJANGO_SUPERUSER_PASSWORD": "a-Good-one-812"}):
            call_command("createsuperuser", email="first@example.com", full_name="First", interactive=False)
        user = User.objects.get(email="first@example.com")
        self.assertEqual(user.user_type, "system_admin")
        listed = self.client.get("/api/auth/users/", {"user_type": "system_admin"}).data
        self.assertEqual({row["email"] for row in listed}, {"root@example.com", "first@example.com"})

    def test_a_system_admin_cannot_lock_everybody_out(self):
        path = f"/api/auth/users/{self.root.pk}/"
        for change in ({"is_active": False}, {"user_type": "employee"}):
            self.assertEqual(self.client.patch(path, change, format="json").status_code, 400)
        self.assertEqual(self.client.patch(path, {"full_name": "Root 2"}, format="json").status_code, 200)

    def test_the_admin_site_is_gone(self):
        for path in ("/admin/", "/admin/login/", "/admin/users/user/"):
            self.assertEqual(self.client.get(path).status_code, 404)
        self.assertEqual(self.client.get("/").json()["status"], "ok")


class CompanyTests(SystemTestCase):
    def test_a_new_company_can_work_at_once(self):
        reply = self.send("post", "companies/", NEW)
        self.assertEqual(reply.status_code, 201, reply.data)
        self.assertEqual((reply.data["branches"], reply.data["users"]), (1, 1))
        self.assertNotIn("admin_password", reply.data)
        company = Company.objects.get(pk=reply.data["id"])
        self.assertTrue(Account.objects.filter(company=company, code="4001").exists())

        self.client.force_authenticate(None)
        signed_in = self.client.post(
            "/api/auth/login/", {"email": NEW["admin_email"], "password": NEW["admin_password"]}, format="json"
        )
        self.assertEqual(signed_in.status_code, 200)
        self.assertEqual(signed_in.data["user"]["company_id"], str(company.pk))
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {signed_in.data['access']}")
        self.assertIn("sales.invoice.post", signed_in.data["user"]["permissions"])
        branches = self.client.get("/api/branches/").data
        self.assertEqual([branch["name"] for branch in branches], ["Riyadh"])

    def test_all_or_nothing(self):
        before = Company.objects.count()
        for change, field in (
            ({"admin_password": "123"}, "admin_password"),
            ({"admin_email": self.admin.email.upper()}, "admin_email"),
            ({"name": " company "}, "name"),
            ({"branch_name": ""}, "branch_name"),
        ):
            with self.subTest(field=field):
                reply = self.send("post", "companies/", {**NEW, **change})
                self.assertEqual(reply.status_code, 400)
                self.assertEqual(list(reply.data), [field])
        self.assertEqual((Company.objects.count(), Branch.objects.filter(name="Riyadh").count()), (before, 1))

    def test_legal_details_change_and_are_logged_for_the_company(self):
        path = f"companies/{self.company.pk}/"
        reply = self.send("patch", path, {"name": "Company Ltd", "commercial_record": "1010"})
        self.assertEqual(reply.status_code, 200, reply.data)
        self.assertEqual(self.send("delete", path).status_code, 405)
        self.client.force_authenticate(self.admin)
        rows = self.client.get("/api/activity/", {"kind": "company"}).data["rows"]
        self.assertEqual((rows[0]["user_name"], rows[0]["name"]), ("Root", "Company Ltd"))

    def test_the_counts_leave_out_what_is_closed(self):
        self.person("gone").soft_delete()
        Branch.objects.create(company=self.company, name="Jeddah")
        row = next(r for r in self.send("get", "companies/").data if r["id"] == str(self.company.pk))
        self.assertEqual((row["branches"], row["users"]), (2, 1))


class FiscalYearTests(SystemTestCase):
    YEAR = {"name": "2026", "start_date": "2026-01-01", "end_date": "2026-12-31"}

    def test_a_closed_year_stops_posting_and_opens_again(self):
        path = f"companies/{self.company.pk}/years/"
        year = self.send("post", path, self.YEAR)
        self.assertEqual(year.status_code, 201, year.data)
        one = f"years/{year.data['id']}/"
        self.assertEqual(self.send("patch", one, {"is_closed": True}).status_code, 200)

        self.client.force_authenticate(self.admin)
        invoice = self.sale(post=False)
        post = f"/api/sales/invoices/{invoice.pk}/post/"
        self.assertEqual(self.client.post(post).status_code, 400)
        self.assertEqual(self.client.get("/api/activity/", {"kind": "fiscal_year"}).data["rows"][0]["name"], "2026")

        self.client.force_authenticate(self.root)
        self.assertEqual(self.send("patch", one, {"is_closed": False}).status_code, 200)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post(post).status_code, 200)

    def test_years_do_not_share_days_or_names(self):
        FiscalYear.objects.create(company=self.company, name="2026", start_date=date(2026, 1, 1), end_date=date(2026, 12, 31))
        other = Company.objects.create(name="Other")
        path = f"companies/{self.company.pk}/years/"
        for change, field in (
            ({}, "name"),
            ({"name": "2026/27", "start_date": "2026-12-31", "end_date": "2027-12-30"}, "start_date"),
            ({"name": "2027", "start_date": "2027-12-31", "end_date": "2027-01-01"}, "end_date"),
        ):
            reply = self.send("post", path, {**self.YEAR, **change})
            self.assertEqual((reply.status_code, list(reply.data)), (400, [field]))
        self.assertEqual(self.send("post", f"companies/{other.pk}/years/", self.YEAR).status_code, 201)
        self.assertEqual(len(self.send("get", path).data), 1)


class NumberingTests(SystemTestCase):
    @property
    def path(self):
        return f"companies/{self.company.pk}/numbers/"

    def next_of(self, kind):
        return next(r for r in self.send("get", self.path).data if r["kind"] == kind and r["branch"] == str(self.branch.pk))

    def test_the_kinds_are_the_ones_the_documents_use(self):
        """The keys and prefixes are written in the models too: a document must follow the number that was set here."""
        for kind in NUMBERED:
            reply = self.send("put", self.path, {"branch": self.branch.pk, "kind": kind, "next": 1501})
            self.assertEqual(reply.status_code, 200, reply.data)
        cash = Account.objects.get(company=self.company, code="1002")
        payment = {"company": self.company, "branch": self.branch, "account": cash, "amount": 5, "date": "2026-10-10", "payment_method": "cash"}
        numbers = {
            "sales": self.sale(post=False).invoice_number,
            "purchases": self.purchase(post=False).invoice_number,
            "receipts": Payment.objects.create(partner=self.customer, payment_type="inbound", **payment).voucher_number,
            "payouts": Payment.objects.create(partner=self.supplier, payment_type="outbound", **payment).voucher_number,
        }
        self.assertEqual(numbers, {kind: f"{prefix}01501" for kind, (_, prefix, _) in NUMBERED.items()})
        self.assertEqual({kind: self.next_of(kind)["next"] for kind in NUMBERED}, dict.fromkeys(NUMBERED, 1502))

    def test_a_number_that_may_be_taken_is_refused(self):
        self.sale(post=False)
        self.assertEqual(self.next_of("sales")["text"], "SINV-00002")
        body = {"branch": self.branch.pk, "kind": "sales"}
        reply = self.send("put", self.path, {**body, "next": 1})
        self.assertEqual((reply.status_code, list(reply.data)), (400, ["next"]))
        self.assertEqual(Sequence.objects.get(key=f"sinv_branch_{self.branch.pk}").current_value, 1)
        self.assertEqual(self.send("put", self.path, {**body, "next": 40}).status_code, 200)
        log = AuditLog.objects.filter(company=self.company, changes__has_key="current_value").get()
        self.assertEqual(log.changes["current_value"], {"old": "SINV-00002", "new": "SINV-00040"})
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get("/api/activity/", {"kind": "numbering"}).data["rows"][0]["user_name"], "Root")

    def test_a_branch_of_another_company_is_not_found(self):
        branch = Branch.objects.create(company=Company.objects.create(name="Other"), name="Far")
        body = {"branch": branch.pk, "kind": "sales", "next": 9}
        self.assertEqual(self.send("put", self.path, body).status_code, 404)


class CurrencyTests(SystemTestCase):
    def test_companies_in_three_countries(self):
        """Each user gets the currency of their own company, and only the Saudi company is offered e-invoicing."""
        for number, (currency, rate, zatca) in enumerate((("SAR", "15.00", True), ("EGP", "14.00", False), ("EUR", "0.00", False))):
            with self.subTest(currency=currency):
                body = {**NEW, "name": f"Company {currency}", "admin_email": f"a{number}@x.example", "currency": currency}
                self.client.force_authenticate(self.root)
                reply = self.send("post", "companies/", body)
                self.assertEqual((reply.status_code, reply.data["currency"]), (201, currency), reply.data)
                self.client.force_authenticate(User.objects.get(email=body["admin_email"]))
                me = self.client.get("/api/auth/me/").data
                self.assertEqual((me["currency"], "zatca.unit.manage" in me["permissions"]), (currency, zatca))
                self.assertEqual(self.client.get("/api/zatca/unit/").status_code, 200 if zatca else 403)
                self.assertEqual(self.client.get("/api/company/").data["vat_rate"], rate)

    def test_it_changes_only_while_nothing_is_posted(self):
        path = f"companies/{self.company.pk}/"
        self.assertEqual(self.send("patch", path, {"currency": "KWD"}).status_code, 400)  # three decimals
        own = Company.objects.create(name="Empty")
        reply = self.send("patch", f"companies/{own.pk}/", {"currency": "EGP"})
        self.assertEqual((reply.status_code, reply.data["currency"], reply.data["currency_fixed"]), (200, "EGP", False))
        self.client.force_authenticate(self.admin)
        self.sale()
        self.client.force_authenticate(self.root)
        reply = self.send("patch", path, {"currency": "EGP"})
        self.assertEqual((reply.status_code, list(reply.data)), (400, ["currency"]))
        reply = self.send("patch", path, {"currency": "SAR", "phone": "1"})  # the form sends every field back
        self.assertEqual((reply.status_code, reply.data["currency_fixed"]), (200, True))

    def test_a_company_admin_cannot_change_it(self):
        self.client.force_authenticate(self.admin)
        reply = self.client.patch("/api/company/", {"currency": "EGP", "phone": "1"}, format="json")
        self.assertEqual((reply.status_code, reply.data["currency"]), (200, "SAR"))

    def test_no_zatca_code_on_paper_elsewhere(self):
        self.client.force_authenticate(self.admin)
        invoice = self.sale()
        invoice.company.vat_registered, invoice.company.tax_number = True, "300000000000003"
        self.assertTrue(qr_of(invoice))
        invoice.company.currency = "EGP"
        self.assertEqual(qr_of(invoice), "")


class DocsLinkTests(SystemTestCase):
    def test_the_link_opens_the_reference_without_a_token(self):
        path = self.send("post", "docs/").data["path"]
        self.client.force_authenticate(None)
        page = self.client.get(path)
        self.assertEqual(page.status_code, 200)
        key = path.split("?")[1]
        self.assertIn(escapejs(quote(key.split("=")[1])), page.content.decode())  # the page reads the schema with the same key
        self.assertEqual(self.client.get(f"/api/schema/?{key}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/schema/?{key}x").status_code, 401)

    @override_settings(API_DOCS_ENABLED=False)
    def test_a_server_without_a_reference_says_so(self):
        self.assertIsNone(self.send("post", "docs/").data["path"])


class ReorderPointTests(ErpTestCase):
    def test_who_keeps_the_products_sets_it_and_nothing_else(self):
        balance = self.product.stock_balances.get()
        path = f"/api/inventory/stock-balances/{balance.pk}/"
        keeper, seller = self.person("keeper", ROLE_INVENTORY_MANAGER), self.person("seller", ROLE_SALES_USER)
        reply = self.as_user(keeper).patch(path, {"reorder_point": "120", "quantity": "5"}, format="json")
        self.assertEqual((reply.status_code, reply.data["reorder_point"], reply.data["quantity"]), (200, "120.00", "100.00"))
        low = self.client.get("/api/inventory/stock-balances/", {"low_stock": "true"}).data
        self.assertEqual(len(low), 1)
        self.assertEqual(self.client.patch(path, {"reorder_point": "-1"}, format="json").status_code, 400)
        self.assertEqual(self.as_user(seller).patch(path, {"reorder_point": "1"}, format="json").status_code, 403)
        self.assertEqual(self.as_user(keeper).put(path, {"reorder_point": "1"}, format="json").status_code, 405)

    def test_only_in_the_own_branch(self):
        far = Branch.objects.create(company=self.company, name="Far")
        keeper = self.person("keeper", ROLE_INVENTORY_MANAGER, branch=far)
        path = f"/api/inventory/stock-balances/{self.product.stock_balances.get().pk}/"
        self.assertEqual(self.as_user(keeper).patch(path, {"reorder_point": "1"}, format="json").status_code, 404)
