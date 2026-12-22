"""Profiling checks P-01..P-13 (spec §15, FR-29).

Every check returns a ``Check`` with a status: ``pass``, ``fail`` (stops the
generation and the freeze), ``warn`` (reported, does not stop) or ``info``
(figures only). The checks read the database with plain ORM queries; P-07, P-11
and P-05 also use the plan and the catalog.
"""

import statistics
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count, F, Max, Min, Sum

from apps.accounting.models import Account, JournalEntry, JournalItem, Payment, PaymentAllocation
from apps.accounting.services.reports import FinancialReportService
from apps.core.models.company import Branch, Company
from apps.inventory.models import Product, StockBalance, StockMovement, StockTransaction, Warehouse
from apps.partners.models import Partner
from apps.purchases.models import PurchaseInvoice, PurchaseInvoiceItem
from apps.sales.models import SalesInvoice, SalesInvoiceItem

from ..synthetic import snapshot
from ..synthetic.masterdata.catalog import MasterData
from ..synthetic.planner import calendar as cal
from ..synthetic.planner.model import Plan
from ..synthetic.text import normalize_name

ZERO = Decimal("0.00")
MIN_FULL_MONTHS = 24  # D10
SEASONALITY_TOLERANCE = 0.30  # P-11

# P-01: business columns that must never be empty, per snapshot table.
REQUIRED = {
    "companies": ["name"],
    "branches": ["company", "code", "name"],
    "users": ["email", "user_type"],
    "accounts": ["company", "code", "name", "account_type"],
    "products": ["company", "sku", "name", "product_type", "unit", "category"],
    "warehouses": ["company", "code", "name", "branch"],
    "partners": ["company", "code", "name", "partner_type"],
    "stock_balances": ["company", "warehouse", "product", "quantity"],
    "stock_transactions": ["company", "code", "transaction_type", "date", "status"],
    "stock_movements": ["transaction", "product", "quantity"],
    "sales_invoices": ["company", "branch", "invoice_number", "customer", "warehouse", "date", "status", "total_amount"],
    "sales_invoice_items": ["invoice", "product", "quantity", "unit_price", "line_total"],
    "purchase_invoices": ["company", "branch", "invoice_number", "supplier", "warehouse", "invoice_date", "status", "total_amount"],
    "purchase_invoice_items": ["invoice", "product", "quantity", "unit_price", "line_total"],
    "payments": ["company", "branch", "voucher_number", "partner", "payment_type", "payment_method", "account", "amount", "date", "status"],
    "payment_allocations": ["payment", "invoice_object_id", "amount"],
    "journal_entries": ["company", "journal", "entry_number", "date", "status"],
    "journal_items": ["entry", "account"],
}


@dataclass
class Check:
    id: str
    name: str
    status: str = "pass"
    summary: str = ""
    details: dict = field(default_factory=dict)

    def fail(self, message):
        self.status = "fail"
        self.details.setdefault("failures", []).append(message)

    def warn(self, message):
        if self.status != "fail":
            self.status = "warn"
        self.details.setdefault("warnings", []).append(message)


@dataclass
class Context:
    md: MasterData
    plan: Plan
    company_code: dict  # Company pk -> "A"
    branch_code: dict  # Branch pk -> "A/BR-001"
    branch_of_spec: dict  # BranchSpec key -> "A/BR-001"
    snapshots: dict | None = None

    @property
    def config(self):
        return self.md.config


def build_context(md: MasterData, plan: Plan, snapshots: dict | None = None) -> Context:
    names = {c.name: c.code for c in md.companies}
    company_code = {pk: names[name] for pk, name in Company.objects.values_list("pk", "name")}
    branch_code, by_name = {}, {}
    for pk, c, code, name in Branch.objects.values_list("pk", "company_id", "code", "name"):
        branch_code[pk] = f"{company_code[c]}/{code}"
        by_name[(company_code[c], name)] = branch_code[pk]
    branch_of_spec = {s.key: by_name[(s.company, s.name)] for s in md.branches}
    return Context(md, plan, company_code, branch_code, branch_of_spec, snapshots)


