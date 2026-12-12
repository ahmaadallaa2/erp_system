"""The planner (spec §8, §10): decides every document, day by day, in pure Python.

It simulates what the ERP will do (stock per warehouse, bank and cash balances,
amounts due) closely enough that every planned document can be posted by the
real services: no sale beyond the available stock, no outbound payment beyond
the bank balance, no allocation beyond an invoice's amount due.

Randomness comes only from named streams, iteration is always over sorted
keys, and money is Decimal, so the same seed and profile give the same plan.
"""

import math
from collections import defaultdict
from dataclasses import replace
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from ..config import PROFILES, RunConfig
from ..masterdata.catalog import MasterData
from ..rng import RandomStreams
from . import calendar as cal
from .landed_cost import feasible_extras
from .model import (
    Allocation,
    AnomalyLabel,
    DayPlan,
    JournalLine,
    JournalPlan,
    Line,
    PaymentPlan,
    Plan,
    PurchaseInvoicePlan,
    ReorderPointPlan,
    SalesInvoicePlan,
    TransferLine,
    TransferPlan,
)

ZERO = Decimal("0.00")
CENT = Decimal("0.01")
FIVE_CENTS = Decimal("0.05")

# --------------------------------------------------------------------------- parameters (spec §8, §9)

TARGET_SALES_DOCUMENTS = {"A": 7700, "B": 2125}  # full profile, before lost demand
WALK_IN_SHARE = {"A": 0.15, "B": 0.05}
B2B_EXTRA_LINES_MEAN = {"A": 1.4, "B": 2.0}  # lines = 1 + min(5, Poisson(mean))
WALK_IN_SECOND_LINE = 0.3
CUSTOMER_ZIPF = 1.1
SECOND_BRANCH_WEIGHT = 0.3
NOISE_SIGMA = 0.15
PRICE_INDEX_GROWTH = Decimal("1.03")  # yearly price and cost drift (§7.3)
DRAFT_SALES = (0.004, 0.04)  # probability before / during the last 30 days
DRAFT_PURCHASES = 0.01
CANCEL_SALES = 0.005
REVIEW_WEEKDAY = cal.SUNDAY
TRANSFER_WEEKDAY = 2  # Wednesday
SAFETY_FACTOR = 1.0  # minimum stock = the expected demand over the lead time
REVIEW_EVERY_WEEKS = 4
ORDER_UP_TO_DAYS = 35
MAX_PURCHASE_LINES = 25
EXTRAS_SHARE_A = 0.25
SECOND_SUPPLIER_SHARE = 0.15
SUPPLIER_LATE_DAYS = (15, 60)
OPENING_CAPITAL = {"A": Decimal("7000000.00"), "B": Decimal("800000.00")}
MONTHLY_EXPENSES = {"A": Decimal("110000"), "B": Decimal("30000")}
EXPENSE_SPLIT = (("Rent", Decimal("0.30")), ("Salaries", Decimal("0.60")), ("Utilities", Decimal("0.10")))
CROSS_BRANCH_TRANSFERS_A = 12
ADVANCES = {"A": 6, "B": 2}
DRAFT_PAYMENTS = {"A": 3, "B": 1}
BOUNCED_CHEQUES_A = 4
LARGE_INVOICES = {"A": 4, "B": 2}
SPIKE_DAYS_A = 2
DUPLICATE_PAYMENTS_A = 2
STARVED_SHARE = 0.08  # SC-06: share of products whose supplier stops delivering
STARVED_DAYS = 60  # ... in the last 60 days of the window
SC16_BLOCK = (date(2025, 4, 20), date(2025, 7, 31))  # SC-16: supplier stops delivering the top split AC

POSTERS = {
    "A": {
        "sales": {"A:br:ruh": "A:user:bm.ruh", "A:br:jed": "A:user:salesmgr.jed", "A:br:dmm": "A:user:owner"},
        "purchases": "A:user:purchmgr.ruh",
        "transfers": "A:user:invmgr.ruh",
        "payments": "A:user:acctmgr",
    },
    "B": {
        "sales": {"B:br:ruh": "B:user:bm.ruh", "B:br:bur": "B:user:bm.bur"},
        "purchases": {"B:br:ruh": "B:user:bm.ruh", "B:br:bur": "B:user:bm.bur"},
        "transfers": "B:user:owner",
        "payments": "B:user:acct.ruh",
    },
}


def money(value) -> Decimal:
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def money_05(value) -> Decimal:
    return (Decimal(value) / FIVE_CENTS).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * FIVE_CENTS


def poisson(rng, lam: float) -> int:
    if lam <= 0:
        return 0
    limit, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= rng.random()
        if p <= limit:
            return k
        k += 1


def price_index(d: date) -> Decimal:
    return PRICE_INDEX_GROWTH ** max(0, d.year - 2023)


def qty_choices(company: str, cost: Decimal, walk_in: bool):
    if company == "A":
        if walk_in:
            return (1, 1, 1, 1, 2)
        if cost >= 1000:
            return (1, 1, 1, 1, 2, 2, 3)
        if cost >= 200:
            return (1, 1, 2, 2, 3, 4, 5)
        return (1, 2, 3, 4, 5, 6, 8, 10)
    if walk_in:
        return (1, 2, 3, 5)
    if cost >= 20:
        return (1, 2, 3, 5, 10)
    return (5, 10, 10, 12, 20, 24, 25, 30, 40, 50)


def mean(values) -> float:
    return sum(values) / len(values)


def expected_lines(company: str, walk_in: bool) -> float:
    if walk_in:
        return 1 + WALK_IN_SECOND_LINE
    lam = B2B_EXTRA_LINES_MEAN[company]
    # E[min(5, Poisson(lam))]
    probs, p = [], math.exp(-lam)
    for k in range(6):
        probs.append(p)
        p *= lam / (k + 1)
    return 1 + sum(k * probs[k] for k in range(5)) + 5 * (1 - sum(probs[:5]))


# --------------------------------------------------------------------------- planner


