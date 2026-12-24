"""Ground-truth tables GT-01..GT-13 (spec §14.3).

Each table is a list of rows (tuples) plus a column spec. Branch rows hold the
documents of that branch; ``company`` rows are the sum over the branches and
are stored, not left to the reader. Rows are sorted by their key columns.
"""

import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from apps.accounting.models import JournalItem
from apps.accounting.services.reports import branch_entry_q
from apps.core.models.company import Branch
from apps.inventory.models import Product
from apps.users.models import User
from apps.users.roles import has_company_wide_access

from ..synthetic.masterdata.catalog import MasterData
from ..synthetic.planner.model import Plan
from ..synthetic.text import normalize_name
from .codes import KEY_PATTERN, Codes
from .facts import Facts

ZERO = Decimal("0.00")
CENT = Decimal("0.01")


@dataclass(frozen=True)
class Column:
    name: str
    kind: str  # code, date, month, amount, quantity, integer, boolean, text


@dataclass
class Table:
    id: str
    file: str
    columns: tuple[Column, ...]
    keys: int  # number of leading key columns
    provenance: str  # "plan+db", "db", "plan"
    rows: list
    description: str = ""


def cols(spec: str) -> tuple[Column, ...]:
    return tuple(Column(*item.split(":")) for item in spec.split())


def month(d: date) -> str:
    return d.strftime("%Y-%m")


def _with_company_scope(groups: dict) -> dict:
    """groups: (company, branch, *rest) -> list of measures. Adds (company, "company", *rest) sums."""
    out = dict(groups)
    total = defaultdict(lambda: None)
    for key, measures in groups.items():
        k = (key[0], "company", *key[2:])
        total[k] = measures if total[k] is None else [a + b for a, b in zip(total[k], measures)]
    out.update(total)
    return out


def _grouped(items, keyfn, measurefn, distinct_doc=None):
    groups, docs = {}, defaultdict(set)
    for item in items:
        key = keyfn(item)
        m = measurefn(item)
        groups[key] = m if key not in groups else [a + b for a, b in zip(groups[key], m)]
        if distinct_doc:
            docs[key].add(distinct_doc(item))
            docs[(key[0], "company", *key[2:])].add(distinct_doc(item))
    groups = _with_company_scope(groups)
    rows = []
    for key in sorted(groups):
        measures = list(groups[key])
        if distinct_doc:
            measures.append(len(docs[key]))
        rows.append((*key, *measures))
    return rows


def sales_tables(f: Facts) -> list[Table]:
    def m(s):
        return [s.total, s.quantity, 1]

    def reorder(rows):  # (keys..., revenue, quantity, line_count, invoice_count) -> revenue, quantity, invoice_count, line_count
        return [(*r[:-4], r[-4], r[-3], r[-1], r[-2]) for r in rows]

    daily = reorder(_grouped(f.sales, lambda s: (s.company, s.branch, s.date), m, lambda s: s.doc))
    by_customer = [r[:-1] for r in reorder(_grouped(f.sales, lambda s: (s.company, s.branch, month(s.date), s.customer), m, lambda s: s.doc))]
    by_product = [r[:-1] for r in reorder(_grouped(f.sales, lambda s: (s.company, s.branch, month(s.date), s.product, s.category), m, lambda s: s.doc))]
    return [
        Table("GT-01", "sales_daily.csv", cols("company:code scope:code date:date revenue:amount quantity:quantity invoice_count:integer line_count:integer"), 3, "plan+db", daily,
              "Posted, not cancelled sales invoices per day."),
        Table("GT-02", "sales_monthly_by_customer.csv", cols("company:code scope:code month:month customer_code:code revenue:amount quantity:quantity invoice_count:integer"), 4, "plan+db", by_customer,
              "Posted sales per month and customer."),
        Table("GT-03", "sales_monthly_by_product.csv", cols("company:code scope:code month:month product_code:code category_code:code revenue:amount quantity:quantity invoice_count:integer"), 5, "plan+db", by_product,
              "Posted sales per month and product (leaf category)."),
    ]


