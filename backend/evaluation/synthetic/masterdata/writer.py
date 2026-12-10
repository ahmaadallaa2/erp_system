"""Persist the master data catalog (spec §5–§7, §12.2).

Master data goes through the model `save()` methods, which generate the codes
(BR-001, WH-0001, CUST-00001, SUP-00001, PRT-00001, PROD-000001) from
`Sequence` and run `full_clean()`, exactly as the admin and the API serializers
do. Users go through `UserAdminService.create_user`, the path of the user API,
so role groups and user-type default roles come from the existing code.

Inactive products and customers are created active: they have history, and the
executor (PR-4) deactivates them on their `deactivate_on` date.
"""

from dataclasses import dataclass, field

from apps.accounting.models.account import Account
from apps.accounting.models.journal import Journal
from apps.core.models.company import Branch, Company
from apps.core.models.fisical_year import FiscalYear
from apps.inventory.models import Category, Product, Unit, Warehouse
from apps.partners.models import Partner
from apps.users.services.user_admin_service import UserAdminService

from ..names.products import UNITS
from .catalog import MasterData

# Accounts the posting services look up by code (accounting_service.py) or the
# generator posts to (opening capital, expenses).
REQUIRED_ACCOUNT_CODES = ("1001", "1002", "1003", "1004", "2001", "3001", "4001", "5001", "5002")
GENERAL_JOURNAL = {"code": "GEN", "name": "General Journal", "type": "general"}


class MasterDataError(RuntimeError):
    """The database does not have what the posting services need."""


@dataclass
class MasterDataRecord:
    """Saved model instances by catalog key, for the executor (PR-4)."""

    companies: dict = field(default_factory=dict)  # "A" -> Company
    branches: dict = field(default_factory=dict)
    warehouses: dict = field(default_factory=dict)
    users: dict = field(default_factory=dict)
    categories: dict = field(default_factory=dict)
    products: dict = field(default_factory=dict)
    partners: dict = field(default_factory=dict)
    accounts: dict = field(default_factory=dict)  # ("A", "1001") -> Account
    journals: dict = field(default_factory=dict)  # "A" -> GEN Journal


def _units() -> dict:
    units = {}
    for name, short_name in UNITS:
        unit, _ = Unit.objects.get_or_create(short_name=short_name, defaults={"name": name})
        units[short_name] = unit
    return units


def _fiscal_years(company, md: MasterData) -> None:
    first, last = md.config.profile.preopen_start.year, md.config.fixed_today.year
    for year in range(first, last + 1):
        FiscalYear.objects.create(
            company=company,
            name=f"FY{year}",
            start_date=f"{year}-01-01",
            end_date=f"{year}-12-31",
            is_active=(year == last),
        )


def write_master_data(md: MasterData, *, users_password: str) -> MasterDataRecord:
    """Create every master-data row of `md`. Call inside a transaction and the simulated clock."""
    record = MasterDataRecord()
    units = _units()

    for spec in md.companies:
        company = Company.objects.create(name=spec.name)  # the post_save signal seeds the chart of accounts
        record.companies[spec.code] = company

        for code in REQUIRED_ACCOUNT_CODES:
            try:
                record.accounts[(spec.code, code)] = Account.objects.get(company=company, code=code, is_deleted=False)
            except Account.DoesNotExist as exc:
                raise MasterDataError(f"Company {spec.code} has no account {code}; the chart of accounts seed changed.") from exc
        record.journals[spec.code] = Journal.objects.create(company=company, **GENERAL_JOURNAL)
        _fiscal_years(company, md)

        for branch in md.of("branches", spec.code):
            record.branches[branch.key] = Branch.objects.create(company=company, name=branch.name, address=branch.city)

        for user in md.of("users", spec.code):
            record.users[user.key] = UserAdminService.create_user(
                password=users_password,
                roles=list(user.roles),
                email=user.email,
                full_name=user.full_name,
                user_type=user.user_type,
                company=company,
                branch=record.branches[user.branch] if user.branch else None,
                job_title=user.purpose[:100],
                is_active=user.is_active,
            )

        for warehouse in md.of("warehouses", spec.code):
            record.warehouses[warehouse.key] = Warehouse.objects.create(
                company=company,
                branch=record.branches[warehouse.branch],
                name=warehouse.name,
                warehouse_type=warehouse.warehouse_type,
                keeper=record.users[warehouse.keeper] if warehouse.keeper else None,
            )

        for category in md.of("categories", spec.code):
            record.categories[category.key] = Category.objects.create(
                company=company,
                name=category.name,
                parent=record.categories[category.parent] if category.parent else None,
                description=category.code,
            )

        for product in md.of("products", spec.code):
            record.products[product.key] = Product.objects.create(
                company=company,
                category=record.categories[product.category],
                unit=units[product.unit],
                name=product.name,
                product_type=product.product_type,
                cost_price=product.cost_price,
                sale_price=product.sale_price,
            )

        for partner in md.of("partners", spec.code):
            record.partners[partner.key] = Partner.objects.create(
                company=company,
                partner_type=partner.partner_type,
                name=partner.name,
                city=partner.city,
                credit_limit=partner.credit_limit,
            )

    return record
