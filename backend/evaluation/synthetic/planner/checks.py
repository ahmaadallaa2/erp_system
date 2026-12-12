"""Independent checks of a plan (spec §12, §17).

These replay the plan from scratch, without the planner's internal state, and
verify that the real services will accept every document in the planned order:
stock never goes negative, an outbound payment never exceeds the bank balance,
an allocation never exceeds the invoice's amount due, cancellations stay in
their month, nothing is dated outside the window.
"""

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from ..masterdata.catalog import MasterData
from .landed_cost import is_order_independent
from .model import Plan

ZERO = Decimal("0.00")


class PlanError(ValueError):
    """The plan would be refused by the ERP, or breaks a guarantee of the spec."""


def check_plan(md: MasterData, plan: Plan) -> list[str]:
    errors: list[str] = []
    cfg = md.config
    products = {p.key: p for p in md.products}
    partners = {p.key: p for p in md.partners}
    warehouses = {w.key: w for w in md.warehouses}
    branches = {b.key: b for b in md.branches}

    stock = defaultdict(int)
    rows = set()
    bank, cash = defaultdict(lambda: ZERO), defaultdict(lambda: ZERO)
    due, state = {}, {}  # invoice -> amount due / "posted" | "cancelled"
    payments = {}
    totals = {}

    def err(message):
        if len(errors) < 50:
            errors.append(message)

    def book(payment, sign):
        bucket = cash if payment.method == "cash" else bank
        bucket[payment.company] += sign * (1 if payment.payment_type == "inbound" else -1) * payment.amount
        for alloc in payment.allocations:
            due[alloc.invoice] -= sign * alloc.amount

    for d, day in plan.days.items():
        if not (cfg.profile.preopen_start <= d <= cfg.fixed_today):
            err(f"day {d} outside the window")

        for p in day.purchases:
            w = warehouses[p.warehouse]
            if w.branch != p.branch or partners[p.supplier].partner_type not in ("supplier", "both"):
                err(f"{p.key}: warehouse/branch or supplier mismatch")
            if branches[p.branch].opens_on > d + timedelta(days=3):
                err(f"{p.key}: purchase before its branch prepares to open")
            if (p.shipping or p.clearance) and not is_order_independent(
                    [(l.quantity, l.unit_price) for l in p.lines], p.total):
                err(f"{p.key}: landed cost not allocatable in every line order")
            if p.status == "posted":
                for line in p.lines:
                    if line.quantity <= 0 or line.unit_price < 0 or products[line.product].product_type == "service":
                        err(f"{p.key}: bad line {line}")
                    stock[(p.warehouse, line.product)] += int(line.quantity)
                    rows.add((p.warehouse, line.product))
                due[p.key], state[p.key], totals[p.key] = p.total, "posted", p.total

        for t in day.transfers:
            if warehouses[t.source].company != t.company or warehouses[t.destination].company != t.company:
                err(f"{t.key}: cross-company transfer")
            for line in t.lines:
                stock[(t.source, line.product)] -= int(line.quantity)
                stock[(t.destination, line.product)] += int(line.quantity)
                rows.add((t.destination, line.product))
                if stock[(t.source, line.product)] < 0:
                    err(f"{t.key}: negative stock at {t.source} for {line.product}")

        for s in day.sales:
            customer = partners[s.customer]
            if d < cfg.profile.sales_start or branches[s.branch].opens_on > d:
                err(f"{s.key}: sale before the branch or window opens")
            if warehouses[s.warehouse].branch != s.branch:
                err(f"{s.key}: warehouse of another branch (F-11)")
            if customer.partner_type not in ("customer", "both") or customer.company != s.company:
                err(f"{s.key}: bad customer")
            if s.status == "posted" and (
                    customer.starts_on > d or (customer.deactivate_on and d >= customer.deactivate_on)):
                err(f"{s.key}: customer {customer.key} not active on {d}")
            if len({l.product for l in s.lines}) != len(s.lines):
                err(f"{s.key}: duplicate product lines")
            if s.cancel_on and (s.cancel_on.month != d.month or s.cancel_on.year != d.year or s.cancel_on <= d):
                err(f"{s.key}: cancellation crosses a month end")
            if s.status != "posted":
                continue
            for line in s.lines:
                p = products[line.product]
                if line.quantity <= 0 or line.unit_price <= 0:
                    err(f"{s.key}: bad line {line}")
                if p.deactivate_on and d >= p.deactivate_on:
                    err(f"{s.key}: inactive product {p.key}")
                if p.product_type != "service":
                    stock[(s.warehouse, line.product)] -= int(line.quantity)
                    rows.add((s.warehouse, line.product))
                    if stock[(s.warehouse, line.product)] < 0:
                        err(f"{s.key}: negative stock at {s.warehouse} for {line.product}")
            due[s.key], state[s.key], totals[s.key] = s.total, "posted", s.total

        for key in day.sales_cancellations:
            invoice = next(s for s in plan.days[_invoice_day(plan, key)].sales if s.key == key)
            if due[key] != invoice.total:
                err(f"{key}: cancelled after a payment was allocated")
            state[key] = "cancelled"
            for line in invoice.lines:
                if products[line.product].product_type != "service":
                    stock[(invoice.warehouse, line.product)] += int(line.quantity)

        def take_payment(pay):
            payments[pay.key] = pay
            if pay.status != "posted":
                return
            allocated = sum((a.amount for a in pay.allocations), ZERO)
            if allocated > pay.amount or pay.amount <= 0:
                err(f"{pay.key}: allocations exceed the amount")
            for alloc in pay.allocations:
                if state.get(alloc.invoice) != "posted":
                    err(f"{pay.key}: allocation to a non-posted invoice {alloc.invoice}")
                if alloc.amount <= 0 or alloc.amount > due.get(alloc.invoice, ZERO):
                    err(f"{pay.key}: allocation {alloc.amount} exceeds the amount due of {alloc.invoice}")
            if pay.payment_type == "outbound" and bank[pay.company] < pay.amount:
                err(f"{pay.key}: outbound {pay.amount} exceeds the bank balance {bank[pay.company]} (F-04)")
            if pay.payment_type == "inbound" and partners[pay.partner].partner_type not in ("customer", "both"):
                err(f"{pay.key}: inbound from a supplier")
            book(pay, 1)

        for pay in day.inbound_payments:
            take_payment(pay)
        for key in day.payment_cancellations:
            original = payments[key]
            if original.cancel_on != d or original.cancel_on.month != original.date.month:
                err(f"{key}: payment cancellation date")
            book(original, -1)
        for pay in day.outbound_payments:
            take_payment(pay)

        for rp in day.reorder_points:
            if (rp.warehouse, rp.product) not in rows:
                err(f"reorder point for {rp.warehouse} {rp.product} before its balance row exists")

        for journal in day.journals:
            debit = sum((l.debit for l in journal.lines), ZERO)
            credit = sum((l.credit for l in journal.lines), ZERO)
            if debit != credit or debit <= 0:
                err(f"{journal.key}: unbalanced")
            for line in journal.lines:
                delta = line.debit - line.credit
                if line.account == "1001":
                    bank[journal.company] += delta
                elif line.account == "1002":
                    cash[journal.company] += delta

        for company in ("A", "B"):
            if bank[company] < 0 or cash[company] < 0:
                err(f"{d}: negative bank or cash balance for {company}")

    final = {k: Decimal(v) for k, v in sorted(stock.items()) if k in rows}
    if final != plan.final_stock:
        err("replayed final stock differs from the planner's")
    return errors


_DAY_OF = {}


def _invoice_day(plan: Plan, key: str):
    if not _DAY_OF.get(id(plan)):
        _DAY_OF.clear()
        _DAY_OF[id(plan)] = {s.key: d for d, day in plan.days.items() for s in day.sales}
    return _DAY_OF[id(plan)][key]


def assert_valid(md: MasterData, plan: Plan) -> None:
    errors = check_plan(md, plan)
    if errors:
        raise PlanError("; ".join(errors[:20]))