def purchase_tables(f: Facts) -> list[Table]:
    def m(p):
        return [p.lines_total, p.extras, p.total]

    daily = _grouped(f.purchases, lambda p: (p.company, p.branch, p.date), m, lambda p: p.doc)
    by_supplier = _grouped(f.purchases, lambda p: (p.company, p.branch, month(p.date), p.supplier), m, lambda p: p.doc)
    by_product = _grouped(f.purchase_lines, lambda p: (p.company, p.branch, month(p.date), p.product, p.category), lambda p: [p.total, p.quantity], lambda p: p.doc)
    measures = "amount:amount extras:amount total_amount:amount invoice_count:integer"
    return [
        Table("GT-04a", "purchases_daily.csv", cols(f"company:code scope:code date:date {measures}"), 3, "plan+db", daily,
              "Posted purchase invoices per day: line totals, shipping + clearance, total."),
        Table("GT-04b", "purchases_monthly_by_supplier.csv", cols(f"company:code scope:code month:month supplier_code:code {measures}"), 4, "plan+db", by_supplier,
              "Posted purchases per month and supplier."),
        Table("GT-04c", "purchases_monthly_by_product.csv", cols("company:code scope:code month:month product_code:code category_code:code amount:amount quantity:quantity invoice_count:integer"), 5, "plan+db", by_product,
              "Posted purchase lines per month and product (without extras)."),
    ]


def payment_tables(f: Facts) -> list[Table]:
    def m(p):
        return [p.amount, 1]

    daily = _grouped(f.payments, lambda p: (p.company, p.branch, p.date, p.payment_type, p.method), m)
    by_partner = _grouped(f.payments, lambda p: (p.company, p.branch, month(p.date), p.payment_type, p.partner), m)
    return [
        Table("GT-05a", "payments_daily.csv", cols("company:code scope:code date:date payment_type:code method:code amount:amount count:integer"), 5, "plan+db", daily,
              "Posted, not cancelled payments per day, type (inbound/outbound) and method (cash/bank)."),
        Table("GT-05b", "payments_monthly_by_partner.csv", cols("company:code scope:code month:month payment_type:code partner_code:code amount:amount count:integer"), 5, "plan+db", by_partner,
              "Posted payments per month and partner."),
    ]


def month_ends(start: date, end: date) -> list[date]:
    out, y, m = [], start.year, start.month
    while True:
        last = date(y, m, calendar.monthrange(y, m)[1])
        if last >= end:
            break
        out.append(last)
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out + [end]


def open_item_tables(f: Facts, sales_start: date, fixed_today: date) -> list[Table]:
    """Open invoices at FIXED_TODAY and every month end: paid as of = allocations of payments dated <= cutoff (S-04)."""
    allocs = defaultdict(list)
    for a in f.allocations:
        allocs[a.invoice].append((a.date, a.amount))
    rows = {}
    for cutoff in month_ends(sales_start, fixed_today):
        groups = {}
        for inv in f.open_invoices:
            if inv.date > cutoff:
                continue
            due = inv.total - sum((amt for d, amt in allocs[inv.doc] if d <= cutoff), ZERO)
            if due <= 0:
                continue
            for scope in (inv.branch, "company"):
                key = (inv.company, scope, inv.kind, inv.partner, cutoff)
                count, amount, oldest = groups.get(key, (0, ZERO, inv.date))
                groups[key] = (count + 1, amount + due, min(oldest, inv.date))
        rows.update(groups)
    open_rows = [(*k, *v) for k, v in sorted(rows.items())]

    allocated = defaultdict(lambda: ZERO)
    for a in f.allocations:
        allocated[a.payment] += a.amount
    unalloc = {}
    for p in f.payments:
        left = p.amount - allocated[p.doc]
        if left <= 0:
            continue
        for scope in (p.branch, "company"):
            key = (p.company, scope, p.payment_type, p.partner)
            count, amount = unalloc.get(key, (0, ZERO))
            unalloc[key] = (count + 1, amount + left)
    unalloc_rows = [(*k, *v) for k, v in sorted(unalloc.items())]
    return [
        Table("GT-06a", "open_items.csv", cols("company:code scope:code doc_kind:code partner_code:code cutoff:date invoice_count:integer amount_due:amount oldest_invoice_date:date"), 5, "plan+db", open_rows,
              "Open posted invoices (amount due > 0) at FIXED_TODAY and every month end; paid as of the cut-off from allocations of payments dated on or before it."),
        Table("GT-06b", "unallocated_payments.csv", cols("company:code scope:code payment_type:code partner_code:code count:integer unallocated_amount:amount"), 4, "plan+db", unalloc_rows,
              "Posted payments with an unallocated remainder at FIXED_TODAY (advances, overpayments)."),
    ]


