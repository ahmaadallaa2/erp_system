"""Compares every tool of the analytics agent with the ground truth of the dataset, which was worked out in SQL without
the agent (docs/04-design/synthetic-data-generator.md). Reads only. No language model takes part: a difference found here
is a wrong tool, not a wrong plan."""

import csv
import random
import time
from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.analytics_agent.conf import get_config
from apps.analytics_agent.contracts.context import build_context
from apps.analytics_agent.tools import entities
from apps.analytics_agent.tools.executor import ResolvedCall, run_tool
from apps.analytics_agent.tools.registry import TOOLS
from apps.users.models import User

DATASET = Path(__file__).resolve().parents[2] / "datasets" / "wethaq-syn-v1" / "ground_truth"
ZERO = Decimal("0.00")
SALES = {"group_by": "none", "customer_id": None, "product_id": None, "top_n": None}
PURCHASES = {"group_by": "none", "supplier_id": None, "product_id": None, "top_n": None}


def _load(name):
    with (DATASET / f"{name}.csv").open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


class Truth:
    """The rows of one file for one company and scope, added up between two months."""

    def __init__(self, name):
        self.rows = defaultdict(list)
        for row in _load(name):
            self.rows[row["company"], row["scope"]].append(row)

    def add_up(self, scope, field, by, first, last, **where):
        out = defaultdict(lambda: ZERO)
        for row in self.rows[scope]:
            when = row.get("month") or row["date"]
            if first <= when <= last and all(row[k] == v for k, v in where.items()):
                out[row[by] if by != "month" else when[:7]] += Decimal(row[field])
        return dict(out)