def _q(value) -> str:
    return f"{Decimal(value).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)}"


# --------------------------------------------------------------------- P-01


def p01_completeness(ctx: Context) -> Check:
    c = Check("P-01", "Completeness")
    snaps = ctx.snapshots or snapshot.build_snapshots()
    nulls = {}
    for table, snap in snaps.items():
        header = snap["header"]
        counts = Counter()
        for row in snap["rows"]:
            for name, value in zip(header, row):
                if value == "":
                    counts[name] += 1
        nulls[table] = {k: v for k, v in sorted(counts.items())}
        for column in REQUIRED.get(table, []):
            if counts[column]:
                c.fail(f"{table}.{column}: {counts[column]} empty values")
    c.details["empty_values"] = nulls
    c.summary = "required business columns complete" if c.status == "pass" else "required columns with empty values"
    return c


# --------------------------------------------------------------------- P-02, P-03


def _full_months(start: date, end: date, months_with_sales: set) -> int:
    count, y, m = 0, start.year, start.month
    while True:
        last = cal.month_end(date(y, m, 1))
        if last > end:
            break
        if (y, m) in months_with_sales:
            count += 1
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return count


def p02_coverage(ctx: Context) -> Check:
    c = Check("P-02", "Date coverage")
    cfg = ctx.config
    coverage = {}
    for label, model, field_name in (("sales", SalesInvoice, "date"), ("purchases", PurchaseInvoice, "invoice_date"), ("payments", Payment, "date")):
        rows = model.objects.filter(status="posted").values("branch_id").annotate(first=Min(field_name), last=Max(field_name))
        for r in rows:
            coverage.setdefault(ctx.branch_code[r["branch_id"]], {})[label] = [r["first"].isoformat(), r["last"].isoformat()]
    c.details["first_last_by_branch"] = dict(sorted(coverage.items()))

    days = defaultdict(set)
    for b, d in SalesInvoice.objects.filter(status="posted").values_list("branch_id", "date").distinct():
        days[ctx.branch_code[b]].add(d)
    zero_months = {}
    opens = {ctx.branch_of_spec[s.key]: s.opens_on for s in ctx.md.branches}
    for branch, open_day in sorted(opens.items()):
        start = max(open_day, cfg.profile.sales_start)
        months = sorted({(d.year, d.month) for d in days[branch]})
        missing, d = [], start.replace(day=1)
        while d <= cfg.fixed_today:
            if (d.year, d.month) not in months:
                missing.append(d.strftime("%Y-%m"))
            d = cal.month_end(d) + timedelta(days=1)
        zero_months[branch] = missing
        if missing:
            c.warn(f"{branch}: months without posted sales after opening: {missing}")
    c.details["months_without_sales"] = zero_months

    full = {}
    for code, company_pk in ((code, pk) for pk, code in ctx.company_code.items()):
        months = {(d.year, d.month) for d in SalesInvoice.objects.filter(status="posted", company_id=company_pk).values_list("date", flat=True)}
        full[code] = _full_months(cfg.profile.sales_start, cfg.fixed_today, months)
    c.details["full_months_with_sales"] = full
    for code, n in sorted(full.items()):
        if n < MIN_FULL_MONTHS:
            message = f"company {code}: {n} full months of posted sales, D10 requires {MIN_FULL_MONTHS}"
            if cfg.profile.name == "full":
                c.fail(message)
            else:
                c.details.setdefault("notes", []).append(message + f" (not enforced for profile {cfg.profile.name})")
    c.summary = ", ".join(f"{k}: {v} full months" for k, v in sorted(full.items()))
    return c


