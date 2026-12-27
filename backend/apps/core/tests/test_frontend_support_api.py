"""What the frontend pages read besides the basic endpoints: names on documents, filters, own profile."""

from decimal import Decimal

from django.core.cache import cache
from rest_framework.test import APITestCase

from apps.accounting.models import Account, Payment
from apps.accounting.services.payment_service import PaymentService
from apps.core.models.company import Branch, Company
from apps.inventory.models import Product, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem
from apps.users.models import User
from apps.users.roles import ROLE_ACCOUNTANT, ROLE_COMPANY_ADMIN, ROLE_PURCHASE_USER, ROLE_SALES_USER, assign_role


class FrontendSupportTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.company = Company.objects.create(name="Company")
        self.branch = Branch.objects.create(company=self.company, name="Riyadh")
        self.other_branch = Branch.objects.create(company=self.company, name="Jeddah")
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="Main")
        self.unit = Unit.objects.create(name="Piece", short_name="pc")
        self.product = Product.objects.create(
            company=self.company, unit=self.unit, name="Pump", barcode="6281", product_type="service"
        )
        self.partner = Partner.objects.create(
            company=self.company, partner_type="both", name="شركة الأمل", phone="0501234567"
        )

        self.group = Account.objects.create(
            company=self.company, code="1100", name="Current", account_type="asset", normal_balance="debit",
            is_postable=False,
        )
        self.cash = self.account("1110", "Cash", "asset", "debit", parent=self.group)
        self.account("1130", "Receivable", "asset", "debit")
        self.account("2110", "Payable", "liability", "credit")

    def account(self, code, name, account_type, normal_balance, parent=None):
        account, _ = Account.objects.get_or_create(
            company=self.company,
            code=code,
            defaults={
                "name": name, "account_type": account_type, "normal_balance": normal_balance, "parent": parent,
            },
        )
        return account

    def sign_in(self, role, branch=None, user_type="employee"):
        user = User.objects.create_user(
            email=f"{role}@example.com", password="old-Secret-1", full_name=role, company=self.company,
            branch=branch, user_type=user_type,
        )
        assign_role(user, role)
        self.client.force_authenticate(user)
        return user

    def sales_invoice(self, total="100.00", status="posted", paid="0.00", branch=None):
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=branch or self.branch, customer=self.partner,
            warehouse=self.warehouse if branch is None else None,
        )
        SalesInvoiceItem.objects.create(
            invoice=invoice, product=self.product, quantity=Decimal("1"), unit_price=Decimal(total)
        )
        SalesInvoice.objects.filter(pk=invoice.pk).update(status=status, amount_paid=Decimal(paid))
        invoice.refresh_from_db()
        return invoice

    def payment(self, amount="60.00", branch=None):
        payment = Payment.objects.create(
            company=self.company, branch=branch or self.branch, partner=self.partner, payment_type="inbound",
            payment_method="cash", account=self.cash, amount=Decimal(amount), reference="CHQ-٧",
        )
        PaymentService.post_payment(payment)
        return payment

    def test_accountant_reads_product_names_on_an_invoice_but_not_the_products(self):
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        invoice = self.sales_invoice()

        data = self.client.get(f"/api/sales/invoices/{invoice.pk}/").data

        self.assertEqual((data["branch_name"], data["warehouse_name"]), ("Riyadh", "Main"))
        self.assertEqual(data["items"][0]["product_name"], "Pump")
        self.assertEqual(data["items"][0]["unit_name"], "Piece")
        self.assertEqual(data["items"][0]["product_type"], "service")
        self.assertEqual(self.client.get("/api/inventory/products/").status_code, 403)

    def test_unpaid_filter_keeps_posted_invoices_with_an_amount_due(self):
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        part = self.sales_invoice(paid="40.00")
        self.sales_invoice(paid="100.00")
        self.sales_invoice(status="draft")

        rows = self.client.get("/api/sales/invoices/?unpaid=true").data

        self.assertEqual([row["id"] for row in rows], [str(part.pk)])

    def test_changing_only_the_shipping_cost_updates_the_total_of_a_purchase_draft(self):
        self.sign_in(ROLE_PURCHASE_USER, self.branch)
        invoice = PurchaseInvoice.objects.create(
            company=self.company, branch=self.branch, supplier=self.partner, warehouse=self.warehouse
        )
        PurchaseInvoiceItem.objects.create(
            invoice=invoice, product=self.product, quantity=Decimal("2"), unit_price=Decimal("10.00")
        )

        response = self.client.patch(f"/api/purchases/invoices/{invoice.pk}/", {"shipping_cost": "5.50"})

        self.assertEqual(response.data["total_amount"], "25.50")
        invoice.refresh_from_db()
        self.assertEqual(invoice.total_amount, Decimal("25.50"))

    def test_payments_are_searched_ordered_and_named(self):
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        small, large = self.payment("10.00"), self.payment("90.00")

        rows = self.client.get("/api/accounting/payments/?ordering=-amount&page=1").data["results"]
        self.assertEqual([row["id"] for row in rows], [str(large.pk), str(small.pk)])
        self.assertEqual((rows[0]["partner_name"], rows[0]["account_name"]), (self.partner.name, "Cash"))

        for text, count in (("الامل", 2), (small.voucher_number, 1), ("chq-7", 2), ("nothing", 0)):
            with self.subTest(text=text):
                self.assertEqual(len(self.client.get("/api/accounting/payments/", {"search": text}).data), count)
        self.assertEqual(self.client.get("/api/accounting/payments/?ordering=wrong").status_code, 400)

    def test_allocations_of_a_payment_and_payments_of_an_invoice(self):
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        invoice, payment = self.sales_invoice(), self.payment()
        self.payment("5.00")
        body = {"invoice_id": str(invoice.pk), "invoice_type": "sales", "amount": "60.00"}
        self.assertEqual(self.client.post(f"/api/accounting/payments/{payment.pk}/allocate/", body).status_code, 201)

        rows = self.client.get(f"/api/accounting/payments/{payment.pk}/allocations/").data
        self.assertEqual((rows[0]["invoice_number"], rows[0]["amount"]), (invoice.invoice_number, "60.00"))
        self.assertEqual(rows[0]["invoice_amount_due"], "40.00")

        linked = self.client.get("/api/accounting/payments/", {"invoice": str(invoice.pk)}).data
        self.assertEqual([row["id"] for row in linked], [str(payment.pk)])
        self.assertEqual(linked[0]["allocated_amount"], "60.00")

    def test_allocations_follow_the_scope_and_role_of_payments(self):
        payment = self.payment(branch=self.other_branch)
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        self.assertEqual(self.client.get(f"/api/accounting/payments/{payment.pk}/allocations/").status_code, 404)
        self.sign_in(ROLE_SALES_USER, self.other_branch)
        self.assertEqual(self.client.get(f"/api/accounting/payments/{payment.pk}/allocations/").status_code, 403)

    def test_journal_entry_names_its_document(self):
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        payment = self.payment()
        data = self.client.get(f"/api/accounting/journal-entries/{payment.journal_entry_id}/").data
        self.assertEqual(data["source"], {"type": "payment", "id": str(payment.pk)})

    def test_whole_chart_has_groups_and_parents_and_the_lookup_does_not(self):
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        chart = {row["code"]: row for row in self.client.get("/api/accounting/accounts/?all=true").data}
        self.assertEqual(chart["1110"]["parent"], self.group.pk)
        self.assertFalse(chart["1100"]["is_postable"])
        lookup = self.client.get("/api/accounting/accounts/").data
        self.assertNotIn("1100", [row["code"] for row in lookup])
        self.assertNotIn("parent", lookup[0])

    def test_partners_and_products_are_searched_by_code_and_filtered_by_active(self):
        self.sign_in(ROLE_SALES_USER, self.branch)
        Partner.objects.create(company=self.company, name="Old", is_active=False)
        cases = [
            ("/api/partners/partners/", {"search": self.partner.code.lower()}, 1),
            ("/api/partners/partners/", {"search": "0501"}, 1),
            ("/api/partners/partners/customers/", {"search": "الامل"}, 1),
            ("/api/partners/partners/", {"is_active": "true"}, 1),
            ("/api/partners/partners/", {}, 2),
            ("/api/inventory/products/", {"search": self.product.sku}, 1),
            ("/api/inventory/products/", {"search": "6281"}, 1),
            ("/api/inventory/products/", {"is_active": "false"}, 0),
        ]
        for url, params, count in cases:
            with self.subTest(url=url, params=params):
                self.assertEqual(len(self.client.get(url, params).data), count)

    def test_user_management_is_listed_for_whoever_may_do_it(self):
        self.sign_in(ROLE_COMPANY_ADMIN)
        self.assertIn("users.user.manage", self.client.get("/api/auth/me/").data["permissions"])
        self.sign_in(ROLE_ACCOUNTANT, self.branch)
        self.assertNotIn("users.user.manage", self.client.get("/api/auth/me/").data["permissions"])
        self.assertEqual(self.client.get("/api/auth/users/").status_code, 403)

    def test_users_change_only_their_name_and_phone(self):
        user = self.sign_in(ROLE_SALES_USER, self.branch)
        body = {
            "full_name": "New name", "phone": "055", "user_type": "company_admin", "email": "x@example.com",
            "branch": str(self.other_branch.pk), "roles": [ROLE_COMPANY_ADMIN], "is_active": False,
        }
        data = self.client.patch("/api/auth/me/", body, format="json").data
        user.refresh_from_db()
        self.assertEqual((user.full_name, user.phone), ("New name", "055"))
        self.assertEqual((user.user_type, user.branch, user.is_active), ("employee", self.branch, True))
        self.assertEqual((data["email"], data["roles"]), ("SalesUser@example.com", [ROLE_SALES_USER]))

    def test_changing_the_password_needs_the_current_one_and_a_strong_new_one(self):
        user = self.sign_in(ROLE_SALES_USER, self.branch)
        url = "/api/auth/me/password/"
        wrong = self.client.post(url, {"current_password": "nope", "new_password": "another-Secret-2"})
        self.assertIn("current_password", wrong.data)
        weak = self.client.post(url, {"current_password": "old-Secret-1", "new_password": "123"})
        self.assertIn("new_password", weak.data)
        user.refresh_from_db()
        self.assertTrue(user.check_password("old-Secret-1"))

        done = self.client.post(url, {"current_password": "old-Secret-1", "new_password": "another-Secret-2"})
        self.assertEqual((done.status_code, set(done.data)), (200, {"access", "refresh"}))
        user.refresh_from_db()
        self.assertTrue(user.check_password("another-Secret-2"))
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(url, {}).status_code, 401)
