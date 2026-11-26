"""
Seed a synthetic Wethaq demo company for conversational analytics evaluation.

Creates multi-month posted sales, stock receipts, and balances with documented
aggregates suitable for independently validating gold Q&A answers (WQ-9).

Usage:
  python manage.py seed_analytics_demo
  python manage.py seed_analytics_demo --reset
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.accounting.models.account import Account
from apps.accounting.services.chart_of_accounts_seed import seed_standard_chart_of_accounts
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, StockTransaction, Unit, Warehouse
from apps.inventory.services.stock_service import StockService
from apps.partners.models import Partner
from apps.sales.models.sales_invoice import SalesInvoice
from apps.sales.models.sales_invoice_item import SalesInvoiceItem
from apps.sales.services.sales_service import SalesService
from apps.users.models import User
from apps.users.roles import ROLE_COMPANY_ADMIN, assign_role, sync_role_groups


DEMO_COMPANY_NAME = "Wethaq Analytics Demo Co"
DEMO_ADMIN_EMAIL = "analytics.demo@wethaq.local"
DEMO_ADMIN_PASSWORD = "DemoPass123!"


# Explicit monthly sales plan (customer, product_key, qty, unit_price, date)
# Totals are published below for independent gold validation.
SALES_PLAN = [
    ("Cairo Traders", "notebook", 10, "250.00", date(2025, 1, 15)),
    ("Delta Retail", "notebook", 5, "250.00", date(2025, 1, 28)),
    ("Cairo Traders", "pen-set", 20, "40.00", date(2025, 2, 10)),
    ("Delta Retail", "notebook", 8, "250.00", date(2025, 2, 20)),
    ("Nile Supplies", "chair", 2, "900.00", date(2025, 3, 5)),
    ("Cairo Traders", "notebook", 12, "250.00", date(2025, 3, 18)),
    ("Delta Retail", "pen-set", 30, "40.00", date(2025, 4, 8)),
    ("Nile Supplies", "notebook", 6, "250.00", date(2025, 4, 22)),
    ("Cairo Traders", "chair", 1, "900.00", date(2025, 5, 12)),
    ("Delta Retail", "notebook", 15, "250.00", date(2025, 5, 25)),
    ("Nile Supplies", "pen-set", 25, "40.00", date(2025, 6, 9)),
    ("Cairo Traders", "notebook", 9, "250.00", date(2025, 6, 27)),
]


class Command(BaseCommand):
    help = "Seed synthetic demo data for conversational analytics (WQ-9)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete an existing demo company with the same name first.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        sync_role_groups()

        if options["reset"]:
            existing = Company.objects.filter(name=DEMO_COMPANY_NAME, is_deleted=False)
            count = existing.count()
            for company in existing:
                User.objects.filter(company=company).delete()
                company.delete()
            self.stdout.write(f"Reset removed {count} existing demo company row(s).")

        if Company.objects.filter(name=DEMO_COMPANY_NAME, is_deleted=False).exists():
            self.stdout.write(
                self.style.WARNING(
                    f"Company '{DEMO_COMPANY_NAME}' already exists. "
                    "Use --reset to recreate."
                )
            )
            return

        company = Company.objects.create(
            name=DEMO_COMPANY_NAME,
            email="demo@wethaq.local",
        )
        branch = Branch.objects.create(
            company=company,
            name="Cairo Main",
            code="BR-DEMO-01",
        )
        seed_standard_chart_of_accounts(company)
        accounts = {
            acc.code: acc
            for acc in Account.objects.filter(company=company, is_deleted=False)
        }

        admin = User.objects.create_user(
            email=DEMO_ADMIN_EMAIL,
            password=DEMO_ADMIN_PASSWORD,
            full_name="Analytics Demo Admin",
            user_type="company_admin",
            company=company,
            branch=branch,
        )
        assign_role(admin, ROLE_COMPANY_ADMIN)

        unit, _ = Unit.objects.get_or_create(
            name="Piece",
            defaults={"short_name": "PCS", "is_active": True},
        )
        if not unit.short_name:
            unit.short_name = "PCS"
            unit.save(update_fields=["short_name"])

        category = Category.objects.create(company=company, name="Office Goods")
        warehouse = Warehouse.objects.create(
            company=company,
            branch=branch,
            name="Cairo Main WH",
            warehouse_type="main",
        )

        products = {
            "notebook": Product.objects.create(
                company=company,
                category=category,
                unit=unit,
                name="Wethaq Notebook",
                sku="WN-001",
                product_type="storable",
                cost_price=Decimal("100.00"),
                average_cost=Decimal("100.00"),
                sale_price=Decimal("250.00"),
                reorder_point=Decimal("20.00"),
                income_account=accounts["4001"],
                expense_account=accounts["5001"],
            ),
            "pen-set": Product.objects.create(
                company=company,
                category=category,
                unit=unit,
                name="Wethaq Pen Set",
                sku="WP-002",
                product_type="storable",
                cost_price=Decimal("15.00"),
                average_cost=Decimal("15.00"),
                sale_price=Decimal("40.00"),
                reorder_point=Decimal("50.00"),
                income_account=accounts["4001"],
                expense_account=accounts["5001"],
            ),
            "chair": Product.objects.create(
                company=company,
                category=category,
                unit=unit,
                name="Ergo Chair",
                sku="EC-003",
                product_type="storable",
                cost_price=Decimal("400.00"),
                average_cost=Decimal("400.00"),
                sale_price=Decimal("900.00"),
                reorder_point=Decimal("2.00"),
                income_account=accounts["4001"],
                expense_account=accounts["5001"],
            ),
        }

        customers = {
            "Cairo Traders": Partner.objects.create(
                company=company,
                name="Cairo Traders",
                partner_type=Partner.PartnerType.CUSTOMER,
            ),
            "Delta Retail": Partner.objects.create(
                company=company,
                name="Delta Retail",
                partner_type=Partner.PartnerType.CUSTOMER,
            ),
            "Nile Supplies": Partner.objects.create(
                company=company,
                name="Nile Supplies",
                partner_type=Partner.PartnerType.CUSTOMER,
            ),
        }

        # Receive ample stock before sales.
        stock_tx = StockTransaction.objects.create(
            company=company,
            transaction_type="IN",
            source_warehouse=warehouse,
            date=date(2025, 1, 2),
            reference="SEED-IN-001",
            notes="Analytics demo opening stock",
        )
        opening_qty = {
            "notebook": Decimal("200"),
            "pen-set": Decimal("300"),
            "chair": Decimal("20"),
        }
        for key, qty in opening_qty.items():
            product = products[key]
            StockService.create_movement(
                transaction_obj=stock_tx,
                product=product,
                quantity=qty,
                unit_cost=product.average_cost,
                note="Opening stock",
            )
        StockService.post_transaction(stock_tx, user=admin)

        invoice_totals = []
        for customer_name, product_key, qty, price, invoice_date in SALES_PLAN:
            invoice = SalesInvoice.objects.create(
                company=company,
                branch=branch,
                customer=customers[customer_name],
                warehouse=warehouse,
                date=invoice_date,
                status="draft",
            )
            SalesInvoiceItem.objects.create(
                invoice=invoice,
                product=products[product_key],
                quantity=Decimal(qty),
                unit_price=Decimal(price),
            )
            invoice.refresh_from_db()
            SalesService.post_invoice(invoice, user=admin)
            invoice.refresh_from_db()
            invoice_totals.append(invoice.total_amount)

        grand_total = sum(invoice_totals, Decimal("0.00"))
        by_customer = {}
        for customer_name, product_key, qty, price, _invoice_date in SALES_PLAN:
            amount = Decimal(qty) * Decimal(price)
            by_customer[customer_name] = by_customer.get(
                customer_name, Decimal("0.00")
            ) + amount

        self.stdout.write(self.style.SUCCESS("Seeded analytics demo company."))
        self.stdout.write(f"  Company: {DEMO_COMPANY_NAME} ({company.id})")
        self.stdout.write(f"  Admin:   {DEMO_ADMIN_EMAIL} / {DEMO_ADMIN_PASSWORD}")
        self.stdout.write(f"  Posted sales invoices: {len(invoice_totals)}")
        self.stdout.write(f"  Grand total posted sales: {grand_total}")
        for name, total in sorted(by_customer.items(), key=lambda x: -x[1]):
            self.stdout.write(f"    {name}: {total}")
        self.stdout.write(
            "  Document these aggregates in evals/gold_qa.json for independent validation."
        )
        self.stdout.write(
            "  Forecasting Week-11 gate: only 6 monthly points here — below "
            "ANALYTICS_FORECAST_MIN_MONTHS default (12)."
        )
