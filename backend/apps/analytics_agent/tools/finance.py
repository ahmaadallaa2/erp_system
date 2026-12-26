"""The accounting reports, from the ERP's own services: the agent shows what the report pages show."""

from typing import Optional

from apps.accounting.models.entry import JournalEntry
from apps.accounting.services.reports import FinancialReportService, GeneralLedgerReportService, branch_entry_q
from apps.analytics_agent.contracts.facts import MAX_ROWS, Facts, dec
from apps.analytics_agent.contracts.plan import EntityRef, Period, Strict
from apps.analytics_agent.tools.base import Tool
from apps.analytics_agent.tools.periods import previous_period

COMPANY_EXPENSES = "branch_excludes_company_expenses"


def _entries(ctx, start, end) -> int:
    entries = JournalEntry.objects.filter(company=ctx.company, status="posted", is_deleted=False, date__lte=end)
    if start:
        entries = entries.filter(date__gte=start)
    if ctx.branch:
        entries = JournalEntry.objects.filter(pk__in=entries.filter(branch_entry_q(ctx.branch)).values("pk"))
    return entries.count()


def _account(row, value):
    return {"section": row["account_type"], "code": row["code"], "label": row["name"], "value": dec(value)}


class IncomeStatement(Tool):
    name = "income_statement"
    description = "income, expenses and net profit of the company. Needs a period."
    required_action = "accounting.reports.view"
    period_required = True  # without dates the service returns the profit of all time (OI-24)

    class llm_params(Strict):
        period: Optional[Period] = None

    def run(self, ctx, params):
        start, end = params["start_date"], params["end_date"]
        report = FinancialReportService.income_statement(ctx.company, start, end, ctx.branch)
        before_start, before_end, label = previous_period(start, end)
        before = FinancialReportService.income_statement(ctx.company, before_start, before_end, ctx.branch)
        rows = [_account(r, r["balance"]) for section in ("income", "expenses") for r in report[section]["accounts"]]
        return Facts(
            shape="scalar",
            values={"net_profit": dec(report["net_profit"]), "income": dec(report["income"]["total"]), "expenses": dec(report["expenses"]["total"])},
            rows=rows,
            period=(start, end),
            row_count=len(rows),
            document_count=_entries(ctx, start, end),
            note=COMPANY_EXPENSES if ctx.branch else None,
            previous={"total": dec(before["net_profit"]), "label": label} if before["net_profit"] else None,
        )


class BalanceSheet(Tool):
    name = "balance_sheet"
    description = "assets, liabilities and equity on a day."
    param_help = {"as_of": "a period whose last day is the date asked about, or null for today"}
    required_action = "accounting.reports.view"
    explained_by_model = False

    class llm_params(Strict):
        as_of: Optional[Period] = None

    def run(self, ctx, params):
        as_of = params["as_of"] or ctx.today
        report = FinancialReportService.balance_sheet(ctx.company, end_date=as_of, branch=ctx.branch)
        rows = [_account(r, r["balance"]) for section in ("assets", "liabilities", "equity") for r in report[section]["accounts"]]
        # Without a start date all profit so far is the period's: it belongs to equity and has no account.
        rows.append({"section": "equity", "code": "", "label": "net_profit", "value": dec(report["equity"]["net_profit"])})
        return Facts(
            shape="table",
            values={"assets": dec(report["assets"]["total"]), "liabilities": dec(report["liabilities"]["total"]), "equity": dec(report["equity"]["total"])},
            rows=rows,
            period=(None, as_of),
            row_count=len(rows),
            document_count=_entries(ctx, None, as_of),
            note=None if report["is_balanced"] else "not_balanced",
        )


class TrialBalance(Tool):
    name = "trial_balance"
    description = "debit and credit totals of every account."
    param_help = {"period": "a period, or null for everything up to today"}
    required_action = "accounting.reports.view"
    explained_by_model = False

    class llm_params(Strict):
        period: Optional[Period] = None

    def run(self, ctx, params):
        start, end = params["start_date"], params["end_date"] or ctx.today
        report = FinancialReportService.trial_balance(ctx.company, start, end, ctx.branch)
        rows = [
            {"section": r["account_type"], "code": r["code"], "label": r["name"], "debit": dec(r["total_debit"]), "credit": dec(r["total_credit"])}
            for section in report["sections"]
            for r in section["accounts"]
        ]
        return Facts(
            shape="table",
            values={"debit": dec(report["totals"]["total_debit"]), "credit": dec(report["totals"]["total_credit"])},
            rows=rows[:MAX_ROWS],
            period=(start, end),
            row_count=len(rows),
            document_count=_entries(ctx, start, end),
            note=None if report["totals"]["is_balanced"] else "not_balanced",
        )


class GeneralLedger(Tool):
    name = "general_ledger"
    description = "the entries of one account or one partner. Needs a period."
    param_help = {
        "account_id": 'one account, as {"name": "name or code"}, or null',
        "partner_id": 'one customer or supplier, as {"name": "..."}, or null',
    }
    required_action = "accounting.reports.view"
    period_required = True
    entities = {"account_id": "account", "partner_id": "partner"}
    explained_by_model = False

    class llm_params(Strict):
        period: Optional[Period] = None
        account_id: Optional[EntityRef] = None
        partner_id: Optional[EntityRef] = None

    def problem(self, params):
        month = (params["end_date"] - params["start_date"]).days < 31
        return None if month or params["account_id"] or params["partner_id"] else "too_broad"

    def run(self, ctx, params):
        start, end = params["start_date"], params["end_date"]
        rows = GeneralLedgerReportService.rows(
            company=ctx.company,
            start_date=start,
            end_date=end,
            account=params["account_id"] and params["account_id"].id,
            partner=params["partner_id"] and params["partner_id"].id,
            branch=ctx.branch,
        )
        return Facts(
            shape="table",
            values={"debit": dec(sum(r["debit"] for r in rows)), "credit": dec(sum(r["credit"] for r in rows))},
            rows=[
                {
                    "date": r["date"].isoformat(),
                    "number": r["entry_number"],
                    "code": r["account_code"],
                    "label": r["account_name"],
                    "partner": r["partner"],
                    "debit": dec(r["debit"]),
                    "credit": dec(r["credit"]),
                }
                for r in rows[: -MAX_ROWS - 1 : -1]
            ],
            period=(start, end),
            row_count=len(rows),
            document_count=len({r["journal_entry_id"] for r in rows}),
        )
