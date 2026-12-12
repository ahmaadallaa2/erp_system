"""Reconciliation of the executed database with the plan (spec §14.4, §17).

The plan is the first, independent source of truth; this module reads the
database back with plain ORM aggregations (it does not use the report services
or `analytics_agent`) and requires exact equality for everything the plan
determines: posted totals per company, branch and month, final stock and
reorder points per balance, amount due per invoice, cash and bank balances.
It also checks the ledger: every entry balanced, every posted invoice and
payment linked to its journal entry, no date after FIXED_TODAY.
"""

from collections import defaultdict
from decimal import Decimal

from django.db.models import F, Q, Sum

from apps.accounting.models.entry import JournalEntry, JournalItem
from apps.accounting.models.payment import Payment
from apps.inventory.models import StockBalance, StockTransaction
from apps.purchases.models import PurchaseInvoice
from apps.sales.models import SalesInvoice

from .executor import ExecutionResult
from .masterdata.catalog import MasterData
from .masterdata.writer import MasterDataRecord
from .planner.model import Plan

ZERO = Decimal("0.00")


def _plan_expectations(plan: Plan):
    sales = defaultdict(lambda: ZERO)  # (company, branch, YYYY-MM) -> posted, not cancelled
    purchases = defaultdict(lambda: ZERO)
    due = {}
    money = defaultdict(lambda: ZERO)  # (company, "1001"/"1002")
    cancelled_payments = set()
    for day in plan.days.values():
        for s in day.sales:
            if s.status == "posted" and not s.cancel_on:
                sales[(s.company, s.branch, s.date.strftime("%Y-%m"))] += s.total
                due[s.key] = s.total
            elif s.cancel_on:
                due[s.key] = s.total  # amount_paid stays 0 on a cancelled invoice
        for p in day.purchases:
            if p.status == "posted":
                purchases[(p.company, p.branch, p.date.strftime("%Y-%m"))] += p.total
                due[p.key] = p.total
        cancelled_payments.update(day.payment_cancellations)
    for day in plan.days.values():
        for pay in day.inbound_payments + day.outbound_payments:
            if pay.status != "posted":
                continue
            sign = 1 if pay.payment_type == "inbound" else -1
            if pay.key not in cancelled_payments:
                money[(pay.company, pay.account)] += sign * pay.amount
                for alloc in pay.allocations:
                    due[alloc.invoice] -= alloc.amount
        for journal in day.journals:
            for line in journal.lines:
                if line.account in ("1001", "1002"):
                    money[(journal.company, line.account)] += line.debit - line.credit
    return sales, purchases, due, money


def reconcile(md: MasterData, record: MasterDataRecord, plan: Plan, result: ExecutionResult) -> list[str]:
    errors: list[str] = []
    code_of_company = {c.pk: code for code, c in record.companies.items()}
    key_of_branch = {b.pk: key for key, b in record.branches.items()}
    fixed_today = md.config.fixed_today
    exp_sales, exp_purchases, exp_due, exp_money = _plan_expectations(plan)

    def err(message):
        if len(errors) < 50:
            errors.append(message)

    # Posted totals per company, branch and month
    got_sales = defaultdict(lambda: ZERO)
    for inv in SalesInvoice.objects.filter(status="posted").values("company_id", "branch_id", "date", "total_amount"):
        got_sales[(code_of_company[inv["company_id"]], key_of_branch[inv["branch_id"]], inv["date"].strftime("%Y-%m"))] += inv["total_amount"]
    if dict(got_sales) != dict(exp_sales):
        diff = {k: (exp_sales.get(k), got_sales.get(k)) for k in set(exp_sales) | set(got_sales) if exp_sales.get(k) != got_sales.get(k)}
        err(f"posted sales differ from the plan: {sorted(diff.items())[:5]}")
    got_purchases = defaultdict(lambda: ZERO)
    for inv in PurchaseInvoice.objects.filter(status="posted").values("company_id", "branch_id", "invoice_date", "total_amount"):
        got_purchases[(code_of_company[inv["company_id"]], key_of_branch[inv["branch_id"]], inv["invoice_date"].strftime("%Y-%m"))] += inv["total_amount"]
    if dict(got_purchases) != dict(exp_purchases):
        err("posted purchases differ from the plan")

    # Document counts and states
    # refresh_from_db(fields=...) would build deferred instances, which
    # BaseModel.__init__ cannot handle; read the current state with values().
    for model, docs in ((SalesInvoice, result.sales), (PurchaseInvoice, result.purchases)):
        state = {
            row["pk"]: row
            for row in model.objects.filter(pk__in=[d.pk for d in docs.values()]).values(
                "pk", "status", "total_amount", "amount_paid", "journal_entry_id"
            )
        }
        for key, doc in docs.items():
            row = state[doc.pk]
            due = row["total_amount"] - row["amount_paid"]
            expected = exp_due.get(key)
            if expected is not None and due != expected:
                err(f"{key}: amount due {due}, plan {expected}")
            if row["status"] != "draft" and not row["journal_entry_id"]:
                err(f"{key}: posted without a journal entry")
    if Payment.objects.filter(status__in=["posted", "cancelled"], journal_entry__isnull=True).exists():
        err("a posted payment has no journal entry")

    # Stock balances and reorder points
    product_key = {p.pk: k for k, p in record.products.items()}
    warehouse_key = {w.pk: k for k, w in record.warehouses.items()}
    got_stock, got_rop = {}, {}
    for b in StockBalance.objects.values("warehouse_id", "product_id", "quantity", "reorder_point"):
        k = (warehouse_key[b["warehouse_id"]], product_key[b["product_id"]])
        got_stock[k], got_rop[k] = b["quantity"], b["reorder_point"]
    if got_stock != plan.final_stock:
        diff = [k for k in set(got_stock) | set(plan.final_stock) if got_stock.get(k) != plan.final_stock.get(k)]
        err(f"stock differs from the plan for {len(diff)} balances, e.g. {diff[:3]}")
    for k, value in plan.final_reorder_points.items():
        if got_rop.get(k) != value:
            err(f"reorder point {k}: {got_rop.get(k)}, plan {value}")
            break

    # Cash and bank
    for (company, account_code), expected in exp_money.items():
        account = record.accounts[(company, account_code)]
        if account.current_balance != expected:
            err(f"{company} account {account_code}: {account.current_balance}, plan {expected}")

    # Ledger
    for code, company in record.companies.items():
        totals = JournalItem.objects.filter(entry__company=company, entry__status="posted").aggregate(d=Sum("debit"), c=Sum("credit"))
        if totals["d"] != totals["c"]:
            err(f"{code}: trial balance off ({totals['d']} vs {totals['c']})")
    unbalanced = (
        JournalEntry.objects.filter(status="posted")
        .annotate(d=Sum("items__debit"), c=Sum("items__credit"))
        .filter(~Q(d=F("c")))
    )
    if unbalanced.exists():
        err(f"{unbalanced.count()} unbalanced journal entries")
    for model, field in ((JournalEntry, "date"), (StockTransaction, "date"), (SalesInvoice, "date"),
                         (PurchaseInvoice, "invoice_date"), (Payment, "date")):
        if model.objects.filter(**{f"{field}__gt": fixed_today}).exists():
            err(f"{model.__name__} dated after FIXED_TODAY")
    return errors
