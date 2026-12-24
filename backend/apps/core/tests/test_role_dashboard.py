from datetime import date
from decimal import Decimal
from unittest.mock import patch

from rest_framework.test import APITestCase

from apps.accounting.models import Account, Payment
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockBalance, StockTransaction, Unit, Warehouse
from apps.partners.models import Partner
from apps.purchases.models.purchase_invoice import PurchaseInvoice
from apps.sales.models import SalesInvoice
from apps.users.models import User
from apps.users.roles import ROLE_BRANCH_MANAGER, ROLE_COMPANY_ADMIN, set_user_roles

TODAY = date(2026, 11, 15)


@patch("apps.core.services.dashboard.timezone.localdate", return_value=TODAY)
class RoleDashboardAPITestCase(APITestCase):
    def setUp(self):
        self.company = Company.objects.create(name="Test Company")
        self.branch = Branch.objects.create(company=self.company, name="Branch A")
        self.other_branch = Branch.objects.create(company=self.company, name="Branch B")
        self.user = User.objects.create_user(
            email="user@example.com",
            password="password",
            full_name="User",
            company=self.company,
            branch=self.branch,
        )
        set_user_roles(self.user, [ROLE_BRANCH_MANAGER])
        self.client.force_authenticate(self.user)

        self.partner = Partner.objects.create(company=self.company, partner_type="both", name="Partner")
        self.warehouse = Warehouse.objects.create(company=self.company, branch=self.branch, name="A")
        self.other_warehouse = Warehouse.objects.create(
            company=self.company, branch=self.other_branch, name="B"
        )

        # Sales of branch A: 100 this month (40 paid), 30 last month (paid), a draft of 7, a cancelled one of 500.
        self.sale(self.branch, date(2026, 11, 3), "posted", "100.00", paid="40.00")
        self.sale(self.branch, date(2026, 10, 31), "posted", "30.00", paid="30.00")
        self.draft = self.sale(self.branch, date(2026, 11, 10), "draft", "7.00")
        self.sale(self.branch, date(2026, 11, 4), "cancelled", "500.00")
        # Dated after today: part of the total, not of the month so far.
        self.sale(self.branch, date(2026, 11, 20), "posted", "5.00", paid="5.00")
        self.sale(self.other_branch, date(2026, 11, 3), "posted", "1000.00")

    def sale(self, branch, day, state, total, paid="0.00"):
        invoice = SalesInvoice.objects.create(
            company=self.company, branch=branch, customer=self.partner, date=day
        )
        SalesInvoice.objects.filter(pk=invoice.pk).update(
            status=state, total_amount=Decimal(total), amount_paid=Decimal(paid)
        )
        return invoice

    def get(self):
        return self.client.get("/api/dashboard/").json()

    def test_sales_section(self, _localdate):
        dashboard = self.get()
        sales = dashboard["sales"]

        self.assertEqual(dashboard["as_of"], "2026-11-15")
        self.assertEqual(sales["posted_total"], "135.00")
        self.assertEqual(sales["month_total"], "100.00")
        self.assertEqual((sales["unpaid_count"], sales["unpaid_total"]), (1, "60.00"))
        self.assertEqual(sales["draft_count"], 1)
        self.assertEqual(
            sales["latest_drafts"],
            [
                {
                    "id": str(self.draft.id),
                    "number": self.draft.invoice_number,
                    "date": "2026-11-10",
                    "partner_name": "Partner",
                    "status": "draft",
                    "total_amount": "7.00",
                }
            ],
        )
        self.assertEqual(
            [row["date"] for row in sales["latest"]],
            ["2026-11-20", "2026-11-10", "2026-11-04", "2026-11-03", "2026-10-31"],
        )

    def test_company_wide_user_sees_every_branch(self, _localdate):
        set_user_roles(self.user, [ROLE_COMPANY_ADMIN])

        self.assertEqual(self.get()["sales"]["posted_total"], "1135.00")

    def test_purchases_and_payments_sections(self, _localdate):
        purchase = PurchaseInvoice.objects.create(
            company=self.company,
            branch=self.branch,
            supplier=self.partner,
            warehouse=self.warehouse,
            invoice_date=date(2026, 11, 1),
        )
        PurchaseInvoice.objects.filter(pk=purchase.pk).update(status="posted", total_amount=Decimal("80.00"))
        account = Account.objects.get(company=self.company, code="1002", is_deleted=False)
        for branch, kind, day, state, amount in (
            (self.branch, "inbound", date(2026, 11, 5), "posted", "40.00"),
            (self.branch, "inbound", date(2026, 10, 5), "posted", "35.00"),
            (self.branch, "outbound", date(2026, 11, 6), "posted", "20.00"),
            (self.branch, "inbound", date(2026, 11, 7), "draft", "9.00"),
            (self.other_branch, "inbound", date(2026, 11, 5), "posted", "999.00"),
        ):
            payment = Payment.objects.create(
                company=self.company,
                branch=branch,
                partner=self.partner,
                payment_type=kind,
                payment_method="cash",
                account=account,
                amount=Decimal(amount),
                date=day,
            )
            Payment.objects.filter(pk=payment.pk).update(status=state)

        dashboard = self.get()

        self.assertEqual(dashboard["purchases"]["posted_total"], "80.00")
        self.assertEqual(dashboard["purchases"]["month_total"], "80.00")
        self.assertEqual(
            dashboard["payments"],
            {
                "draft_count": 1,
                "month_inbound": "40.00",
                "month_outbound": "20.00",
                "customers_receivable": "60.00",
                "suppliers_payable": "60.00",
            },
        )

    def test_inventory_sections(self, _localdate):
        unit = Unit.objects.create(name="Piece", short_name="PCS")
        category = Category.objects.create(company=self.company, name="Main")
        for name, quantity, warehouse in (
            ("Enough", "50.00", self.warehouse),
            ("Low", "5.00", self.warehouse),
            ("Out", "0.00", self.warehouse),
            ("Elsewhere", "0.00", self.other_warehouse),
        ):
            product = Product.objects.create(company=self.company, category=category, unit=unit, name=name)
            StockBalance.objects.create(
                company=self.company,
                product=product,
                warehouse=warehouse,
                quantity=Decimal(quantity),
                reorder_point=Decimal("5.00"),
            )
        for warehouse in (self.warehouse, self.other_warehouse):
            StockTransaction.objects.create(
                company=self.company, transaction_type="IN", source_warehouse=warehouse
            )

        dashboard = self.get()

        self.assertEqual(
            dashboard["inventory"], {"items": 3, "low_stock_count": 2, "out_of_stock_count": 1}
        )
        self.assertEqual(dashboard["stock_transactions"], {"draft_count": 1})