def p03_window(ctx: Context) -> Check:
    c = Check("P-03", "Window")
    cfg = ctx.config
    for label, model, field_name in (("journal entries", JournalEntry, "date"), ("stock transactions", StockTransaction, "date"),
                                     ("sales invoices", SalesInvoice, "date"), ("purchase invoices", PurchaseInvoice, "invoice_date"),
                                     ("payments", Payment, "date")):
        n = model._base_manager.filter(**{f"{field_name}__gt": cfg.fixed_today}).count()
        if n:
            c.fail(f"{n} {label} dated after FIXED_TODAY {cfg.fixed_today}")
    early = SalesInvoice._base_manager.filter(date__lt=cfg.profile.sales_start).count()
    if early:
        c.fail(f"{early} sales invoices before {cfg.profile.sales_start}")
    c.summary = f"all documents within {cfg.profile.preopen_start}..{cfg.fixed_today}" if c.status == "pass" else "documents outside the window"
    return c


# --------------------------------------------------------------------- P-04


def _quantiles(values):
    values = sorted(values)
    if not values:
        return {}
    qs = statistics.quantiles(values, n=20, method="inclusive") if len(values) > 1 else [values[0]] * 19
    return {"min": float(values[0]), "p25": float(qs[4]), "median": float(qs[9]), "p75": float(qs[14]), "p95": float(qs[18]), "max": float(values[-1])}


def _gini(values):
    values = sorted(float(v) for v in values if v > 0)
    n = len(values)
    if n == 0:
        return 0.0
    cum = sum((i + 1) * v for i, v in enumerate(values))
    return round((2 * cum) / (n * sum(values)) - (n + 1) / n, 4)


def p04_distributions(ctx: Context) -> Check:
    c = Check("P-04", "Distributions", status="info")
    posted = SalesInvoice.objects.filter(status="posted")
    by_company = defaultdict(list)
    for company, total in posted.values_list("company_id", "total_amount"):
        by_company[ctx.company_code[company]].append(total)
    lines = defaultdict(list)
    for company, n in posted.annotate(n=Count("items")).values_list("company_id", "n"):
        lines[ctx.company_code[company]].append(n)
    c.details["invoice_value"] = {k: _quantiles(v) for k, v in sorted(by_company.items())}
    c.details["lines_per_invoice"] = {k: _quantiles(v) for k, v in sorted(lines.items())}

    monthly = defaultdict(lambda: ZERO)
    for company, branch, d, total in posted.values_list("company_id", "branch_id", "date", "total_amount"):
        monthly[(ctx.company_code[company], "company", d.strftime("%Y-%m"))] += total
        monthly[(ctx.company_code[company], ctx.branch_code[branch], d.strftime("%Y-%m"))] += total
    table = {}
    for (company, scope, month), total in sorted(monthly.items()):
        prev = monthly.get((company, scope, f"{int(month[:4]) - 1}{month[4:]}"))
        table.setdefault(f"{company} {scope}", {})[month] = {
            "revenue": _q(total), "yoy": round(float(total / prev - 1), 4) if prev else None,
        }
    c.details["monthly_revenue"] = table

    concentration = {}
    for company_pk, code in ctx.company_code.items():
        totals = sorted((t for _, t in posted.filter(company_id=company_pk).values("customer_id").annotate(t=Sum("total_amount")).values_list("customer_id", "t")), reverse=True)
        if not totals:
            continue
        overall = sum(totals)
        top = lambda share: float(sum(totals[: max(1, round(len(totals) * share))]) / overall)  # noqa: E731
        concentration[code] = {"customers": len(totals), "top10_share": round(top(0.10), 4), "top20_share": round(top(0.20), 4), "gini": _gini(totals)}
    c.details["customer_concentration"] = concentration

    seasons = {12: "winter", 1: "winter", 2: "winter", 3: "spring", 4: "spring", 5: "spring", 6: "summer", 7: "summer", 8: "summer", 9: "autumn", 10: "autumn", 11: "autumn"}
    mix = defaultdict(lambda: ZERO)
    category_top = _top_category_codes()
    for company, d, cat, total in SalesInvoiceItem.objects.filter(invoice__status="posted").values_list(
        "invoice__company_id", "invoice__date", "product__category_id", "line_total"
    ):
        mix[(ctx.company_code[company], seasons[d.month], category_top.get(cat, "?"))] += total
    out = {}
    for (company, season, cat), total in sorted(mix.items()):
        out.setdefault(company, {}).setdefault(season, {})[cat] = _q(total)
    c.details["category_mix_by_season"] = out
    c.summary = "; ".join(f"{k}: median invoice {v.get('median', 0):.2f} SAR, top 20 % customers {concentration.get(k, {}).get('top20_share', 0):.0%}"
                          for k, v in c.details["invoice_value"].items())
    return c