class Planner:
    def __init__(self, md: MasterData, streams: RandomStreams):
        self.md = md
        self.config: RunConfig = md.config
        self.streams = streams
        self.start = self.config.profile.preopen_start
        self.sales_start = self.config.profile.sales_start
        self.end = self.config.fixed_today
        self.volume = float(self.config.profile.volume_scale)

        self.branches = {b.key: b for b in md.branches}
        self.warehouses = {w.key: w for w in md.warehouses}
        self.products = {p.key: p for p in md.products}
        self.partners = {p.key: p for p in md.partners}
        self.categories = {c.key: c for c in md.categories}
        self.top_of = {}
        for p in md.products:
            cat = self.categories[p.category]
            self.top_of[p.key] = self.categories[cat.parent].code if cat.parent else cat.code

        self.main_wh = {}
        self.showroom = {}
        for w in md.warehouses:
            (self.main_wh if w.warehouse_type == "main" else self.showroom)[w.branch] = w.key

        self.days: dict[date, DayPlan] = {}
        d = self.start
        while d <= self.end:
            self.days[d] = DayPlan(date=d)
            d += timedelta(days=1)

        # simulated state
        self.stock = defaultdict(int)  # (warehouse, product) -> units
        self.on_order = defaultdict(int)
        self.rop = {}  # stored StockBalance.reorder_point
        self.balance_rows = set()  # (warehouse, product) with a StockBalance row
        self.bank = defaultdict(lambda: ZERO)
        self.cash = defaultdict(lambda: ZERO)
        self.due = {}  # invoice key -> amount due
        self.invoices = {}
        self.purchases = {}
        self.arrivals = defaultdict(list)  # date -> [(company, warehouse, supplier, product, qty, tags)]
        self.inbound_schedule = defaultdict(list)  # date -> [(customer, branch, invoice, amount)]
        self.outbound_schedule = defaultdict(list)  # date -> [purchase key]
        self.cancel_schedule = defaultdict(list)  # date -> [invoice key]
        self.payment_cancel_schedule = defaultdict(list)  # date -> [payment key]
        self.payments = {}
        self.counters = defaultdict(int)
        self.lost = defaultdict(int)
        self.sc = defaultdict(list)
        self.anomalies = []
        self.recent_totals = defaultdict(list)  # company -> recent posted invoice totals
        self.duplicate_payments = defaultdict(list)  # date -> [payment to repeat]
        self._weights_cache = {}
        self._services = {p.name: p for p in md.products if p.company == "A" and p.product_type == "service"}

        self._supplier_assignment()
        self._demand_tables()
        self.bank_log = {}
        self._special_dates()

    # ------------------------------------------------------------------ helpers

    def _key(self, company: str, kind: str) -> str:
        self.counters[(company, kind)] += 1
        return f"{company}:{kind}:{self.counters[(company, kind)]:06d}"

    def _open(self, branch: str, d: date) -> bool:
        return self.branches[branch].opens_on <= d

    def _sellable(self, company: str, d: date):
        return [
            p for p in self.md.of("products", company)
            if p.product_type in ("storable", "consumable") and "dead_stock" not in p.tags
            and (p.deactivate_on is None or d < p.deactivate_on)
        ]

    def _stocked(self, company: str):
        return [p for p in self.md.of("products", company) if p.product_type in ("storable", "consumable")]

    # ------------------------------------------------------------------ setup

    def _supplier_assignment(self):
        """Each top category buys from a short list of main suppliers (2 in A, 1-2 in B);
        the other suppliers are second sources. This keeps purchase invoices large and few."""
        self.main_supplier, self.second_supplier, self.supplier_slot = {}, {}, {}
        for company in ("A", "B"):
            rng = self.streams.stream(company, "suppliers")
            suppliers = [p for p in self.md.of("partners", company) if p.partner_type == "supplier"]
            cooling = [s for s in suppliers if "sc-01" in s.tags]
            others = [s for s in suppliers if s not in cooling]
            tops = sorted({self.top_of[p.key] for p in self._stocked(company)})
            shortlist = {}
            free = list(others)
            rng.shuffle(free)
            for top in tops:
                if company == "A" and top == "AC":
                    shortlist[top] = cooling
                else:
                    size = 2 if company == "A" else 1
                    shortlist[top] = [free.pop(0) for _ in range(size)] if len(free) >= size else rng.sample(others, size)
            for index, s in enumerate(suppliers):
                self.supplier_slot[s.key] = index % REVIEW_EVERY_WEEKS
            for p in self._stocked(company):
                main = rng.choice(shortlist[self.top_of[p.key]])
                self.main_supplier[p.key] = main.key
                if rng.random() < SECOND_SUPPLIER_SHARE:
                    self.second_supplier[p.key] = rng.choice([s for s in suppliers if s.key != main.key]).key
        self.supplier_factor = {}
        for company in ("A", "B"):
            rng = self.streams.stream(company, "supplier-prices")
            for s in [p for p in self.md.of("partners", company) if p.partner_type == "supplier"]:
                self.supplier_factor[s.key] = Decimal(str(round(rng.uniform(0.96, 1.05), 3)))

    def _category_weights(self, company: str, d: date):
        """[(product, weight)] for sampling on day d, and the mean category factor (cached)."""
        cached = self._weights_cache.get((company, d))
        if cached is None:
            cached = self._weights_cache[(company, d)] = self._compute_category_weights(company, d)
        return cached

    def _compute_category_weights(self, company: str, d: date):
        weights, total, base = [], 0.0, 0.0
        for p in self._sellable(company, d):
            w = 1.0 / p.popularity
            cf = cal.category_factor(company, self.top_of[p.key], d)
            weights.append((p, w * cf))
            total += w * cf
            base += w
        return weights, (total / base if base else 1.0)

    def _demand_tables(self):
        """Calibration scale per company and prefix sums of expected product demand (for ROP)."""
        full = PROFILES["full"]
        self.scale = {}
        for company in ("A", "B"):
            expected, d = 0.0, full.sales_start
            while d <= full.fixed_today:
                _, mcf = self._category_weights(company, d)
                for b in self.md.of("branches", company):
                    if b.opens_on <= d:
                        expected += self._raw_lambda(company, b.key, d) * mcf
                d += timedelta(days=1)
            self.scale[company] = TARGET_SALES_DOCUMENTS[company] / expected

        # g[(branch, top)][i] = expected invoices x category share / product weight base, per day
        self.day_index = {}
        self.g_prefix = {}
        dates = list(self.days)
        for i, d in enumerate(dates):
            self.day_index[d] = i
        for company in ("A", "B"):
            sellable_all = self._stocked(company)
            tops = sorted({self.top_of[p.key] for p in sellable_all})
            for b in self.md.of("branches", company):
                rows = {t: [0.0] for t in tops}
                for d in dates:
                    lam = self.expected_lambda(company, b.key, d) if (d >= self.sales_start and self._open(b.key, d)) else 0.0
                    weights = self._category_weights(company, d)[0] if lam else []
                    denom = sum(w for _, w in weights) or 1.0
                    for t in tops:
                        share = cal.category_factor(company, t, d) / denom if lam else 0.0
                        rows[t].append(rows[t][-1] + lam * share)
                for t in tops:
                    self.g_prefix[(b.key, t)] = rows[t]

    def _raw_lambda(self, company: str, branch: str, d: date) -> float:
        return cal.BRANCH_BASE[branch] * cal.trend(company, d, self.sales_start) * cal.weekday_factor(company, d)

    def expected_lambda(self, company: str, branch: str, d: date) -> float:
        _, mcf = self._category_weights(company, d)
        return self.scale[company] * self.volume * self._raw_lambda(company, branch, d) * mcf

    def expected_rate(self, warehouse: str, product, d: date, horizon: int) -> float:
        """Expected units per day leaving `warehouse` for `product` over [d, d + horizon)."""
        w = self.warehouses[warehouse]
        company, branch = w.company, w.branch
        top = self.top_of[product.key]
        prefix = self.g_prefix[(branch, top)]
        i = self.day_index.get(d, len(prefix) - 2)
        j = min(i + horizon, len(prefix) - 1)
        if j <= i:
            return 0.0
        g = (prefix[j] - prefix[i]) / (j - i)
        weight = 1.0 / product.popularity
        walk = WALK_IN_SHARE[company]
        b2b = (1 - walk) * expected_lines(company, False) * mean(qty_choices(company, product.cost_price, False))
        wi = walk * expected_lines(company, True) * mean(qty_choices(company, product.cost_price, True))
        has_showroom = branch in self.showroom
        if w.warehouse_type == "sub":
            per_invoice = wi
        else:
            per_invoice = b2b + wi  # walk-in demand reaches the main warehouse directly or through transfers
        return g * weight * per_invoice if (has_showroom or w.warehouse_type == "main") else 0.0

    def _special_dates(self):
        rng = self.streams.stream("*", "special-dates")
        window = (self.end - self.sales_start).days
        long_window = window >= 180

        def spread(n, lo=0.1, hi=0.9):
            if n <= 0:
                return []
            return [self.sales_start + timedelta(days=int(window * (lo + (hi - lo) * (k + 0.5) / n))) for k in range(n)]

        self.edge_dates = set()
        d = self.sales_start
        while d <= self.end:
            if d.day == 1 or d == cal.month_end(d) or (d.month, d.day) in ((2, 29),):
                self.edge_dates.add(d)
            d += timedelta(days=1)
        self.edge_dates.add(self.end)

        self.cross_transfer_dates = set(spread(CROSS_BRANCH_TRANSFERS_A if long_window else 1))
        self.large_invoice_dates = {c: spread(LARGE_INVOICES[c], 0.15, 0.85) if long_window else [] for c in ("A", "B")}
        self.spike_days = [(spread(SPIKE_DAYS_A, 0.3, 0.7)[k], ["A:br:jed", "A:br:ruh"][k]) for k in range(SPIKE_DAYS_A)] if long_window else []
        self.bounce_dates = spread(BOUNCED_CHEQUES_A, 0.2, 0.8) if long_window else spread(1, 0.3, 0.5)
        self.duplicate_dates = spread(DUPLICATE_PAYMENTS_A, 0.25, 0.75) if long_window else []
        self.sc16_active = self.sales_start <= SC16_BLOCK[0] and SC16_BLOCK[1] <= self.end
        rng.random()  # reserve the stream for later special dates

    # ------------------------------------------------------------------ run

    def run(self) -> Plan:
        self._pick_special_products()
        for d, day in self.days.items():
            self._receive(d, day)
            self._transfers(d, day)
            self._sales(d, day)
            self._cancellations(d, day)
            self._inbound_payments(d, day)
            self._outbound_payments(d, day)
            self._reorder_points(d, day)
            self._deactivations(d, day)
            self._review(d)
            self._journals(d, day)
            if d == cal.month_end(d):
                self.bank_log[d] = (self.bank["A"], self.cash["A"], self.bank["B"], self.cash["B"])
        self._end_of_window()
        plan = Plan(days=self.days, anomalies=self.anomalies, special_cases=dict(self.sc), lost_demand=dict(self.lost))
        plan.final_stock = {k: Decimal(v) for k, v in sorted(self.stock.items()) if k in self.balance_rows}
        plan.final_reorder_points = {k: v for k, v in sorted(self.rop.items())}
        plan.balances = self.bank_log
        return plan

    def _pick_special_products(self):
        self.sc16_product = None
        splits = [p for p in self.md.of("products", "A") if self.categories[p.category].code == "AC-SPL" and not p.tags]
        if splits:
            self.sc16_product = min(splits, key=lambda p: (p.popularity, p.key)).key
        self.starved = {}
        for company in ("A", "B"):
            rng = self.streams.stream(company, "special")
            candidates = sorted(
                [p for p in self._sellable(company, self.end) if not p.tags and p.key != self.sc16_product],
                key=lambda p: p.key,
            )
            count = max(1, round(STARVED_SHARE * len(candidates)))
            self.starved[company] = {p.key for p in rng.sample(candidates, min(count, len(candidates)))}
        self.large_done = defaultdict(int)

    # ------------------------------------------------------------------ purchases

    def _receive(self, d: date, day: DayPlan):
        if d == self.start:
            self._opening_stock(d, [b for b in self.md.branches if b.opens_on <= self.start])
        for b in self.md.branches:
            if b.opens_on > self.start and b.opens_on - timedelta(days=3) == d:
                self._opening_stock(d, [b])
        if not self.arrivals.get(d):
            return
        grouped = defaultdict(list)
        for company, warehouse, supplier, product, qty, tags in self.arrivals.pop(d):
            if self.sc16_active and product == self.sc16_product and SC16_BLOCK[0] <= d < SC16_BLOCK[1]:
                self.arrivals[SC16_BLOCK[1]].append((company, warehouse, supplier, product, qty, tags + ("sc-16",)))
                continue
            grouped[(company, warehouse, supplier, tags)].append((product, qty))
        for (company, warehouse, supplier, tags), items in sorted(grouped.items()):
            items.sort()
            for start in range(0, len(items), MAX_PURCHASE_LINES):
                self._purchase_invoice(d, day, company, warehouse, supplier, items[start:start + MAX_PURCHASE_LINES], tags)

    def _opening_stock(self, d: date, branches):
        for b in branches:
            warehouse = self.main_wh[b.key]
            horizon_day = max(d, self.sales_start)
            for p in self._stocked(b.company):
                rate = self.expected_rate(warehouse, p, horizon_day, ORDER_UP_TO_DAYS)
                qty = max(3, math.ceil(rate * (ORDER_UP_TO_DAYS + 14)))
                if "dead_stock" in p.tags:
                    qty = 3
                supplier = self.main_supplier[p.key]
                self.arrivals[d].append((b.company, warehouse, supplier, p.key, qty, ("opening",)))
                self.on_order[(warehouse, p.key)] += qty

    def _purchase_invoice(self, d, day, company, warehouse, supplier, items, tags):
        rng = self.streams.stream(company, "purchases")
        factor = self.supplier_factor[supplier]
        lines = []
        for product, qty in items:
            p = self.products[product]
            price = money(p.cost_price * price_index(d) * factor)
            lines.append(Line(product=product, quantity=Decimal(qty), unit_price=price))
            self.on_order[(warehouse, product)] -= qty
        shipping = clearance = ZERO
        if company == "A" and rng.random() < EXTRAS_SHARE_A:
            lines_total = sum((l.total for l in lines), ZERO)
            extra = money(lines_total * Decimal(str(round(rng.uniform(0.005, 0.03), 4))))
            shipping, clearance = money(extra * Decimal("0.6")), money(extra * Decimal("0.4"))
            shipping, clearance = feasible_extras([(l.quantity, l.unit_price) for l in lines], shipping, clearance)
        status = "draft" if ("opening" not in tags and rng.random() < DRAFT_PURCHASES) else "posted"
        branch = self.warehouses[warehouse].branch
        poster = POSTERS[company]["purchases"]
        poster = poster[branch] if isinstance(poster, dict) else poster
        plan = PurchaseInvoicePlan(
            key=self._key(company, "pi"), company=company, branch=branch, warehouse=warehouse, supplier=supplier,
            date=d, lines=tuple(lines), shipping=shipping, clearance=clearance, status=status, poster=poster,
            tags=tuple(tags) + (("sc-08",) if status == "draft" else ()),
        )
        day.purchases.append(plan)
        self.purchases[plan.key] = plan
        if status != "posted":
            return
        for line in lines:
            self.stock[(warehouse, line.product)] += int(line.quantity)
            self.balance_rows.add((warehouse, line.product))
        self.due[plan.key] = plan.total
        supplier_spec = self.partners[supplier]
        offset = 45 + (rng.randint(-5, 5) if supplier_spec.behaviour == "on_time" else rng.randint(*SUPPLIER_LATE_DAYS))
        self.outbound_schedule[d + timedelta(days=max(1, offset))].append(plan.key)

    def _review(self, d: date):
        """Weekly joint replenishment per supplier and main warehouse (§8.3).

        A supplier is ordered from when one of its products reaches its reorder
        point; the order then also tops up the supplier's other products that are
        within half a cycle of theirs, so each supplier gets a few large invoices
        rather than many small ones.
        """
        if d.weekday() != REVIEW_WEEKDAY or d < self.sales_start:
            return
        week = d.isocalendar()[1]
        for b in self.md.branches:
            if not self._open(b.key, d):
                continue
            warehouse = self.main_wh[b.key]
            rng = self.streams.stream(b.company, "orders")
            by_supplier = defaultdict(list)
            for p in self._sellable(b.company, d):
                if p.key in self.starved[b.company] and d > self.end - timedelta(days=STARVED_DAYS):
                    continue
                if self.sc16_active and p.key == self.sc16_product and SC16_BLOCK[0] <= d < SC16_BLOCK[1]:
                    continue
                key = (warehouse, p.key)
                minimum = self.rop.get(key)
                if minimum is None:
                    continue
                supplier = self.main_supplier[p.key]
                if (week + self.supplier_slot[supplier]) % REVIEW_EVERY_WEEKS:
                    continue
                lead = self.partners[supplier].lead_time_days
                cover = lead + 7 * REVIEW_EVERY_WEEKS
                trigger = int(minimum) + math.ceil(self.expected_rate(warehouse, p, d, cover) * cover)
                trigger += max(qty_choices(b.company, p.cost_price, False))
                cycle = math.ceil(self.expected_rate(warehouse, p, d, ORDER_UP_TO_DAYS) * ORDER_UP_TO_DAYS)
                position = self.stock[key] + self.on_order[key]
                by_supplier[supplier].append((p, trigger, cycle, position))
            for supplier, items in sorted(by_supplier.items()):
                if not any(position <= trigger for _, trigger, _, position in items):
                    continue
                for p, trigger, cycle, position in items:
                    if position > trigger + cycle // 2:
                        continue
                    qty = max(1, trigger + cycle - position)
                    chosen = supplier
                    if p.key in self.second_supplier and rng.random() < SECOND_SUPPLIER_SHARE:
                        chosen = self.second_supplier[p.key]
                    arrival = d + timedelta(days=self.partners[chosen].lead_time_days)
                    self.arrivals[arrival].append((b.company, warehouse, chosen, p.key, qty, ()))
                    self.on_order[(warehouse, p.key)] += qty

    # ------------------------------------------------------------------ transfers

    def _transfers(self, d: date, day: DayPlan):
        if d == self.start + timedelta(days=4) or (d >= self.sales_start and d.weekday() == TRANSFER_WEEKDAY):
            for branch, show in sorted(self.showroom.items()):
                if not self._open(branch, d):
                    continue
                main = self.main_wh[branch]
                company = self.warehouses[show].company
                lines = []
                for p in self._sellable(company, max(d, self.sales_start)):
                    rate = self.expected_rate(show, p, max(d, self.sales_start), 21)
                    minimum = int(self.rop.get((show, p.key), 0))
                    target = minimum + max(1 if p.popularity <= 3 else 0, math.ceil(rate * 14))
                    need = target - self.stock[(show, p.key)]
                    qty = min(need, self.stock[(main, p.key)])
                    if qty > 0:
                        lines.append((p.key, qty))
                self._transfer(d, day, company, main, show, lines, ())
        if d in self.cross_transfer_dates:
            self._cross_branch_transfer(d, day)

    def _transfer(self, d, day, company, source, destination, lines, tags):
        if not lines:
            return
        for product, qty in lines:
            self.stock[(source, product)] -= qty
            self.stock[(destination, product)] += qty
            self.balance_rows.add((destination, product))
        day.transfers.append(TransferPlan(
            key=self._key(company, "tr"), company=company, date=d, source=source, destination=destination,
            lines=tuple(TransferLine(p, Decimal(q)) for p, q in sorted(lines)), poster=POSTERS[company]["transfers"], tags=tags,
        ))

    def _cross_branch_transfer(self, d, day):
        source = self.main_wh["A:br:ruh"]
        targets = [self.main_wh[b] for b in ("A:br:jed", "A:br:dmm") if self._open(b, d)]
        rng = self.streams.stream("A", "cross-transfers")
        target = rng.choice(targets)
        scored = []
        for p in self._sellable("A", d):
            surplus = self.stock[(source, p.key)] - int(self.rop.get((source, p.key), 0))
            shortage = int(self.rop.get((target, p.key), 0)) - self.stock[(target, p.key)]
            if surplus > 1:
                scored.append((shortage, surplus, p.key))
        scored.sort(key=lambda x: (-x[0], -x[1], x[2]))
        lines = [(key, max(1, min(surplus // 2, max(shortage, 2)))) for shortage, surplus, key in scored[:3]]
        if lines:
            self._transfer(d, day, "A", source, target, lines, ("sc-13",))
            self.sc["SC-13"].append(f"{d} {source} -> {target}: {len(lines)} products")

    # ------------------------------------------------------------------ sales

    def _active_customers(self, company: str, branch: str, d: date):
        result = []
        for p in self.md.of("partners", company):
            if p.partner_type == "supplier" or "cash_customer" in p.tags:
                continue
            if p.starts_on > d or (p.churns_on and d >= p.churns_on) or (p.deactivate_on and d >= p.deactivate_on):
                continue
            if p.popularity is None:
                continue
            if p.home_branch == branch:
                result.append((p, 1.0 / p.popularity ** CUSTOMER_ZIPF))
            elif p.second_branch == branch:
                result.append((p, SECOND_BRANCH_WEIGHT / p.popularity ** CUSTOMER_ZIPF))
        return result

    @staticmethod
    def _weighted_pick(rng, weighted):
        total = sum(w for _, w in weighted)
        point = rng.random() * total
        for item, w in weighted:
            point -= w
            if point < 0:
                return item
        return weighted[-1][0]

    def _sample_products(self, rng, weighted, k):
        pool = list(weighted)
        chosen = []
        for _ in range(min(k, len(pool))):
            item = self._weighted_pick(rng, pool)
            chosen.append(item)
            pool = [(p, w) for p, w in pool if p is not item]
        return chosen

    def _discount(self, customer) -> Decimal:
        if "cash_customer" in customer.tags:
            return ZERO
        rng = self.streams.stream(customer.company, f"discount:{customer.key}")
        return Decimal(rng.randrange(0, 17)) / Decimal(200)  # 0 to 8 % in 0.5 % steps

    def _sales(self, d: date, day: DayPlan):
        if d < self.sales_start:
            return
        for company in ("A", "B"):
            weighted, mcf = self._category_weights(company, d)
            posted_today = 0
            for b in self.md.of("branches", company):
                if not self._open(b.key, d):
                    continue
                rng = self.streams.stream(company, f"demand:{b.key}")
                lam = self.scale[company] * self.volume * self._raw_lambda(company, b.key, d) * mcf
                lam *= rng.lognormvariate(-NOISE_SIGMA ** 2 / 2, NOISE_SIGMA)
                spike = any(sd == d and sb == b.key for sd, sb in self.spike_days)
                if spike:
                    lam *= 4
                    self.anomalies.append(AnomalyLabel("spike_day", company, f"{b.key}:{d}", d, "4x the expected invoices"))
                customers = self._active_customers(company, b.key, d)
                for _ in range(poisson(rng, lam)):
                    walk_in = rng.random() < WALK_IN_SHARE[company] or not customers
                    if self._sales_invoice(d, day, company, b.key, rng, weighted, customers, walk_in):
                        posted_today += 1
            if d in self.edge_dates and posted_today == 0:
                branch = f"{company}:br:ruh"
                rng = self.streams.stream(company, "edge-days")
                customers = self._active_customers(company, branch, d)
                for _ in range(5):  # a few tries in case of stock-outs
                    if self._sales_invoice(d, day, company, branch, rng, weighted, customers, not customers, force_posted=True):
                        self.sc["SC-18"].append(f"{company} {d}: forced invoice")
                        break
            for large_day in self.large_invoice_dates[company]:
                if large_day == d:
                    self._large_invoice(d, day, company, weighted)

    def _sales_invoice(self, d, day, company, branch, rng, weighted, customers, walk_in, force_posted=False):
        if walk_in:
            customer = next(p for p in self.md.of("partners", company) if "cash_customer" in p.tags and p.home_branch == branch)
            warehouse = self.showroom.get(branch, self.main_wh[branch])
            n_lines = 1 + (rng.random() < WALK_IN_SECOND_LINE)
        else:
            customer = self._weighted_pick(rng, customers)
            warehouse = self.main_wh[branch]
            n_lines = 1 + min(5, poisson(rng, B2B_EXTRA_LINES_MEAN[company]))
        products = self._sample_products(rng, weighted, n_lines)
        draft_p = DRAFT_SALES[1] if d > self.end - timedelta(days=30) else DRAFT_SALES[0]
        draft = (not force_posted) and rng.random() < draft_p
        discount = self._discount(customer)
        lines = []
        for p in products:
            qty = rng.choice(qty_choices(company, p.cost_price, walk_in))
            available = self.stock[(warehouse, p.key)] if not draft else qty
            if available < qty:
                self.lost[(company, warehouse)] += qty - max(available, 0)
                qty = max(available, 0)
            if qty <= 0:
                continue
            price = money_05(p.sale_price * price_index(d) * (1 - discount))
            lines.append(Line(product=p.key, quantity=Decimal(qty), unit_price=price))
        if not lines:
            return False
        lines += self._service_lines(rng, company, lines, d)
        tags = ()
        cancel_on = None
        if not draft and "cash_customer" not in customer.tags:
            cancel_roll = rng.random() < CANCEL_SALES
            top_cancel = (company == "A" and not self.sc.get("SC-08-top") and customer.popularity is not None
                          and customer.popularity <= 5 and d.year == 2025 and sum(l.total for l in lines) > 15000)
            if cancel_roll or top_cancel:
                cancel_day = d + timedelta(days=rng.randint(1, 3))
                if cancel_day.month == d.month and cancel_day <= self.end:
                    cancel_on = cancel_day
                    tags = ("sc-08",) + (("sc-08-top",) if top_cancel else ())
        if draft:
            tags = ("sc-08",)
        plan = SalesInvoicePlan(
            key=self._key(company, "si"), company=company, branch=branch, warehouse=warehouse, customer=customer.key,
            date=d, lines=tuple(lines), status="draft" if draft else "posted", poster=POSTERS[company]["sales"][branch],
            cancel_on=cancel_on, tags=tags,
        )
        if "sc-08-top" in tags:
            self.sc["SC-08-top"].append(f"{plan.key} {customer.key} total {plan.total} cancelled on {cancel_on}")
        day.sales.append(plan)
        self.invoices[plan.key] = plan
        if draft:
            return False
        self._commit_sale(plan, rng)
        return True

    def _service_lines(self, rng, company, lines, d):
        if company != "A":
            return []
        services = self._services
        extra = []

        def add(name, qty=1):
            p = services[name]
            extra.append(Line(product=p.key, quantity=Decimal(qty), unit_price=money_05(p.sale_price * price_index(d))))

        subs = {self.categories[self.products[l.product].category].code: l for l in lines}
        ac = next((l for code, l in subs.items() if code in ("AC-SPL", "AC-WIN")), None)
        if ac and rng.random() < 0.30:
            add("Installation - Split AC", min(int(ac.quantity), 5))
        washer = next((l for code, l in subs.items() if code in ("LAU-WAS", "LAU-TOP")), None)
        if washer and rng.random() < 0.30:
            add("Installation - Washing Machine", min(int(washer.quantity), 5))
        roll = rng.random()
        if roll < 0.05:
            add("Delivery - Express")
        elif roll < 0.25:
            add("Delivery - Standard")
        roll = rng.random()
        if roll < 0.02:
            add("Extended Warranty 2 Years")
        elif roll < 0.06:
            add("Extended Warranty 1 Year")
        return extra

    def _commit_sale(self, plan: SalesInvoicePlan, rng):
        for line in plan.lines:
            if self.products[line.product].product_type != "service":
                self.stock[(plan.warehouse, line.product)] -= int(line.quantity)
                self.balance_rows.add((plan.warehouse, line.product))
        self.recent_totals[plan.company] = (self.recent_totals[plan.company] + [plan.total])[-300:]
        if plan.cancel_on:
            self.cancel_schedule[plan.cancel_on].append(plan.key)
            return
        self.due[plan.key] = plan.total
        self._schedule_customer_payment(plan, rng)

    def _schedule_customer_payment(self, plan: SalesInvoicePlan, rng):
        customer = self.partners[plan.customer]
        d, total = plan.date, plan.total
        if customer.behaviour == "cash":
            self.inbound_schedule[d].append((customer.key, plan.branch, plan.key, total, "walk_in"))
            return
        term = 30 if customer.tier == "net30" else 60
        due = d + timedelta(days=term)
        behaviour = customer.behaviour
        if behaviour == "defaulter":
            default_on = self._default_date(customer)
            if d >= default_on:
                return
            behaviour = "late"
        if behaviour == "on_time":
            self.inbound_schedule[max(d + timedelta(days=1), due + timedelta(days=rng.randint(-7, 7)))].append(
                (customer.key, plan.branch, plan.key, total, ""))
        elif behaviour == "late":
            self.inbound_schedule[due + timedelta(days=rng.randint(30, 90))].append((customer.key, plan.branch, plan.key, total, ""))
        else:  # partial
            first = money(total * Decimal(str(round(rng.uniform(0.5, 0.8), 2))))
            pay1 = max(d + timedelta(days=1), due + timedelta(days=rng.randint(-7, 7)))
            self.inbound_schedule[pay1].append((customer.key, plan.branch, plan.key, first, ""))
            self.inbound_schedule[pay1 + timedelta(days=rng.randint(30, 120))].append(
                (customer.key, plan.branch, plan.key, total - first, ""))

    def _default_date(self, customer) -> date:
        rng = self.streams.stream(customer.company, f"default:{customer.key}")
        span = (self.end - customer.starts_on).days
        return customer.starts_on + timedelta(days=int(span * rng.uniform(0.5, 0.85)))

    def _large_invoice(self, d, day, company, weighted):
        rng = self.streams.stream(company, "large-invoices")
        branch = f"{company}:br:ruh"
        warehouse = self.main_wh[branch]
        customers = sorted(self._active_customers(company, branch, d), key=lambda cw: -cw[1])[:10]
        if not customers or not self.recent_totals[company]:
            return
        customer = customers[rng.randrange(len(customers))][0]
        totals = sorted(self.recent_totals[company])
        typical = totals[len(totals) // 2]
        target = typical * 8
        candidates = sorted([p for p, _ in weighted if self.stock[(warehouse, p.key)] > 0],
                            key=lambda p: (-self.stock[(warehouse, p.key)] * float(p.sale_price), p.key))[:2]
        lines = []
        for p in candidates:
            price = money_05(p.sale_price * price_index(d))
            want = max(1, int(target / 2 / price))
            qty = min(want, self.stock[(warehouse, p.key)])
            if qty > 0:
                lines.append(Line(product=p.key, quantity=Decimal(qty), unit_price=price))
        if not lines:
            return
        plan = SalesInvoicePlan(
            key=self._key(company, "si"), company=company, branch=branch, warehouse=warehouse, customer=customer.key,
            date=d, lines=tuple(lines), status="posted", poster=POSTERS[company]["sales"][branch], tags=("sc-19",),
        )
        day.sales.append(plan)
        self.invoices[plan.key] = plan
        self._commit_sale(plan, rng)
        self.anomalies.append(AnomalyLabel("large_invoice", company, plan.key, d, f"total {plan.total}, typical {typical}"))

    def _cancellations(self, d: date, day: DayPlan):
        for key in self.cancel_schedule.pop(d, []):
            plan = self.invoices[key]
            day.sales_cancellations.append(key)
            for line in plan.lines:
                if self.products[line.product].product_type != "service":
                    self.stock[(plan.warehouse, line.product)] += int(line.quantity)

    # ------------------------------------------------------------------ payments

    def _new_payment(self, d, company, branch, partner, ptype, method, amount, allocations, status="posted", tags=()):
        plan = PaymentPlan(
            key=self._key(company, "pay"), company=company, branch=branch, partner=partner, payment_type=ptype,
            method=method, account="1002" if method == "cash" else "1001", amount=amount, date=d,
            allocations=tuple(allocations), status=status, poster=POSTERS[company]["payments"], tags=tags,
        )
        self.payments[plan.key] = plan
        return plan

    def _book(self, plan: PaymentPlan, sign: int):
        """Apply a posted payment (sign=1) or its cancellation (sign=-1) to the simulated balances."""
        bucket = self.cash if plan.method == "cash" else self.bank
        direction = 1 if plan.payment_type == "inbound" else -1
        bucket[plan.company] += sign * direction * plan.amount
        for alloc in plan.allocations:
            self.due[alloc.invoice] -= sign * alloc.amount

    def _inbound_payments(self, d: date, day: DayPlan):
        grouped = defaultdict(list)
        for customer, branch, invoice, amount, kind in self.inbound_schedule.pop(d, []):
            if d > self.end:
                continue
            grouped[(customer, branch, kind, invoice if kind else "")].append((invoice, amount))
        for (customer, branch, kind, _), items in sorted(grouped.items()):
            company = self.partners[customer].company
            allocations = []
            for invoice, amount in sorted(items):
                amount = min(amount, self.due.get(invoice, ZERO))
                if amount > 0:
                    allocations.append(Allocation(invoice, amount))
            if not allocations:
                continue
            total = sum((a.amount for a in allocations), ZERO)
            method = "cash" if (kind == "walk_in" and total <= 5000) else "bank"
            plan = self._new_payment(d, company, branch, customer, "inbound", method, total, allocations)
            plan = self._maybe_bounce(plan)
            day.inbound_payments.append(plan)
            self._book(plan, 1)
            self._maybe_duplicate(plan, d, day)

        if d >= self.sales_start:
            self._advances_and_drafts(d, day)

        for key in self.payment_cancel_schedule.pop(d, []):
            original = self.payments[key]
            day.payment_cancellations.append(key)
            self._book(original, -1)
            replay = d + timedelta(days=7)
            if replay <= self.end:
                for alloc in original.allocations:
                    self.inbound_schedule[replay].append((original.partner, original.branch, alloc.invoice, alloc.amount, ""))

    def _maybe_bounce(self, plan: PaymentPlan) -> PaymentPlan:
        if plan.company != "A" or plan.method != "bank" or not self.bounce_dates:
            return plan
        if plan.date < self.bounce_dates[0]:
            return plan
        rng = self.streams.stream("A", "bounces")
        cancel_on = plan.date + timedelta(days=rng.randint(2, 5))
        if cancel_on.month != plan.date.month or cancel_on > self.end:
            return plan
        self.bounce_dates.pop(0)
        bounced = replace(plan, cancel_on=cancel_on, tags=plan.tags + ("bounced_cheque",))
        self.payments[plan.key] = bounced
        self.payment_cancel_schedule[cancel_on].append(plan.key)
        self.sc["SC-07-bounced"].append(f"{plan.key} cancelled on {cancel_on}")
        return bounced

    def _maybe_duplicate(self, plan, d, day):
        if plan.company != "A" or plan.method != "bank" or plan.cancel_on or not self.duplicate_dates:
            return
        if d < self.duplicate_dates[0]:
            return
        self.duplicate_dates.pop(0)
        rng = self.streams.stream("A", "duplicates")
        when = d + timedelta(days=rng.randint(1, 3))
        if when > self.end:
            return
        self.duplicate_payments[when].append(plan)

    def _advances_and_drafts(self, d, day):
        for original in self.duplicate_payments.pop(d, []):
            dup = self._new_payment(d, original.company, original.branch, original.partner, "inbound", "bank",
                                    original.amount, [], tags=("duplicate_payment",))
            day.inbound_payments.append(dup)
            self._book(dup, 1)
            self.anomalies.append(AnomalyLabel("duplicate_payment", "A", dup.key, d, f"repeats {original.key}"))
        for company in ("A", "B"):
            for kind, count, window, status in (("advance", ADVANCES[company], 60, "posted"),
                                                ("draft", DRAFT_PAYMENTS[company], 30, "draft")):
                start = self.end - timedelta(days=window)
                if d < start or count == 0:
                    continue
                slots = [start + timedelta(days=int(window * (k + 0.5) / count)) for k in range(count)]
                if d not in slots:
                    continue
                rng = self.streams.stream(company, f"{kind}s")
                branch = f"{company}:br:ruh"
                customers = sorted(
                    [p for p, _ in self._active_customers(company, branch, d) if p.behaviour == "on_time" and p.popularity <= 30],
                    key=lambda p: p.key,
                )
                if not customers:
                    continue
                used = getattr(self, "_advance_customers", set())
                fresh = [c for c in customers if c.key not in used] or customers
                customer = rng.choice(fresh)
                used.add(customer.key)
                self._advance_customers = used
                amount = Decimal(rng.randrange(10, 41) * 500)
                plan = self._new_payment(d, company, branch, customer.key, "inbound", "bank", money(amount), [], status=status,
                                         tags=("sc-07-advance",) if kind == "advance" else ("sc-08",))
                day.inbound_payments.append(plan)
                if status == "posted":
                    self._book(plan, 1)
                    self.sc["SC-07-advance"].append(f"{plan.key} {customer.key} {plan.amount}")

    def _outbound_payments(self, d: date, day: DayPlan):
        for key in self.outbound_schedule.pop(d, []):
            purchase = self.purchases[key]
            amount = self.due.get(key, ZERO)
            if amount <= 0:
                continue
            if self.bank[purchase.company] < amount:
                if d < self.end:
                    self.outbound_schedule[d + timedelta(days=1)].append(key)
                    self.sc["bank-postponed"].append(key)
                continue
            plan = self._new_payment(d, purchase.company, purchase.branch, purchase.supplier, "outbound", "bank",
                                     amount, [Allocation(key, amount)])
            day.outbound_payments.append(plan)
            self._book(plan, 1)

    # ------------------------------------------------------------------ reorder points, deactivations, journals

    def _compute_rop(self, warehouse, product, d) -> int:
        w = self.warehouses[warehouse]
        if "dead_stock" in product.tags:
            return 0
        if w.warehouse_type == "sub":
            return math.floor(self.expected_rate(warehouse, product, d, 7) * 7)
        # Minimum (safety) stock: what the warehouse report flags as low (F-01).
        lead = self.partners[self.main_supplier[product.key]].lead_time_days
        rate = self.expected_rate(warehouse, product, d, lead)
        return max(1, math.ceil(rate * lead * SAFETY_FACTOR))

    def _reorder_points(self, d: date, day: DayPlan):
        first_day = d == self.start + timedelta(days=4)
        branch_opening = any(b.opens_on > self.start and b.opens_on - timedelta(days=3) == d for b in self.md.branches)
        if not (first_day or branch_opening or (cal.is_quarter_start(d) and d >= self.sales_start)):
            return
        horizon = max(d, self.sales_start)
        for (warehouse, product_key) in sorted(self.balance_rows):
            product = self.products[product_key]
            if product.product_type == "service":
                continue
            if branch_opening and not first_day and not cal.is_quarter_start(d) and (warehouse, product_key) in self.rop:
                continue
            value = Decimal(self._compute_rop(warehouse, product, horizon))
            if self.rop.get((warehouse, product_key)) != value:
                self.rop[(warehouse, product_key)] = value
                day.reorder_points.append(ReorderPointPlan(warehouse, product_key, value))

    def _deactivations(self, d: date, day: DayPlan):
        for item in self.md.products + self.md.partners:
            if item.deactivate_on == d:
                day.deactivations.append(item.key)

    def _journals(self, d: date, day: DayPlan):
        for company in ("A", "B"):
            if d == self.start:
                amount = OPENING_CAPITAL[company]
                day.journals.append(JournalPlan(
                    key=self._key(company, "je"), company=company, date=d, reference="OPENING-CAPITAL",
                    notes="Opening capital (synthetic dataset)",
                    lines=(JournalLine("1001", amount, ZERO, "Opening capital deposited"),
                           JournalLine("3001", ZERO, amount, "Owner capital")),
                    tags=("opening",),
                ))
                self.bank[company] += amount
            if d >= self.sales_start and d == cal.month_end(d):
                total = money(MONTHLY_EXPENSES[company] * Decimal(str(round(cal.trend(company, d, self.sales_start) if company == "A" else 1.0, 4))))
                total = (total / 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * 100
                lines = [JournalLine("5002", money(total * share), ZERO, f"{name} {d:%Y-%m}") for name, share in EXPENSE_SPLIT]
                total = sum((l.debit for l in lines), ZERO)
                from_cash = min(total, max(ZERO, self.cash[company]))
                from_bank = total - from_cash
                if from_cash > 0:
                    lines.append(JournalLine("1002", ZERO, from_cash, "Paid from cash"))
                if from_bank > 0:
                    lines.append(JournalLine("1001", ZERO, from_bank, "Paid from bank"))
                self.cash[company] -= from_cash
                self.bank[company] -= from_bank
                day.journals.append(JournalPlan(
                    key=self._key(company, "je"), company=company, date=d, reference=f"EXP-{d:%Y-%m}",
                    notes=f"Operating expenses {d:%Y-%m}", lines=tuple(lines), tags=("expenses",),
                ))

    # ------------------------------------------------------------------ end of window (SC-06)

    def _end_of_window(self):
        day = self.days[self.end]
        rng = self.streams.stream("*", "sc06")
        used = set()

        def set_rop(key, value, reason):
            self.rop[key] = Decimal(value)
            day.reorder_points.append(ReorderPointPlan(key[0], key[1], Decimal(value), reason))
            used.add(key[1])
            self.sc["SC-06"].append(f"{reason}: {key[0]} {key[1]} qty {self.stock[key]} reorder point {value}")

        rows = sorted(k for k in self.balance_rows if self.products[k[1]].product_type != "service")
        main_a = [k for k in rows if k[0] == "A:wh:ruh-main" and k[1] not in used]
        exact = [k for k in main_a if self.stock[k] >= 3 and self.stock[k] > int(self.rop.get(k, 0))]
        if exact:
            key = rng.choice(exact)
            set_rop(key, self.stock[key], "exactly at reorder point")
        control = [k for k in main_a if k[1] not in used and self.stock[k] >= 3 and self.stock[k] > int(self.rop.get(k, 0)) + 1]
        if control:
            key = rng.choice(control)
            set_rop(key, self.stock[key] - 1, "control: one unit above reorder point")
        jeddah = [k for k in rows if k[0] == "A:wh:jed-main" and k[1] not in used and self.stock[k] > 0]
        for key in sorted(jeddah, key=lambda k: (k[1])):
            others = [o for o in rows if o[1] == key[1] and o != key]
            if all(self.stock[o] > int(self.rop.get(o, 0)) for o in others) and self.stock[key] > int(self.rop.get(key, 0)):
                set_rop(key, self.stock[key] + 3, "low only in Jeddah")
                break
        zero = [k for k in rows if self.stock[k] == 0]
        self.sc["SC-06"].append(f"balances with zero quantity: {len(zero)}")
        for company in ("A", "B"):
            for p in sorted(self.starved[company]):
                self.sc["SC-06"].append(f"supplier delay (no delivery in the last {STARVED_DAYS} days): {p}")
        low = sum(1 for k in rows if self.stock[k] <= int(self.rop.get(k, 0)))
        self.sc["SC-06"].append(f"low-stock balances: {low} of {len(rows)}")


def build_plan(md: MasterData, streams: RandomStreams) -> Plan:
    return Planner(md, streams).run()