class Command(BaseCommand):
    help = "Checks the tools of the analytics agent against the ground truth of wethaq-syn-v1. Reads only."

    def add_arguments(self, parser):
        parser.add_argument("--ranges", type=int, default=12, help="random periods for each scope")

    def handle(self, *args, ranges, **options):
        config = get_config()
        self.today = config.today
        if self.today != date(2026, 11, 15):
            raise CommandError("Set ANALYTICS_FIXED_TODAY=2026-11-15, the last day of the dataset.")
        self.done, self.wrong, self.slow = Counter(), [], Counter()
        rng = random.Random(42)
        months = sorted({r["month"] for r in _load("sales_monthly_by_customer")})
        self.categories = self._top_categories()
        self.sales_c, self.sales_p, self.sales_d = Truth("sales_monthly_by_customer"), Truth("sales_monthly_by_product"), Truth("sales_daily")
        self.buy_s, self.buy_p, self.buy_d = Truth("purchases_monthly_by_supplier"), Truth("purchases_monthly_by_product"), Truth("purchases_daily")
        self.pay_p, self.pay_d = Truth("payments_monthly_by_partner"), Truth("payments_daily")
        self.accounts, self.moves = Truth("account_activity_monthly"), Truth("stock_movements_monthly")

        for scope, user in self._users().items():
            ctx = build_context(user, config)
            if (ctx.branch.code if ctx.branch else "company") != scope[1]:
                raise CommandError(f"{user.email} has another scope than users.csv says")
            chosen = [(m, m) for m in months] + [tuple(sorted(rng.sample(months, 2))) for _ in range(ranges)]
            for first, last in chosen:
                self._period(ctx, scope, first, last)
            self._now(ctx, scope)
            self.stdout.write(f"{scope[0]} {scope[1]}: checked")
        for name in sorted(self.done):
            self.stdout.write(f"{name}: {self.done[name]} figures equal, slowest call {self.slow[name]} ms")
        if self.wrong:
            for line in self.wrong[:20]:
                self.stdout.write(self.style.ERROR(line))
            raise CommandError(f"{len(self.wrong)} figures differ")

    def _users(self):
        """An active user of each company and scope; the scope comes from the user, as in a real question."""
        out = {}
        for row in _load("users"):
            if row["is_active"] == "true" and row["expected_scope"] != "none":
                out.setdefault((row["company"], row["expected_scope"]), row["email"])
        return {scope: User.objects.get(email=email) for scope, email in sorted(out.items())}

    def _top_categories(self):
        """The name of the top category for each category code of a company. Uncategorized products have no code."""
        rows = {(r["company"], r["code"]): r for r in _load("entities") if r["entity_type"] == "category"}
        tops = {}
        for (company, code), row in rows.items():
            while row["category_code"]:
                row = rows[company, row["category_code"]]
            tops[company, code] = row["name"]
        return tops

    def _run(self, ctx, name, **params):
        started = time.monotonic()
        facts = run_tool(ctx, ResolvedCall(TOOLS[name], {}, params), started + 60)
        self.slow[name] = max(self.slow[name], int((time.monotonic() - started) * 1000))
        return facts

    def _same(self, tool, what, got, expected):
        got = {k: Decimal(str(v)) for k, v in got.items() if Decimal(str(v))}
        expected = {k: Decimal(v) for k, v in expected.items() if Decimal(v)}
        if got == expected:
            self.done[tool] += max(len(expected), 1)
            return
        for key in sorted(set(got) | set(expected), key=str):
            if got.get(key) != expected.get(key):
                self.wrong.append(f"{tool} {what} {key}: tool {got.get(key)}, ground truth {expected.get(key)}")

    def _period(self, ctx, scope, first, last):
        start = date.fromisoformat(first + "-01")
        year, month = map(int, last.split("-"))
        end = min(date(year + month // 12, month % 12 + 1, 1) - date.resolution, self.today)
        when = {"start_date": start, "end_date": end}
        days = (start.isoformat(), end.isoformat())
        what = f"{scope} {first}..{last}"

        def rows(facts, field="value"):
            return {r["key"]: r[field] for r in facts.rows}

        for name, base, metrics, by_partner, by_product, daily, partner in (
            ("sales_summary", SALES, ("revenue", "quantity", "invoice_count"), self.sales_c, self.sales_p, self.sales_d, "customer"),
            ("purchases_summary", PURCHASES, ("amount",), self.buy_s, self.buy_p, self.buy_d, "supplier"),
        ):
            for metric in metrics:
                call = {**base, **when, "metric": metric}
                total = sum(daily.add_up(scope, metric, "scope", *days).values(), ZERO)
                facts = self._run(ctx, name, **call)
                self._same(name, f"{what} {metric}", {"total": facts.values["total"]}, {"total": total})
                months = daily.add_up(scope, metric, "month", *days)
                self._same(name, f"{what} {metric} by month", rows(self._run(ctx, name, **call | {"group_by": "month"})), months)
                truth = by_partner.add_up(scope, metric, f"{partner}_code", first, last)
                facts = self._run(ctx, name, **call | {"group_by": partner, "top_n": 50})
                top = dict(sorted(truth.items(), key=lambda kv: (-kv[1], kv[0]))[:50])
                self._same(name, f"{what} {metric} by {partner}", rows(facts), top)
                if metric != "invoice_count":  # an invoice of two months does not exist, one of two products does
                    truth = by_product.add_up(scope, metric, "product_code", first, last)
                    top = dict(sorted(truth.items(), key=lambda kv: (-kv[1], kv[0]))[:50])
                    self._same(name, f"{what} {metric} by product", rows(self._run(ctx, name, **call | {"group_by": "product", "top_n": 50})), top)
                    truth = defaultdict(lambda: ZERO)
                    for category, value in by_product.add_up(scope, metric, "category_code", first, last).items():
                        truth[self.categories.get((scope[0], category), "uncategorized")] += value
                    self._same(name, f"{what} {metric} by category", rows(self._run(ctx, name, **call | {"group_by": "category"})), truth)
                if scope[1] == "company":
                    branches = {s[1]: sum(daily.add_up(s, metric, "scope", *days).values(), ZERO) for s in daily.rows if s[0] == scope[0] and s[1] != "company"}
                    self._same(name, f"{what} {metric} by branch", rows(self._run(ctx, name, **call | {"group_by": "branch"})), branches)

        for kind in ("inbound", "outbound"):
            call = {**when, "payment_type": kind, "partner_id": None, "top_n": 50}
            total = sum(self.pay_d.add_up(scope, "amount", "scope", *days, payment_type=kind).values(), ZERO)
            self._same("payments_summary", f"{what} {kind}", {"t": self._run(ctx, "payments_summary", **call, group_by="none").values["total"]}, {"t": total})
            truth = self.pay_p.add_up(scope, "amount", "partner_code", first, last, payment_type=kind)
            top = dict(sorted(truth.items(), key=lambda kv: (-kv[1], kv[0]))[:50])
            self._same("payments_summary", f"{what} {kind} by partner", rows(self._run(ctx, "payments_summary", **call, group_by="partner")), top)
            truth = self.pay_d.add_up(scope, "amount", "method", *days, payment_type=kind)
            self._same("payments_summary", f"{what} {kind} by method", rows(self._run(ctx, "payments_summary", **call, group_by="method")), truth)

        debit, credit = (self.accounts.add_up(scope, side, "account_code", first, last) for side in ("debit", "credit"))
        facts = self._run(ctx, "trial_balance", **when)
        self._same("trial_balance", f"{what} debit", {r["code"]: r["debit"] for r in facts.rows}, debit)
        self._same("trial_balance", f"{what} credit", {r["code"]: r["credit"] for r in facts.rows}, credit)
        sections = {r["code"]: r["section"] for r in facts.rows}
        profit = sum((credit.get(c, ZERO) - debit.get(c, ZERO) for c, s in sections.items() if s in ("income", "expense")), ZERO)
        self._same("income_statement", what, {"net_profit": self._run(ctx, "income_statement", **when).values["net_profit"]}, {"net_profit": profit})

        # The file has no rows for the whole company: they are the branches together.
        branches = [s for s in self.moves.rows if s[0] == scope[0] and scope[1] in ("company", s[1])]
        incoming, outgoing = (
            sum((v for s in branches for v in self.moves.add_up(s, side, "scope", first, last).values()), ZERO) for side in ("qty_in", "qty_out")
        )
        call = {**when, "warehouse_id": None, "product_id": None}
        self._same("product_movements", f"{what} in", {"q": self._run(ctx, "product_movements", **call, transaction_type="IN").values["quantity_in"]}, {"q": incoming})
        self._same("product_movements", f"{what} out", {"q": self._run(ctx, "product_movements", **call, transaction_type="OUT").values["quantity_out"]}, {"q": outgoing})

    def _now(self, ctx, scope):
        company, code = scope
        open_items = defaultdict(dict)
        for row in _load("open_items"):
            if (row["company"], row["scope"]) == scope:
                open_items[row["doc_kind"], row["cutoff"]][row["partner_code"]] = row
        for (kind, cutoff), truth in open_items.items():
            name, partner = ("open_receivables", "customer_id") if kind == "sales" else ("open_payables", "supplier_id")
            facts = self._run(ctx, name, **{"as_of": date.fromisoformat(cutoff), partner: None, "top_n": 1000})
            for field, column in (("value", "amount_due"), ("invoice_count", "invoice_count")):
                self._same(name, f"{scope} {cutoff} {field}", {r["key"]: r[field] for r in facts.rows}, {k: r[column] for k, r in truth.items()})
            dates = {r["key"]: r["oldest_invoice_date"] for r in facts.rows} == {k: r["oldest_invoice_date"] for k, r in truth.items()}
            if not dates:
                self.wrong.append(f"{name} {scope} {cutoff}: oldest invoice dates differ")

        stock = [r for r in _load("stock_balances") if r["company"] == company and code in ("company", r["scope"])]
        for warehouse in sorted({r["warehouse_code"] for r in stock}):
            record = entities.search("warehouse", ctx.company, warehouse)[0]
            facts = self._run(ctx, "warehouse_balances", warehouse_id=record, product_id=None, low_stock=None)
            mine = {r["product_code"]: r for r in stock if r["warehouse_code"] == warehouse}
            self._same("warehouse_balances", f"{scope} {warehouse} quantity", {r["code"]: r["value"] for r in facts.rows}, {k: r["quantity"] for k, r in mine.items()})
            self._same("warehouse_balances", f"{scope} {warehouse} value", {r["code"]: r["estimated_value"] for r in facts.rows}, {k: r["estimated_value"] for k, r in mine.items()})
        low = self._run(ctx, "warehouse_balances", warehouse_id=None, product_id=None, low_stock=True)
        self._same("warehouse_balances", f"{scope} low stock", {"n": low.row_count}, {"n": sum(r["is_low_stock"] == "true" for r in stock)})

        for row in _load("dashboard_at_fixed_today"):
            if (row["company"], row["scope"]) == scope:
                values = self._run(ctx, "dashboard_summary").values
                self._same("dashboard_summary", str(scope), values, {k: row[k] for k in values})

        balance = self._run(ctx, "balance_sheet", as_of=self.today)
        debit, credit = (self.accounts.add_up(scope, side, "account_code", "0000", "9999") for side in ("debit", "credit"))
        truth = {c: (debit.get(c, ZERO) - credit.get(c, ZERO)) for c in set(debit) | set(credit)}
        got = {r["code"]: Decimal(r["value"]) * (1 if r["section"] == "asset" else -1) for r in balance.rows if r["code"]}
        self._same("balance_sheet", str(scope), got, {c: v for c, v in truth.items() if c in got})