def _top_category_codes():
    from apps.inventory.models import Category

    cats = {pk: (parent, desc) for pk, parent, desc in Category.objects.values_list("pk", "parent_id", "description")}

    def top(pk):
        parent, desc = cats[pk]
        return top(parent) if parent else desc

    return {pk: top(pk) for pk in cats}


# --------------------------------------------------------------------- P-05


def p05_duplicates(ctx: Context) -> Check:
    c = Check("P-05", "Duplicates")
    expected = set()
    for check in ctx.md.cluster_checks:
        for name in check.expected:
            expected.add((check.company, normalize_name(name)))
    found = {}
    for label, model, kinds in (("products", Product, None), ("partners", Partner, None), ("warehouses", Warehouse, None)):
        groups = defaultdict(list)
        for company, name in model._base_manager.values_list("company_id", "name"):
            groups[(ctx.company_code[company], normalize_name(name))].append(name)
        dups = {f"{k[0]} {k[1]}": v for k, v in groups.items() if len(v) > 1}
        found[label] = dups
        for (company, norm), names in groups.items():
            if len(names) > 1 and (company, norm) not in expected:
                c.fail(f"unexpected {label} duplicate in {company}: {names}")
    c.details["normalized_name_duplicates"] = found

    for label, model, field_name in (("sales invoices", SalesInvoice, "invoice_number"), ("purchase invoices", PurchaseInvoice, "invoice_number"),
                                     ("payments", Payment, "voucher_number")):
        dup = model._base_manager.values("branch_id", field_name).annotate(n=Count("pk")).filter(n__gt=1).count()
        if dup:
            c.fail(f"{dup} duplicate {label} numbers within a branch")
    for label, model in (("journal entries", JournalEntry), ("stock transactions", StockTransaction)):
        field_name = "entry_number" if model is JournalEntry else "code"
        dup = model._base_manager.values("company_id", field_name).annotate(n=Count("pk")).filter(n__gt=1).count()
        if dup:
            c.fail(f"{dup} duplicate {label} numbers within a company")

    labelled = {a.date for a in ctx.plan.anomalies if a.kind == "duplicate_payment"}
    same = (Payment.objects.filter(status="posted").values("company_id", "partner_id", "amount", "date")
            .annotate(n=Count("pk")).filter(n__gt=1))
    unexpected = [f"{ctx.company_code[r['company_id']]} {r['date']} {r['amount']}" for r in same if r["date"] not in labelled]
    c.details["same_partner_amount_date_payments"] = {"total": same.count(), "unlabelled": unexpected}
    if unexpected:
        c.warn(f"{len(unexpected)} same partner + amount + date payment groups without an anomaly label")
    c.summary = "only the planted duplicates" if c.status == "pass" else "unexpected duplicates"
    return c


# --------------------------------------------------------------------- P-06


