"""Records by name, code or id inside the user's company: the rules of lookup_entity, shared with every EntityRef."""

from typing import NamedTuple

from apps.accounting.models.account import Account
from apps.analytics_agent.tools.text import normalize
from apps.inventory.models import Product, Warehouse
from apps.partners.models import Partner

MAX_CANDIDATES = 10


class Entity(NamedTuple):
    type: str
    id: str
    code: str
    name: str
    is_active: bool

    def as_param(self) -> dict:
        return {"id": self.id, "code": self.code, "name": self.name}


def _records(kind, company):
    source = {
        "product": (Product.objects.all(), "sku"),
        "customer": (Partner.objects.filter(partner_type__in=("customer", "both")), "code"),
        "supplier": (Partner.objects.filter(partner_type__in=("supplier", "both")), "code"),
        "partner": (Partner.objects.all(), "code"),
        "warehouse": (Warehouse.objects.all(), "code"),
        "account": (Account.objects.all(), "code"),
    }
    queryset, code = source[kind]
    return queryset.filter(company=company), code


def by_id(kind, company, entity_id) -> Entity | None:
    queryset, code = _records(kind, company)
    row = queryset.filter(pk=entity_id).values_list("id", code, "name", "is_active").first()
    return Entity(kind, str(row[0]), row[1] or "", row[2], row[3]) if row else None


def search(kind, company, query) -> list[Entity]:
    """The matches of the first tier that has any: exact code, exact name, then part of the name or code.

    The rules for Arabic letters do not fit a database filter, so the names are compared here. The largest list of the
    dataset has 240 names; a company with tens of thousands needs a stored normalized column (foundation §7.1).
    """
    wanted = normalize(query)
    if not wanted:
        return []
    queryset, code = _records(kind, company)
    rows = [Entity(kind, str(i), c or "", n, a) for i, c, n, a in queryset.values_list("id", code, "name", "is_active")]
    tiers = (
        lambda e: normalize(e.code) == wanted,
        lambda e: normalize(e.name) == wanted,
        lambda e: wanted in normalize(e.name) or wanted in normalize(e.code),
    )
    for tier in tiers:
        found = [e for e in rows if tier(e)]
        if found:
            return sorted(found, key=lambda e: (e.name, e.code))
    return []