def stock_balance_table(f: Facts, codes: Codes) -> Table:
    product_company = {pk: codes.company_by_pk[c] for pk, c in Product.objects.values_list("pk", "company_id")}
    cost = {(product_company[pk], codes.product_by_pk[pk][0]): avg for pk, avg in Product.objects.values_list("pk", "average_cost")}
    rows = []
    for b in f.balances:
        avg = cost[(b.company, b.product)]
        value = (b.quantity * avg).quantize(CENT, rounding=ROUND_HALF_UP)
        rows.append((b.company, b.branch, b.warehouse, b.product, b.quantity, b.reorder_point, b.quantity <= b.reorder_point, avg, value))
    return Table("GT-07", "stock_balances.csv",
                 cols("company:code scope:code warehouse_code:code product_code:code quantity:quantity reorder_point:quantity is_low_stock:boolean average_cost:amount estimated_value:amount"),
                 4, "plan+db", sorted(rows),
                 "Stock per warehouse and product at FIXED_TODAY. Quantity and reorder point: plan + db; average cost and value: db. Low stock = quantity <= reorder point (as the ERP)."
                 )


def movement_table(f: Facts) -> Table:
    index = {"in": 0, "out": 1, "transfer_in": 2, "transfer_out": 3}
    groups = {}
    for mv in f.movements:
        key = (mv.company, mv.branch, mv.warehouse, mv.product, month(mv.date))
        q = groups.setdefault(key, [Decimal("0"), Decimal("0"), Decimal("0"), Decimal("0")])
        q[index[mv.direction]] += mv.quantity
    rows = [(*k, *v) for k, v in sorted(groups.items())]
    return Table("GT-08", "stock_movements_monthly.csv",
                 cols("company:code scope:code warehouse_code:code product_code:code month:month qty_in:quantity qty_out:quantity qty_transfer_in:quantity qty_transfer_out:quantity"),
                 5, "plan+db", rows,
                 "Posted stock movements per warehouse, product and month. IN includes purchase receipts and the reversals of cancelled sales.")


def account_activity_table(codes: Codes) -> Table:
    rows = []
    base = JournalItem.objects.filter(entry__status="posted", entry__is_deleted=False)
    fields = ("entry__company_id", "entry__date", "account__code", "debit", "credit")
    groups = defaultdict(lambda: [ZERO, ZERO])
    for c, d, acc, debit, credit in base.values_list(*fields):
        g = groups[(codes.company_by_pk[c], "company", month(d), acc)]
        g[0] += debit
        g[1] += credit
    for branch in Branch.objects.all():
        for c, d, acc, debit, credit in base.filter(entry__in=_branch_entries(branch)).values_list(*fields):
            g = groups[(codes.company_by_pk[c], codes.branch_by_pk[branch.pk], month(d), acc)]
            g[0] += debit
            g[1] += credit
    rows = [(*k, *v) for k, v in sorted(groups.items())]
    return Table("GT-09", "account_activity_monthly.csv",
                 cols("company:code scope:code month:month account_code:code debit:amount credit:amount"), 4, "db", rows,
                 "Debit and credit of posted journal items per month and account. Branch rows use the ERP's branch attribution of entries (F-02 / S-10); company-level entries (opening capital, expenses) appear only in company rows.")