def p06_referential(ctx: Context) -> Check:
    c = Check("P-06", "Referential consistency")
    for label, model in (("sales", SalesInvoice), ("purchase", PurchaseInvoice)):
        bad = model._base_manager.exclude(warehouse__branch_id=F("branch_id")).count()
        if bad:
            c.fail(f"{bad} {label} invoices whose warehouse is not in the invoice's branch (F-11)")
        no_entry = model.objects.filter(status__in=["posted", "cancelled"], journal_entry__isnull=True).count()
        if no_entry:
            c.fail(f"{no_entry} posted {label} invoices without a journal entry")
    no_entry = Payment.objects.filter(status__in=["posted", "cancelled"], journal_entry__isnull=True).count()
    if no_entry:
        c.fail(f"{no_entry} posted payments without a journal entry")

    invoice_branch = {}
    for model in (SalesInvoice, PurchaseInvoice):
        invoice_branch.update({str(pk): b for pk, b in model._base_manager.values_list("pk", "branch_id")})
    mismatched = sum(
        1 for pay_branch, inv in PaymentAllocation._base_manager.filter(is_deleted=False).values_list("payment__branch_id", "invoice_object_id")
        if invoice_branch.get(str(inv)) != pay_branch
    )
    if mismatched:
        c.fail(f"{mismatched} allocations between a payment and an invoice of different branches")

    stock_tx = set(StockTransaction.objects.filter(status="posted").values_list("company_id", "source_warehouse_id", "reference"))
    for label, model, ttype in (("sales", SalesInvoice, "OUT"), ("purchase", PurchaseInvoice, "IN")):
        with_stock = model.objects.filter(status__in=["posted", "cancelled"]).filter(items__product__product_type__in=["storable", "consumable"]).distinct()
        missing = sum(1 for company, wh, number in with_stock.values_list("company_id", "warehouse_id", "invoice_number")
                      if (company, wh, number) not in stock_tx)
        if missing:
            c.fail(f"{missing} posted {label} invoices with stock lines but no stock transaction")
    c.summary = "consistent" if c.status == "pass" else "inconsistent references"
    return c


# --------------------------------------------------------------------- P-07


def p07_stock(ctx: Context) -> Check:
    c = Check("P-07", "Stock")
    moves = defaultdict(Decimal)
    for ttype, src, dst, prod, qty in StockMovement.objects.filter(transaction__status="posted").values_list(
        "transaction__transaction_type", "transaction__source_warehouse_id", "transaction__destination_warehouse_id", "product_id", "quantity"
    ):
        if ttype == "TRANSFER":
            moves[(src, prod)] -= qty
            moves[(dst, prod)] += qty
        elif ttype == "IN":
            moves[(src or dst, prod)] += qty
        else:
            moves[(src or dst, prod)] -= qty
    wh_code = {pk: f"{ctx.company_code[c_]}/{code}" for pk, c_, code in Warehouse.objects.values_list("pk", "company_id", "code")}
    low = Counter()
    mismatches = negative = 0
    for wh, prod, qty, rop in StockBalance.objects.values_list("warehouse_id", "product_id", "quantity", "reorder_point"):
        if moves.get((wh, prod), Decimal("0")) != qty:
            mismatches += 1
        if qty < 0:
            negative += 1
        if qty <= rop:
            low[wh_code[wh]] += 1
    if mismatches:
        c.fail(f"{mismatches} balances differ from the sum of their movements")
    if negative:
        c.fail(f"{negative} negative balances")
    c.details["low_stock_by_warehouse"] = dict(sorted(low.items()))
    c.details["lost_demand_units"] = {f"{k[0]} {k[1]}": float(v) for k, v in sorted(ctx.plan.lost_demand.items())}
    c.summary = f"balances = Σ movements, none negative; {sum(low.values())} low-stock balances" if c.status == "pass" else "stock inconsistencies"
    return c


# --------------------------------------------------------------------- P-08


def p08_receivables(ctx: Context) -> Check:
    c = Check("P-08", "Receivables and payables")
    for company_pk, code in sorted(ctx.company_code.items(), key=lambda x: x[1]):
        for kind, model, acc_code, ptype, sign in (("receivables", SalesInvoice, "1003", "inbound", 1), ("payables", PurchaseInvoice, "2001", "outbound", -1)):
            open_amount = model.objects.filter(company_id=company_pk, status="posted").aggregate(
                t=Sum(F("total_amount") - F("amount_paid")))["t"] or ZERO
            ledger = JournalItem.objects.filter(entry__company_id=company_pk, entry__status="posted", account__code=acc_code).aggregate(
                d=Sum("debit"), c=Sum("credit"))
            balance = sign * ((ledger["d"] or ZERO) - (ledger["c"] or ZERO))
            payments = Payment.objects.filter(company_id=company_pk, status="posted", payment_type=ptype)
            paid = payments.aggregate(t=Sum("amount"))["t"] or ZERO
            allocated = PaymentAllocation._base_manager.filter(is_deleted=False, payment__in=payments).aggregate(t=Sum("amount"))["t"] or ZERO
            unallocated = paid - allocated
            c.details[f"{code} {kind}"] = {"open_invoices": _q(open_amount), "ledger": _q(balance), "unallocated_payments": _q(unallocated)}
            if open_amount != balance + unallocated:
                c.fail(f"{code} {kind}: open invoices {open_amount} != ledger {balance} + unallocated payments {unallocated}")
    c.summary = "open invoices = control account + unallocated payments" if c.status == "pass" else "control accounts do not reconcile"
    return c


