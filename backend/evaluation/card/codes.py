"""Plan keys -> ERP codes, so ground truth speaks the ERP's language (spec §14.3).

Built from the database by name (product, partner, branch and warehouse names
are unique within a company; categories carry their code in the description),
so the card and the profile can be rebuilt for an existing database without
the objects of the generating run. Document numbers are replayed from the plan
in execution order (§12.4) and checked against the database.
"""

import re
from dataclasses import dataclass, field

from apps.accounting.models import Payment
from apps.core.models.company import Branch, Company
from apps.inventory.models import Category, Product, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice

from ..synthetic.masterdata.catalog import MasterData
from ..synthetic.planner.model import Plan

KEY_PATTERN = re.compile(r"\b[AB]:(?:br|wh|prod|cust|sup|prt|cat|si|pi|pay|tr):[\w-]+")


class CodesError(RuntimeError):
    """The database does not hold the master data of the plan."""


@dataclass
class Codes:
    company_by_pk: dict = field(default_factory=dict)  # Company pk -> "A"
    company_pk: dict = field(default_factory=dict)  # "A" -> pk
    entity: dict = field(default_factory=dict)  # plan key -> ERP code (branches, warehouses, products, partners, categories)
    branch_by_pk: dict = field(default_factory=dict)  # pk -> branch code
    warehouse_by_pk: dict = field(default_factory=dict)
    product_by_pk: dict = field(default_factory=dict)  # pk -> (sku, category code, product_type)
    partner_by_pk: dict = field(default_factory=dict)
    branch_company_by_pk: dict = field(default_factory=dict)  # branch pk -> "A"
    documents: dict = field(default_factory=dict)  # plan document key -> "A/BR-001/SINV-00001"

    def doc_ref(self, branch_pk, number) -> str:
        """Document numbers restart per branch and branch codes per company."""
        return f"{self.branch_company_by_pk[branch_pk]}/{self.branch_by_pk[branch_pk]}/{number}"

    def translate(self, text: str) -> str:
        """Replace plan keys in free text by ERP codes or document numbers."""
        return KEY_PATTERN.sub(lambda m: self.entity.get(m.group(0)) or self.documents.get(m.group(0), m.group(0)), text)


def build_codes(md: MasterData, plan: Plan) -> Codes:
    codes = Codes()
    names = {c.name: c.code for c in md.companies}
    for pk, name in Company.objects.values_list("pk", "name"):
        if name not in names:
            raise CodesError(f"Company {name!r} is not part of the dataset")
        codes.company_by_pk[pk] = names[name]
        codes.company_pk[names[name]] = pk

    def index(model, field_name, *extra):
        rows = {}
        for values in model.objects.values_list("pk", "company_id", field_name, *extra):
            pk, company_pk, name = values[:3]
            rows[(codes.company_by_pk[company_pk], name)] = (pk, *values[3:])
        return rows

    branches = index(Branch, "name", "code")
    for spec in md.branches:
        pk, code = branches[(spec.company, spec.name)]
        codes.entity[spec.key] = code
        codes.branch_by_pk[pk] = code
        codes.branch_company_by_pk[pk] = spec.company
    warehouses = index(Warehouse, "name", "code")
    for spec in md.warehouses:
        pk, code = warehouses[(spec.company, spec.name)]
        codes.entity[spec.key] = code
        codes.warehouse_by_pk[pk] = code
    for spec in md.categories:
        codes.entity[spec.key] = spec.code
    category_code = {pk: desc for pk, desc in Category.objects.values_list("pk", "description")}
    products = index(Product, "name", "sku", "category_id", "product_type")
    for spec in md.products:
        try:
            pk, sku, category_pk, product_type = products[(spec.company, spec.name)]
        except KeyError as exc:
            raise CodesError(f"Product {spec.name!r} of company {spec.company} not found") from exc
        codes.entity[spec.key] = sku
        codes.product_by_pk[pk] = (sku, category_code.get(category_pk, ""), product_type)
    partners = index(Partner, "name", "code")
    for spec in md.partners:
        pk, code = partners[(spec.company, spec.name)]
        codes.entity[spec.key] = code
        codes.partner_by_pk[pk] = code
    codes.documents = replay_document_numbers(plan, codes)
    return codes


def replay_document_numbers(plan: Plan, codes: Codes) -> dict:
    """Invoice and voucher numbers in the executor's creation order, checked against the database."""
    counters: dict[tuple, int] = {}
    numbers = {}

    def next_number(branch_key, prefix):
        k = (branch_key, prefix)
        counters[k] = counters.get(k, 0) + 1
        return f"{branch_key[0]}/{codes.entity[branch_key]}/{prefix}{counters[k]:05d}"

    for day in plan.days.values():
        for p in day.purchases:
            numbers[p.key] = next_number(p.branch, "PINV-")
        for s in day.sales:
            numbers[s.key] = next_number(s.branch, "SINV-")
        for pay in day.inbound_payments:
            numbers[pay.key] = next_number(pay.branch, "REC-")
        for pay in day.outbound_payments:
            numbers[pay.key] = next_number(pay.branch, "PAY-")

    db = {}
    for model, number_field, date_field in (
        (SalesInvoice, "invoice_number", "date"),
        (PurchaseInvoice, "invoice_number", "invoice_date"),
        (Payment, "voucher_number", "date"),
    ):
        for branch_pk, number, day in model._base_manager.values_list("branch_id", number_field, date_field):
            db[codes.doc_ref(branch_pk, number)] = day
    expected = {}
    for day in plan.days.values():
        for doc in day.purchases + day.sales + day.inbound_payments + day.outbound_payments:
            expected[numbers[doc.key]] = doc.date
    if expected != db:
        missing = sorted(set(expected.items()) ^ set(db.items()))[:5]
        raise CodesError(f"Document numbers replayed from the plan do not match the database, e.g. {missing}")
    return numbers