def _branch_entries(branch):
    from apps.accounting.models import JournalEntry
    return JournalEntry._base_manager.filter(branch_entry_q(branch)).values("pk")


def dashboard_table(f: Facts) -> Table:
    """The 7 fields of /api/core/dashboard/summary/ at FIXED_TODAY, from the facts (posted, not cancelled)."""
    groups = defaultdict(lambda: {"sales": ZERO, "purchases": ZERO, "in": ZERO, "out": ZERO, "products": set(), "qty": Decimal("0"), "low": 0})
    for s in f.sales:
        for scope in (s.branch, "company"):
            groups[(s.company, scope)]["sales"] += s.total
    for p in f.purchases:
        for scope in (p.branch, "company"):
            groups[(p.company, scope)]["purchases"] += p.total
    for p in f.payments:
        for scope in (p.branch, "company"):
            groups[(p.company, scope)]["in" if p.payment_type == "inbound" else "out"] += p.amount
    for b in f.balances:
        for scope in (b.branch, "company"):
            g = groups[(b.company, scope)]
            g["products"].add(b.product)
            g["qty"] += b.quantity
            g["low"] += 1 if b.quantity <= b.reorder_point else 0
    rows = []
    for key in sorted(groups):
        g = groups[key]
        rows.append((*key, g["sales"], g["purchases"], len(g["products"]), g["qty"], g["sales"] - g["in"], g["purchases"] - g["out"], g["low"]))
    return Table("GT-10", "dashboard_at_fixed_today.csv",
                 cols("company:code scope:code total_sales:amount total_purchases:amount inventory_items:integer inventory_quantity:quantity customers_receivable:amount suppliers_payable:amount low_stock_products:integer"),
                 2, "plan+db", rows,
                 "Dashboard summary per company and branch. Receivable/payable here are sales minus receipts (the dashboard's definition, F-10), not open invoices (GT-06).")


def entity_table(md: MasterData, codes: Codes, fixed_today: date) -> Table:
    e = codes.entity
    category = {c.key: c for c in md.categories}
    clusters = {}
    for check in md.cluster_checks:
        for name in check.expected:
            clusters.setdefault((check.company, check.entity_type, name), set()).add(check.sc_id)

    def active(spec):
        deactivate = getattr(spec, "deactivate_on", None)
        return getattr(spec, "is_active", True) and not (deactivate and deactivate <= fixed_today)

    def cluster(company, kind, name):
        return ";".join(sorted(clusters.get((company, kind, name), ())))

    rows = []
    for b in md.branches:
        rows.append((b.company, "branch", e[b.key], b.name, normalize_name(b.name), e[b.key], True, "", "", ""))
    for w in md.warehouses:
        rows.append((w.company, "warehouse", e[w.key], w.name, normalize_name(w.name), e[w.branch], True, "", cluster(w.company, "warehouse", w.name), ""))
    for c in md.categories:
        rows.append((c.company, "category", c.code, c.name, normalize_name(c.name), "", True, category[c.parent].code if c.parent else "", "", ""))
    for p in md.products:
        rows.append((p.company, "product", e[p.key], p.name, normalize_name(p.name), "", active(p), category[p.category].code,
                     cluster(p.company, "product", p.name), ";".join(p.tags)))
    kinds = {"customer": "customer", "supplier": "supplier", "both": "partner"}
    for p in md.partners:
        kind = kinds[p.partner_type]
        lookup = "supplier" if p.partner_type == "supplier" else "customer"
        rows.append((p.company, kind, e[p.key], p.name, normalize_name(p.name), e[p.home_branch] if p.home_branch else "", active(p), "",
                     cluster(p.company, lookup, p.name) or cluster(p.company, "supplier", p.name), ";".join(p.tags)))
    return Table("GT-11", "entities.csv",
                 cols("company:code entity_type:code code:code name:text normalized_name:text home_branch:code is_active:boolean category_code:code cluster_id:code tags:text"),
                 3, "plan", sorted(rows),
                 "Every entity with its ERP code, name, normalized name (catalog v0.2 rules), activity at FIXED_TODAY and the lookup clusters it belongs to.")