# --------------------------------------------------------------------- P-09


def p09_ledger(ctx: Context, account_activity=None) -> Check:
    c = Check("P-09", "Ledger")
    items = JournalItem.objects.filter(entry__status="posted", entry__is_deleted=False)
    monthly = defaultdict(lambda: [ZERO, ZERO])
    per_account = defaultdict(lambda: [ZERO, ZERO])
    for company, d, acc, debit, credit in items.values_list("entry__company_id", "entry__date", "account__code", "debit", "credit"):
        code = ctx.company_code[company]
        m = monthly[(code, d.strftime("%Y-%m"))]
        m[0] += debit
        m[1] += credit
        a = per_account[(code, acc)]
        a[0] += debit
        a[1] += credit
    unbalanced = [f"{k[0]} {k[1]}" for k, (d, cr) in sorted(monthly.items()) if d != cr]
    if unbalanced:
        c.fail(f"trial balance off in {unbalanced[:5]}")
    for company_pk, code in ctx.company_code.items():
        company = Company.objects.get(pk=company_pk)
        tb = FinancialReportService.trial_balance(company)
        if not tb["totals"]["is_balanced"]:
            c.fail(f"{code}: report trial balance not balanced")
        report = {}
        for section in tb["sections"]:
            for row in section["accounts"]:
                report[row["account_code"] if "account_code" in row else row.get("code")] = row
        for (comp, acc), (d, cr) in per_account.items():
            if comp != code:
                continue
            row = report.get(acc)
            if row is None:
                c.fail(f"{code} account {acc}: missing from the trial balance report")
                continue
            if _row_net(row) != d - cr:
                c.fail(f"{code} account {acc}: report {_row_net(row)} != ledger {d - cr}")
        income = FinancialReportService.income_statement(company)
        expected_profit = sum((cr - d for (comp, acc), (d, cr) in per_account.items() if comp == code and acc[0] == "4"), ZERO) - \
            sum((d - cr for (comp, acc), (d, cr) in per_account.items() if comp == code and acc[0] == "5"), ZERO)
        if income["net_profit"] != expected_profit:
            c.fail(f"{code}: income statement net profit {income['net_profit']} != ledger {expected_profit}")
        bs = FinancialReportService.balance_sheet(company)
        c.details[f"{code} balance_sheet"] = {k: _q(v) for k, v in bs.items() if isinstance(v, Decimal)}
        c.details[f"{code} net_profit"] = _q(income["net_profit"])
    c.summary = "balanced every month; report services = ledger" if c.status == "pass" else "ledger inconsistencies"
    return c


def _row_net(row) -> Decimal:
    for d_key, c_key in (("debit", "credit"), ("total_debit", "total_credit"), ("balance_debit", "balance_credit")):
        if d_key in row and c_key in row:
            return Decimal(row[d_key]) - Decimal(row[c_key])
    if "balance" in row:
        return Decimal(row["balance"])
    raise KeyError(f"unknown trial balance row shape: {sorted(row)}")


# --------------------------------------------------------------------- P-10


def p10_valuation(ctx: Context) -> Check:
    c = Check("P-10", "Inventory valuation", status="info")
    for company_pk, code in sorted(ctx.company_code.items(), key=lambda x: x[1]):
        ledger = JournalItem.objects.filter(entry__company_id=company_pk, entry__status="posted", account__code="1004").aggregate(
            d=Sum("debit"), c=Sum("credit"))
        ledger_value = (ledger["d"] or ZERO) - (ledger["c"] or ZERO)
        stock_value = sum(
            ((q * avg).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
             for q, avg in StockBalance.objects.filter(company_id=company_pk).values_list("quantity", "product__average_cost")),
            ZERO,
        )
        c.details[code] = {"ledger_1004": _q(ledger_value), "quantity_x_average_cost": _q(stock_value), "difference": _q(ledger_value - stock_value)}
    c.summary = "; ".join(f"{k}: difference {v['difference']} SAR" for k, v in c.details.items())
    return c


