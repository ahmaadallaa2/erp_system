"""Master data of the two synthetic companies, as pure Python (spec §5–§7).

`build_catalog()` decides every company, branch, warehouse, user, category,
product and partner, with the attributes the planner (PR-3) needs (home branch,
payment behaviour, popularity, lead time...). It touches no database, so it is
fast to test and its output is a function of the seed and the profile only.
The writer (`writer.py`) then persists it through the models and services.

Entity keys ("A:cust:0007") are stable identifiers inside the generator; the
ERP codes (CUST-00007, PROD-000012...) are assigned by the models on save, in
the order of the lists below.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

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
)

from ..config import RunConfig
from ..names import partners as partner_names
from ..names import people, products as product_names
from ..rng import RandomStreams
from ..text import match_names, normalize_name

FIVE_CENTS = Decimal("0.05")

# --------------------------------------------------------------------------- specs


@dataclass(frozen=True)
class CompanySpec:
    code: str  # dataset code: "A" or "B"
    name: str
    email_domain: str


@dataclass(frozen=True)
class BranchSpec:
    key: str
    company: str
    name: str
    city: str
    opens_on: date


@dataclass(frozen=True)
class WarehouseSpec:
    key: str
    company: str
    branch: str
    name: str
    warehouse_type: str  # "main" or "sub"
    keeper: str | None = None


@dataclass(frozen=True)
class UserSpec:
    key: str
    company: str
    email: str
    full_name: str
    user_type: str
    branch: str | None
    roles: tuple[str, ...]
    is_active: bool = True
    purpose: str = ""


@dataclass(frozen=True)
class CategorySpec:
    key: str
    company: str
    code: str
    name: str
    parent: str | None
    markup: Decimal | None = None


@dataclass(frozen=True)
class ProductSpec:
    key: str
    company: str
    name: str
    category: str  # key of the leaf category
    unit: str  # Unit.short_name
    product_type: str  # storable, consumable, service
    cost_price: Decimal
    sale_price: Decimal
    popularity: int  # 1 = best seller within its category
    deactivate_on: date | None = None
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class PartnerSpec:
    key: str
    company: str
    name: str
    partner_type: str  # customer, supplier, both
    city: str
    home_branch: str | None
    second_branch: str | None = None
    tier: str = ""  # cash, net30, net60 (customers); net45 (suppliers)
    behaviour: str = ""  # cash, on_time, late, partial, defaulter / on_time, late
    popularity: int | None = None  # rank among B2B customers; None for walk-in
    starts_on: date | None = None
    churns_on: date | None = None
    deactivate_on: date | None = None
    lead_time_days: int | None = None
    credit_limit: Decimal = Decimal("0.00")
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class ClusterCheck:
    """A planted lookup case: `query` must give `kind` with exactly `expected`.

    kind: "exact" (tier 2, one match), "resolves" (one match in the deciding tier),
    "ambiguous" (several matches in the deciding tier, 2..10).
    """

    sc_id: str
    company: str
    entity_type: str  # customer, supplier, product, warehouse
    query: str
    kind: str
    expected: tuple[str, ...]


@dataclass
class MasterData:
    config: RunConfig
    companies: list[CompanySpec] = field(default_factory=list)
    branches: list[BranchSpec] = field(default_factory=list)
    warehouses: list[WarehouseSpec] = field(default_factory=list)
    users: list[UserSpec] = field(default_factory=list)
    categories: list[CategorySpec] = field(default_factory=list)
    products: list[ProductSpec] = field(default_factory=list)
    partners: list[PartnerSpec] = field(default_factory=list)
    cluster_checks: list[ClusterCheck] = field(default_factory=list)

    def of(self, collection: str, company: str) -> list:
        return [item for item in getattr(self, collection) if item.company == company]

    def names(self, company: str, entity_type: str) -> list[str]:
        if entity_type == "product":
            return [p.name for p in self.of("products", company)]
        if entity_type == "warehouse":
            return [w.name for w in self.of("warehouses", company)]
        types = {"customer": {"customer", "both"}, "supplier": {"supplier", "both"}}[entity_type]
        return [p.name for p in self.of("partners", company) if p.partner_type in types]


class CatalogError(ValueError):
    """The generated master data breaks one of its own guarantees."""


# --------------------------------------------------------------------------- static parts

COMPANIES = [
    CompanySpec("A", "شركة الميزان للتجارة — Al-Mizan Trading Co. (Synthetic)", "mizan.wethaq.test"),
    CompanySpec("B", "مؤسسة الأفق للمستلزمات المكتبية — Al-Ofoq Office Supplies (Synthetic)", "ofoq.wethaq.test"),
]

DAMMAM_OPENS = date(2024, 9, 1)

# (key suffix, name, city, opens_on or None for the pre-opening date)
BRANCHES = {
    "A": [("ruh", "Riyadh HQ", "الرياض", None), ("jed", "Jeddah", "جدة", None), ("dmm", "Dammam", "الدمام", DAMMAM_OPENS)],
    "B": [("ruh", "Riyadh", "الرياض", None), ("bur", "Buraidah", "بريدة", None)],
}

# (key suffix, branch suffix, name, type, keeper user suffix)
WAREHOUSES = {
    "A": [
        ("ruh-main", "ruh", "Riyadh Main", "main", "invmgr.ruh"),
        ("ruh-show", "ruh", "Riyadh Showroom", "sub", None),
        ("jed-main", "jed", "Jeddah Main", "main", None),
        ("jed-show", "jed", "Jeddah Showroom", "sub", None),
        ("dmm-main", "dmm", "Dammam Main", "main", None),
    ],
    "B": [
        ("ruh-main", "ruh", "Riyadh Main", "main", None),
        ("bur-main", "bur", "Buraidah Main", "main", None),
    ],
}

# (local part, user_type, branch suffix, roles, is_active, purpose)
USERS = {
    "A": [
        ("admin", "company_admin", None, (ROLE_AI_ADMIN,), True, "company-wide through user type"),
        ("owner", "employee", None, (ROLE_COMPANY_ADMIN, ROLE_AI_USER), True, "company-wide through a role"),
        ("bm.ruh", "branch_manager", "ruh", (ROLE_BRANCH_MANAGER, ROLE_AI_USER), True, "one branch"),
        ("bm.jed", "branch_manager", "jed", (ROLE_BRANCH_MANAGER, ROLE_AI_USER), True, "one branch"),
        ("sales.ruh", "employee", "ruh", (ROLE_SALES_USER, ROLE_AI_USER), True, "one branch"),
        ("salesmgr.jed", "employee", "jed", (ROLE_SALES_MANAGER, ROLE_AI_USER), True, "one branch; posts Jeddah sales"),
        ("purch.ruh", "employee", "ruh", (ROLE_PURCHASE_USER, ROLE_AI_USER), True, "one branch"),
        ("purchmgr.ruh", "employee", "ruh", (ROLE_PURCHASE_MANAGER, ROLE_AI_USER), True, "one branch; posts purchases"),
        ("inv.dmm", "employee", "dmm", (ROLE_INVENTORY_USER, ROLE_AI_USER), True, "branch opened late (SC-10)"),
        ("invmgr.ruh", "employee", "ruh", (ROLE_INVENTORY_MANAGER, ROLE_AI_USER), True, "posts transfers"),
        ("acct.jed", "employee", "jed", (ROLE_ACCOUNTANT, ROLE_AI_USER), True, "branch-scoped accounting reports"),
        ("acctmgr", "employee", None, (ROLE_ACCOUNTING_MANAGER, ROLE_AI_USER), True, "company-wide accounting; posts payments"),
        ("auditor", "employee", None, (ROLE_AUDITOR, ROLE_AI_USER), True, "company-wide, read-only persona"),
        ("aiadmin", "employee", "ruh", (ROLE_AI_ADMIN, ROLE_AI_USER), True, "trace endpoints (FR-25)"),
        ("noai.ruh", "employee", "ruh", (ROLE_SALES_MANAGER,), True, "negative: no AIUser (FR-26)"),
        ("nobranch", "employee", None, (ROLE_SALES_USER, ROLE_AI_USER), True, "negative: no branch, no company-wide role"),
        ("inactive", "employee", "ruh", (ROLE_SALES_USER, ROLE_AI_USER), False, "negative: inactive account"),
    ],
    "B": [
        ("admin", "company_admin", None, (ROLE_AI_ADMIN,), True, "company-wide through user type"),
        ("owner", "employee", None, (ROLE_COMPANY_ADMIN, ROLE_AI_USER), True, "company-wide through a role"),
        ("bm.ruh", "branch_manager", "ruh", (ROLE_BRANCH_MANAGER, ROLE_AI_USER), True, "one branch; posts Riyadh documents"),
        ("bm.bur", "branch_manager", "bur", (ROLE_BRANCH_MANAGER, ROLE_AI_USER), True, "one branch; posts Buraidah documents"),
        ("sales.bur", "employee", "bur", (ROLE_SALES_USER, ROLE_AI_USER), True, "one branch"),
        ("acct.ruh", "employee", "ruh", (ROLE_ACCOUNTANT, ROLE_AI_USER), True, "branch-scoped accounting; posts payments"),
        ("auditor", "employee", None, (ROLE_AUDITOR, ROLE_AI_USER), True, "company-wide, read-only persona"),
        ("aiadmin", "employee", "ruh", (ROLE_AI_ADMIN, ROLE_AI_USER), True, "trace endpoints (FR-25)"),
        ("noai.ruh", "employee", "ruh", (ROLE_SALES_MANAGER,), True, "negative: no AIUser (FR-26)"),
    ],
}

CASH_CUSTOMER_NAMES = {"ruh": "عميل نقدي — الرياض", "jed": "عميل نقدي — جدة", "dmm": "عميل نقدي — الدمام", "bur": "عميل نقدي — بريدة"}

# Planted customer names (SC-01..SC-03) of company A, with their popularity rank.
CLUSTER_CUSTOMERS_A = [
    ("Al Noor Trading", ("sc-01", "sc-02"), 3),
    ("Al Noor Trading & Contracting", ("sc-01",), 40),
    ("Noor Al Khaleej Est.", ("sc-01",), 75),
    ("مؤسسة الأمل للتجارة", ("sc-03",), 12),
    ("مؤسسة الأمل الحديثة", ("sc-03",), 60),
    ("شركة إتقان للمقاولات", ("sc-03",), 30),
]
CLUSTER_SUPPLIERS_A = ["Gulf Cooling Supplies", "Gulf Cooling Systems"]
BOTH_PARTNER_A = "Al Jazeera Electronics"
HOMONYM_CUSTOMER_B = "Al Noor Trading"  # same name as in A (SC-04)

# Targets (spec §7.3, §7.4)
TARGETS = {
    "A": {"customers": 240, "suppliers": 24, "both": 1, "storable": 160, "consumable": 0, "service": 6},
    "B": {"customers": 90, "suppliers": 10, "both": 0, "storable": 85, "consumable": 5, "service": 0},
}
ARABIC_SHARE = Decimal("0.60")

BEHAVIOUR_SHARES = {  # spec §8.7
    "A": [("cash", 15), ("on_time", 50), ("late", 25), ("partial", 8), ("defaulter", 2)],
    "B": [("cash", 5), ("on_time", 55), ("late", 25), ("partial", 10), ("defaulter", 5)],
}
HOME_BRANCH_WEIGHTS = {"A": [("ruh", 45), ("jed", 35), ("dmm", 20)], "B": [("ruh", 65), ("bur", 35)]}
MULTI_BRANCH_SHARE = {"A": 0.10, "B": 0.0}
LATE_JOINER_SHARE = 0.30
CHURN_SHARE = 0.08
B_LOST_MAJOR_CUSTOMER_ON = date(2025, 7, 1)  # SC-15

UNIT_BY_SUBCATEGORY_B = {"PAP-CPY": "rm", "PAP-ENV": "pk", "CLN-CON": "pk"}

# --------------------------------------------------------------------------- helpers


def _money(value) -> Decimal:
    return (Decimal(value) / FIVE_CENTS).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * FIVE_CENTS


def _uniform_money(rng, low: Decimal, high: Decimal) -> Decimal:
    return _money(low + (high - low) * Decimal(str(round(rng.random(), 6))))


def _weighted(rng, options):
    total = sum(weight for _, weight in options)
    point = rng.random() * total
    for value, weight in options:
        point -= weight
        if point < 0:
            return value
    return options[-1][0]


def _random_date(rng, start: date, end: date) -> date:
    if end <= start:
        return start
    return start + timedelta(days=rng.randrange((end - start).days + 1))


# --------------------------------------------------------------------------- builders


def _build_structure(md: MasterData, streams: RandomStreams) -> None:
    preopen = md.config.profile.preopen_start
    for company in COMPANIES:
        md.companies.append(company)
        c = company.code
        for suffix, name, city, opens in BRANCHES[c]:
            md.branches.append(BranchSpec(f"{c}:br:{suffix}", c, name, city, opens or preopen))

        rng = streams.stream(c, "people")
        full_names = [f"{first} {family}" for first in people.FIRST_NAMES for family in people.FAMILY_NAMES]
        rng.shuffle(full_names)
        for index, (local, user_type, branch, roles, active, purpose) in enumerate(USERS[c]):
            md.users.append(
                UserSpec(
                    key=f"{c}:user:{local}",
                    company=c,
                    email=f"{local}@{company.email_domain}",
                    full_name=full_names[index],
                    user_type=user_type,
                    branch=f"{c}:br:{branch}" if branch else None,
                    roles=roles,
                    is_active=active,
                    purpose=purpose,
                )
            )

        for suffix, branch, name, wtype, keeper in WAREHOUSES[c]:
            md.warehouses.append(
                WarehouseSpec(f"{c}:wh:{suffix}", c, f"{c}:br:{branch}", name, wtype, f"{c}:user:{keeper}" if keeper else None)
            )


def _build_products(md: MasterData, streams: RandomStreams) -> None:
    for company, categories, brands in (
        ("A", product_names.CATEGORIES_A, product_names.BRANDS_A),
        ("B", product_names.CATEGORIES_B, product_names.BRANDS_B),
    ):
        rng = streams.stream(company, "products")
        clusters = [cp for cp in product_names.CLUSTER_PRODUCTS_A] if company == "A" else []

        for top_code, top_name, markup, subs in categories:
            top_key = f"{company}:cat:{top_code}"
            md.categories.append(CategorySpec(top_key, company, top_code, top_name, None, markup))
            for sub_code, sub_name, low, high, models, brand_count in subs:
                sub_key = f"{company}:cat:{sub_code}"
                md.categories.append(CategorySpec(sub_key, company, sub_code, sub_name, top_key, markup))
                sub_brands = list(brands)
                rng.shuffle(sub_brands)
                entries = [(f"{brand} {model}", None) for model in models for brand in sub_brands[:brand_count]]
                entries += [(name, cost) for code, name, cost in clusters if code == sub_code]
                ranks = list(range(1, len(entries) + 1))
                rng.shuffle(ranks)
                unit = UNIT_BY_SUBCATEGORY_B.get(sub_code, "pcs") if company == "B" else "pcs"
                for (name, fixed_cost), rank in zip(entries, ranks):
                    cost = fixed_cost if fixed_cost is not None else _uniform_money(rng, low, high)
                    sale = _money(cost * (markup + Decimal(str(round(rng.uniform(-0.03, 0.03), 4)))))
                    tags = ("sc-01", "sc-02", "sc-05") if fixed_cost is not None else ()
                    md.products.append(
                        ProductSpec(
                            key=f"{company}:prod:{len(md.of('products', company)) + 1:04d}",
                            company=company, name=name, category=sub_key, unit=unit,
                            product_type="storable", cost_price=cost, sale_price=sale,
                            popularity=rank, tags=tags,
                        )
                    )

        if company == "B":
            top_key = "B:cat:CLN"
            for sub_code, sub_name, low, high, models in product_names.CONSUMABLES_B:
                sub_key = f"B:cat:{sub_code}"
                markup = next(c.markup for c in md.categories if c.key == top_key)
                md.categories.append(CategorySpec(sub_key, "B", sub_code, sub_name, top_key, markup))
                for rank, model in enumerate(models, start=1):
                    cost = _uniform_money(rng, low, high)
                    md.products.append(
                        ProductSpec(
                            key=f"B:prod:{len(md.of('products', 'B')) + 1:04d}", company="B", name=model,
                            category=sub_key, unit=UNIT_BY_SUBCATEGORY_B[sub_code], product_type="consumable",
                            cost_price=cost, sale_price=_money(cost * markup), popularity=rank,
                        )
                    )
        else:
            for top_code, top_name, services in product_names.SERVICES_A:
                top_key = f"A:cat:{top_code}"
                md.categories.append(CategorySpec(top_key, "A", top_code, top_name, None, None))
                for rank, (name, price) in enumerate(services, start=1):
                    md.products.append(
                        ProductSpec(
                            key=f"A:prod:{len(md.of('products', 'A')) + 1:04d}", company="A", name=name,
                            category=top_key, unit="srv", product_type="service",
                            cost_price=Decimal("0.00"), sale_price=price, popularity=rank, tags=("sc-09",),
                        )
                    )

        # Inactive-with-history and never-sold products, drawn among generic storables.
        generic = [p for p in md.of("products", company) if p.product_type == "storable" and not p.tags]
        picks = rng.sample(generic, 3 if company == "A" else 2)
        window_end = md.config.fixed_today
        deactivate_on = _random_date(rng, md.config.profile.sales_start + (window_end - md.config.profile.sales_start) // 2, window_end)
        replace = {picks[0].key: {"deactivate_on": deactivate_on, "tags": ("sc-11", "inactive")}}
        for dead in picks[1:]:
            replace[dead.key] = {"tags": ("sc-11", "dead_stock")}
        md.products = [
            ProductSpec(**{**p.__dict__, **replace[p.key]}) if p.key in replace else p for p in md.products
        ]


def _name_pools(streams: RandomStreams):
    rng = streams.stream("*", "partner-names")
    arabic = [p.format(stem=s) for s in partner_names.ARABIC_STEMS for p in partner_names.ARABIC_PATTERNS]
    english = [p.format(stem=s) for s in partner_names.ENGLISH_STEMS for p in partner_names.ENGLISH_PATTERNS]
    suppliers = [p.format(stem=s) for s in partner_names.SUPPLIER_STEMS for p in partner_names.SUPPLIER_PATTERNS]
    for pool in (arabic, english, suppliers):
        rng.shuffle(pool)
    return arabic, english, suppliers


def _build_partners(md: MasterData, streams: RandomStreams) -> None:
    profile = md.config.profile
    window_start, window_end = profile.sales_start, md.config.fixed_today
    arabic, english, supplier_pool = _name_pools(streams)
    branches = {b.key: b for b in md.branches}

    for company in ("A", "B"):
        rng = streams.stream(company, "partners")
        target = TARGETS[company]
        branch_keys = [b.key for b in md.of("branches", company)]
        city_of = {b.key: b.city for b in md.of("branches", company)}

        def customer(name, *, tier=None, behaviour=None, home=None, popularity=None, tags=(),
                     starts_on=None, churns_on=None, partner_type="customer", second=None):
            behaviour = behaviour or _weighted(rng, BEHAVIOUR_SHARES[company])
            if tier is None:
                tier = "cash" if behaviour == "cash" else ("net30" if rng.random() < 0.6 else "net60")
            home = home or f"{company}:br:{_weighted(rng, HOME_BRANCH_WEIGHTS[company])}"
            opens = branches[home].opens_on
            if starts_on is None:
                starts_on = window_start if rng.random() >= LATE_JOINER_SHARE else _random_date(
                    rng, window_start, max(window_start, window_end - timedelta(days=30)))
            starts_on = max(starts_on, opens)
            if tier == "cash":
                limit = Decimal("0.00")
            elif tier == "net30":
                limit = Decimal(rng.randrange(4, 41) * 5000).quantize(Decimal("0.01"))
            else:
                limit = Decimal(rng.randrange(10, 101) * 5000).quantize(Decimal("0.01"))
            return PartnerSpec(
                key=f"{company}:cust:{len([p for p in md.of('partners', company) if p.partner_type != 'supplier']) + 1:04d}",
                company=company, name=name, partner_type=partner_type, city=city_of[home], home_branch=home,
                second_branch=second, tier=tier, behaviour=behaviour, popularity=popularity,
                starts_on=starts_on, churns_on=churns_on, credit_limit=limit, tags=tags,
            )

        # Walk-in cash customers, one per branch.
        for branch_key in branch_keys:
            suffix = branch_key.rsplit(":", 1)[1]
            md.partners.append(customer(CASH_CUSTOMER_NAMES[suffix], tier="cash", behaviour="cash", home=branch_key,
                                        starts_on=window_start, tags=("cash_customer",)))

        planted = []
        if company == "A":
            for name, tags, rank in CLUSTER_CUSTOMERS_A:
                planted.append((name, tags, rank))
        else:
            planted.append((HOMONYM_CUSTOMER_B, ("sc-04",), 8))

        generic_count = target["customers"] - len(branch_keys) - len(planted)
        n_arabic = int((ARABIC_SHARE * generic_count).to_integral_value(rounding=ROUND_HALF_UP))
        generic_names = [arabic.pop(0) for _ in range(n_arabic)] + [english.pop(0) for _ in range(generic_count - n_arabic)]
        rng.shuffle(generic_names)

        # Popularity ranks among B2B customers; planted names keep their fixed rank.
        b2b_total = generic_count + len(planted)
        reserved = {rank for _, _, rank in planted}
        free_ranks = [r for r in range(1, b2b_total + 1) if r not in reserved]
        rng.shuffle(free_ranks)

        for name, tags, rank in planted:
            md.partners.append(customer(name, behaviour="on_time", popularity=rank, tags=tags,
                                        home=f"{company}:br:ruh", starts_on=window_start))
        for name, rank in zip(generic_names, free_ranks):
            behaviour = _weighted(rng, BEHAVIOUR_SHARES[company])
            if behaviour == "cash":
                behaviour = "on_time"  # B2B customers are on account; walk-in cash goes to the cash customers
            spec = customer(name, behaviour=behaviour, popularity=rank)
            if company == "A" and rng.random() < MULTI_BRANCH_SHARE[company]:
                others = [k for k in branch_keys if k != spec.home_branch]
                spec = PartnerSpec(**{**spec.__dict__, "second_branch": rng.choice(others), "tags": spec.tags + ("sc-12",)})
            if rng.random() < CHURN_SHARE:
                first, last = spec.starts_on + timedelta(days=90), window_end - timedelta(days=60)
                if first < last:
                    spec = PartnerSpec(**{**spec.__dict__, "churns_on": _random_date(rng, first, last), "tags": spec.tags + ("churned",)})
            md.partners.append(spec)

        # The rank-1 customer of B leaves on 2025-07-01 (SC-15), if the window reaches it.
        if company == "B" and B_LOST_MAJOR_CUSTOMER_ON <= window_end:
            md.partners = [
                PartnerSpec(**{**p.__dict__, "churns_on": B_LOST_MAJOR_CUSTOMER_ON, "tags": p.tags + ("sc-15",)})
                if p.company == "B" and p.popularity == 1 else p
                for p in md.partners
            ]

        # One customer with history is deactivated late in the window (SC-11).
        candidates = [p for p in md.of("partners", company) if p.partner_type == "customer" and not p.tags]
        inactive = rng.choice(candidates)
        md.partners = [
            PartnerSpec(**{**p.__dict__, "churns_on": p.churns_on or _random_date(rng, window_start + (window_end - window_start) // 2, window_end),
                           "deactivate_on": window_end, "tags": p.tags + ("sc-11", "inactive")})
            if p.key == inactive.key else p
            for p in md.partners
        ]

        if company == "A":
            md.partners.append(customer(BOTH_PARTNER_A, partner_type="both", behaviour="on_time", popularity=None,
                                        home="A:br:ruh", starts_on=window_start, tags=("sc-14",)))

        # Suppliers
        supplier_names = (CLUSTER_SUPPLIERS_A if company == "A" else []) + [
            supplier_pool.pop(0) for _ in range(target["suppliers"] - (2 if company == "A" else 0))
        ]
        for index, name in enumerate(supplier_names, start=1):
            md.partners.append(
                PartnerSpec(
                    key=f"{company}:sup:{index:04d}", company=company, name=name, partner_type="supplier",
                    city=city_of[branch_keys[0]], home_branch=None, tier="net45",
                    behaviour="on_time" if rng.random() < 0.85 else "late",
                    starts_on=profile.preopen_start, lead_time_days=rng.randrange(3, 15),
                    tags=("sc-01",) if name in CLUSTER_SUPPLIERS_A else (),
                )
            )


def _cluster_checks() -> list[ClusterCheck]:
    return [
        ClusterCheck("SC-01", "A", "customer", "Al Noor", "ambiguous", ("Al Noor Trading", "Al Noor Trading & Contracting")),
        ClusterCheck("SC-02", "A", "customer", "Al Noor Trading", "exact", ("Al Noor Trading",)),
        ClusterCheck("SC-03", "A", "customer", "الأمل", "ambiguous", ("مؤسسة الأمل للتجارة", "مؤسسة الأمل الحديثة")),
        ClusterCheck("SC-03", "A", "customer", "مؤسسه الامل للتجاره", "exact", ("مؤسسة الأمل للتجارة",)),
        ClusterCheck("SC-03", "A", "customer", "شركه اتقان", "resolves", ("شركة إتقان للمقاولات",)),
        ClusterCheck("SC-01", "A", "supplier", "Gulf Cooling", "ambiguous", ("Gulf Cooling Supplies", "Gulf Cooling Systems")),
        ClusterCheck("SC-01", "A", "product", "18000 BTU", "ambiguous", ()),
        ClusterCheck("SC-02", "A", "product", "Split AC 18000 BTU", "exact", ("Split AC 18000 BTU",)),
        ClusterCheck("SC-02", "A", "product", "LED TV 55 inch", "exact", ("LED TV 55 inch",)),
        ClusterCheck("SC-01", "A", "product", "55 inch", "ambiguous", ()),
        ClusterCheck("SC-05", "A", "product", "K-200", "ambiguous", ("Kettle K-200", "Kettle K-2000")),
        ClusterCheck("SC-05", "A", "product", "Kettle K-200", "exact", ("Kettle K-200",)),
        ClusterCheck("SC-01", "A", "warehouse", "Riyadh", "ambiguous", ("Riyadh Main", "Riyadh Showroom")),
        ClusterCheck("SC-04", "B", "customer", "Al Noor Trading", "exact", ("Al Noor Trading",)),
        ClusterCheck("SC-04", "B", "warehouse", "Riyadh Main", "exact", ("Riyadh Main",)),
    ]


# --------------------------------------------------------------------------- validation


def validate(md: MasterData) -> None:
    errors = []
    for company in ("A", "B"):
        target = TARGETS[company]
        partners = md.of("partners", company)
        counts = {
            "customers": sum(p.partner_type == "customer" for p in partners),
            "suppliers": sum(p.partner_type == "supplier" for p in partners),
            "both": sum(p.partner_type == "both" for p in partners),
        }
        for product_type in ("storable", "consumable", "service"):
            counts[product_type] = sum(p.product_type == product_type for p in md.of("products", company))
        for name, expected in target.items():
            if counts[name] != expected:
                errors.append(f"{company}: {counts[name]} {name}, expected {expected}")

        for entity_type in ("customer", "supplier", "product", "warehouse"):
            normalized = [normalize_name(n) for n in md.names(company, entity_type)]
            if len(normalized) != len(set(normalized)):
                errors.append(f"{company}: duplicate normalized {entity_type} names")

        for product in md.of("products", company):
            if product.product_type != "service" and not product.sale_price > product.cost_price > 0:
                errors.append(f"{product.key}: prices {product.cost_price} / {product.sale_price}")

    for check in md.cluster_checks:
        tier, matches = match_names(md.names(check.company, check.entity_type), check.query)
        if check.kind == "exact":
            ok = tier == 2 and tuple(matches) == check.expected
        elif check.kind == "resolves":
            ok = len(matches) == 1 and tuple(matches) == check.expected
        else:
            ok = 2 <= len(matches) <= 10 and set(check.expected) <= set(matches)
            if check.expected and check.entity_type != "product":
                ok = ok and set(matches) == set(check.expected)
        if not ok:
            errors.append(f"{check.sc_id} {check.company} {check.entity_type} '{check.query}': {check.kind} failed, got tier {tier} {matches}")

    # Walk-in cash customers share their generic names ("عميل نقدي — الرياض") on purpose.
    generic_a = {normalize_name(p.name) for p in md.of("partners", "A") if "cash_customer" not in p.tags}
    generic_b = {normalize_name(p.name) for p in md.of("partners", "B") if "cash_customer" not in p.tags}
    shared = generic_a & generic_b
    if shared != {normalize_name(HOMONYM_CUSTOMER_B)}:
        errors.append(f"partner names shared by A and B: {sorted(shared)}")

    if errors:
        raise CatalogError("; ".join(errors))


def build_catalog(config: RunConfig, streams: RandomStreams) -> MasterData:
    md = MasterData(config=config)
    _build_structure(md, streams)
    _build_products(md, streams)
    _build_partners(md, streams)
    md.cluster_checks = _cluster_checks()
    validate(md)
    return md