def special_case_table(plan: Plan, codes: Codes) -> Table:
    rows = []
    for sc_id in sorted(plan.special_cases):
        for i, fact in enumerate(plan.special_cases[sc_id], start=1):
            keys = KEY_PATTERN.findall(fact)
            company = keys[0][0] if keys else (fact[0] if fact[:2] in ("A ", "B ") else "")
            rows.append((sc_id, i, company, codes.translate(fact)))
    return Table("GT-12", "special_cases.csv", cols("sc_id:code n:integer company:code fact:text"), 2, "plan", rows,
                 "Planted special cases (spec §10) with entity codes and document numbers (company/branch/number).")


def users_table(md: MasterData, codes: Codes) -> Table:
    db_users = {u.email: u for u in User.objects.all()}
    rows = []
    for u in md.users:
        user = db_users[u.email]
        scope = "company" if has_company_wide_access(user) else (codes.entity[u.branch] if u.branch else "none")
        rows.append((u.company, u.email, u.user_type, codes.entity[u.branch] if u.branch else "", ";".join(sorted(u.roles)),
                     "AIUser" in u.roles, u.is_active, scope))
    return Table("GT-13", "users.csv",
                 cols("company:code email:text user_type:code branch:code roles:text has_ai_user:boolean is_active:boolean expected_scope:code"),
                 2, "plan", sorted(rows),
                 "Synthetic users, their roles and the data scope every tool must apply for them (company-wide or one branch).")


def build_tables(md: MasterData, plan: Plan, codes: Codes, facts: Facts) -> list[Table]:
    cfg = md.config
    return [
        *sales_tables(facts),
        *purchase_tables(facts),
        *payment_tables(facts),
        *open_item_tables(facts, cfg.profile.sales_start, cfg.fixed_today),
        stock_balance_table(facts, codes),
        movement_table(facts),
        account_activity_table(codes),
        dashboard_table(facts),
        entity_table(md, codes, cfg.fixed_today),
        special_case_table(plan, codes),
        users_table(md, codes),
    ]


def plan_side_tables(md: MasterData, plan: Plan, codes: Codes, facts: Facts) -> dict:
    """The "plan+db" tables computed from plan facts only (stock balance without costs)."""
    cfg = md.config
    tables = [*sales_tables(facts), *purchase_tables(facts), *payment_tables(facts),
              *open_item_tables(facts, cfg.profile.sales_start, cfg.fixed_today), movement_table(facts), dashboard_table(facts)]
    out = {t.file: t.rows for t in tables}
    out["stock_balances.csv"] = sorted((b.company, b.branch, b.warehouse, b.product, b.quantity, b.reorder_point) for b in facts.balances)
    return out


def compare_with_plan(tables: list[Table], plan_side: dict) -> list[str]:
    errors = []
    for t in tables:
        if t.provenance != "plan+db":
            continue
        expected = plan_side[t.file]
        got = t.rows if t.file != "stock_balances.csv" else sorted(r[:6] for r in t.rows)
        if got != expected:
            diff = sorted(set(map(tuple, got)) ^ set(map(tuple, expected)))[:3]
            errors.append(f"{t.file}: database differs from the plan, e.g. {diff}")
    return errors