# --------------------------------------------------------------------- P-11


def _daily_revenue(company_pk, top_codes, start, end, category_top):
    total = ZERO
    for cat, line_total in SalesInvoiceItem.objects.filter(
        invoice__status="posted", invoice__company_id=company_pk, invoice__date__gte=start, invoice__date__lte=end
    ).values_list("product__category_id", "line_total"):
        if category_top.get(cat) in top_codes:
            total += line_total
    return float(total) / ((end - start).days + 1)


def p11_seasonality(ctx: Context) -> Check:
    c = Check("P-11", "Seasonality sanity")
    cfg = ctx.config
    category_top = _top_category_codes()
    company_pk = {code: pk for pk, code in ctx.company_code.items()}
    probes = []
    for year in range(cfg.profile.sales_start.year, cfg.fixed_today.year + 1):
        if date(year, 7, 31) <= cfg.fixed_today and date(year, 1, 1) >= cfg.profile.sales_start:
            probes.append(("A summer AC (Jun-Jul vs Jan-Feb)", "A", ("AC",), (date(year, 6, 1), date(year, 7, 31)),
                           (date(year, 1, 1), cal.month_end(date(year, 2, 1))), 1.8 / 0.5))
        span = cal.RAMADAN.get(year)
        if span and span[0] + timedelta(days=14) <= cfg.fixed_today and span[0] - timedelta(days=42) >= cfg.profile.sales_start:
            peak = (span[0] - timedelta(days=14), span[0] + timedelta(days=14))
            base = (span[0] - timedelta(days=43), span[0] - timedelta(days=15))
            probes.append((f"A pre-Ramadan kitchen/TV {year}", "A", ("KIT", "TVA"), peak, base, 1.4))
        if date(year, 9, 15) <= cfg.fixed_today and date(year, 7, 10) >= cfg.profile.sales_start:
            probes.append((f"B back-to-school {year}", "B", ("SCH", "PAP"), (date(year, 8, 10), date(year, 9, 15)),
                           (date(year, 7, 4), date(year, 8, 9)), 1.6))
    results = []
    for name, company, tops, window, base, expected in probes:
        b = _daily_revenue(company_pk[company], tops, *base, category_top)
        w = _daily_revenue(company_pk[company], tops, *window, category_top)
        ratio = w / b if b else None
        ok = ratio is not None and abs(ratio / expected - 1) <= SEASONALITY_TOLERANCE
        results.append({"probe": name, "expected_factor": round(expected, 3), "observed_ratio": round(ratio, 3) if ratio else None, "within_tolerance": ok})
        if not ok:
            c.warn(f"{name}: observed {ratio and round(ratio, 2)}, configured {expected:.2f} (±{SEASONALITY_TOLERANCE:.0%})")
    c.details["probes"] = results
    if not probes:
        c.status = "info"
        c.summary = f"window too short for seasonality probes (profile {cfg.profile.name})"
    else:
        c.summary = f"{sum(r['within_tolerance'] for r in results)}/{len(results)} probes within ±{SEASONALITY_TOLERANCE:.0%}"
    return c


# --------------------------------------------------------------------- P-12


def p12_ties(ctx: Context) -> Check:
    c = Check("P-12", "Ties in top-15 rankings", status="info")
    ties = {}
    for company_pk, code in sorted(ctx.company_code.items(), key=lambda x: x[1]):
        for label, qs, key in (
            ("products by revenue", SalesInvoiceItem.objects.filter(invoice__status="posted", invoice__company_id=company_pk)
             .values("product__sku").annotate(v=Sum("line_total")), "product__sku"),
            ("products by quantity", SalesInvoiceItem.objects.filter(invoice__status="posted", invoice__company_id=company_pk)
             .values("product__sku").annotate(v=Sum("quantity")), "product__sku"),
            ("customers by revenue", SalesInvoice.objects.filter(status="posted", company_id=company_pk)
             .values("customer__code").annotate(v=Sum("total_amount")), "customer__code"),
        ):
            ranked = sorted(qs, key=lambda r: (-r["v"], r[key]))[:16]
            values = Counter(r["v"] for r in ranked[:15])
            tied = [[r[key] for r in ranked if r["v"] == v] for v, n in values.items() if n > 1]
            if ranked[14:16] and len(ranked) > 15 and ranked[14]["v"] == ranked[15]["v"]:
                tied.append(["boundary", ranked[14][key], ranked[15][key]])
            ties[f"{code} {label}"] = tied
    c.details["ties"] = ties
    c.summary = f"{sum(len(v) for v in ties.values())} tie groups (broken by code ascending, SC-20)"
    return c


# --------------------------------------------------------------------- P-13


TENANCY_PAIRS = [
    # (model, company path of the row, [company paths of referenced rows])
    (Branch, "company_id", []),
    (Warehouse, "company_id", ["branch__company_id"]),
    (Product, "company_id", ["category__company_id", "income_account__company_id", "expense_account__company_id"]),
    (Partner, "company_id", ["responsible__company_id"]),
    (StockBalance, "company_id", ["product__company_id", "warehouse__company_id"]),
    (StockTransaction, "company_id", ["source_warehouse__company_id", "destination_warehouse__company_id", "journal_entry__company_id"]),
    (StockMovement, "transaction__company_id", ["product__company_id"]),
    (SalesInvoice, "company_id", ["branch__company_id", "customer__company_id", "warehouse__company_id", "journal_entry__company_id"]),
    (SalesInvoiceItem, "invoice__company_id", ["product__company_id"]),
    (PurchaseInvoice, "company_id", ["branch__company_id", "supplier__company_id", "warehouse__company_id", "journal_entry__company_id"]),
    (PurchaseInvoiceItem, "invoice__company_id", ["product__company_id"]),
    (Payment, "company_id", ["branch__company_id", "partner__company_id", "account__company_id", "journal_entry__company_id"]),
    (PaymentAllocation, "payment__company_id", []),
    (JournalEntry, "company_id", ["journal__company_id"]),
    (JournalItem, "entry__company_id", ["account__company_id", "partner__company_id"]),
    (Account, "company_id", ["parent__company_id"]),
]


def p13_tenancy(ctx: Context) -> Check:
    c = Check("P-13", "Tenancy")
    checked = 0
    for model, own, refs in TENANCY_PAIRS:
        for ref in refs:
            bad = model._base_manager.exclude(**{f"{ref}__isnull": True}).exclude(**{ref: F(own)}).count()
            checked += 1
            if bad:
                c.fail(f"{model.__name__}.{ref.split('__')[0]}: {bad} rows reference another company")
    invoice_company = {}
    for model in (SalesInvoice, PurchaseInvoice):
        invoice_company.update({str(pk): comp for pk, comp in model._base_manager.values_list("pk", "company_id")})
    bad = sum(1 for comp, inv in PaymentAllocation._base_manager.values_list("payment__company_id", "invoice_object_id")
              if invoice_company.get(str(inv)) != comp)
    checked += 1
    if bad:
        c.fail(f"PaymentAllocation.invoice: {bad} allocations to an invoice of another company")
    c.details["foreign_key_pairs_checked"] = checked
    c.summary = f"{checked} foreign-key pairs, no cross-company reference" if c.status == "pass" else "cross-company references"
    return c


ALL_CHECKS = [p01_completeness, p02_coverage, p03_window, p04_distributions, p05_duplicates, p06_referential, p07_stock,
              p08_receivables, p09_ledger, p10_valuation, p11_seasonality, p12_ties, p13_tenancy]


def run_checks(ctx: Context) -> list[Check]:
    return [check(ctx) for check in ALL_CHECKS]

