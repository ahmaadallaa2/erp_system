"""
Allowlisted read-only analytics tools.

Each tool wraps existing dashboard/report services or a controlled ORM
aggregate helper. The LLM never receives SQL access — only these names
and validated parameter schemas may be executed.
"""

from __future__ import annotations

TOOL_CATALOG = {
    "dashboard_summary": {
        "description": (
            "Company/branch-scoped KPI summary: total sales, purchases, "
            "inventory counts, receivables, payables, and low-stock products."
        ),
        "parameters": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "requires_accounting_permission": False,
        "result_shape": "kpi",
        "backing": "GET /api/dashboard/summary/ (DashboardSummaryAPIView logic)",
    },
    "inventory_warehouse_balances": {
        "description": (
            "Current product balances per warehouse. Optional filters: "
            "warehouse_id, product_id, low_stock."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "warehouse_id": {"type": "string", "format": "uuid"},
                "product_id": {"type": "string", "format": "uuid"},
                "low_stock": {"type": "boolean"},
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": False,
        "result_shape": "table",
        "backing": "WarehouseBalanceReportService",
    },
    "inventory_product_movements": {
        "description": (
            "Posted stock movement history. Optional filters: product_id, "
            "warehouse_id, start_date, end_date, transaction_type "
            "(IN|OUT|TRANSFER)."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "product_id": {"type": "string", "format": "uuid"},
                "warehouse_id": {"type": "string", "format": "uuid"},
                "start_date": {"type": "string", "format": "date"},
                "end_date": {"type": "string", "format": "date"},
                "transaction_type": {
                    "type": "string",
                    "enum": ["IN", "OUT", "TRANSFER"],
                },
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": False,
        "result_shape": "table",
        "backing": "ProductMovementHistoryReportService",
    },
    "sales_invoices_summary": {
        "description": (
            "Controlled aggregate over posted sales invoices: totals and "
            "optional grouping by customer or month. Optional date range "
            "and top_n for ranked lists."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "start_date": {"type": "string", "format": "date"},
                "end_date": {"type": "string", "format": "date"},
                "group_by": {
                    "type": "string",
                    "enum": ["none", "customer", "month"],
                },
                "top_n": {"type": "integer", "minimum": 1, "maximum": 50},
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": False,
        "result_shape": "table_or_kpi",
        "backing": "Controlled ORM aggregate on SalesInvoice (posted only)",
    },
    "financial_income_statement": {
        "description": "Income statement (P&L) for an optional date range.",
        "parameters": {
            "type": "object",
            "properties": {
                "start_date": {"type": "string", "format": "date"},
                "end_date": {"type": "string", "format": "date"},
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": True,
        "result_shape": "financial",
        "backing": "FinancialReportService.income_statement",
    },
    "financial_trial_balance": {
        "description": "Trial balance for an optional date range.",
        "parameters": {
            "type": "object",
            "properties": {
                "start_date": {"type": "string", "format": "date"},
                "end_date": {"type": "string", "format": "date"},
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": True,
        "result_shape": "financial",
        "backing": "FinancialReportService.trial_balance",
    },
    "financial_balance_sheet": {
        "description": "Balance sheet snapshot for an optional date range.",
        "parameters": {
            "type": "object",
            "properties": {
                "start_date": {"type": "string", "format": "date"},
                "end_date": {"type": "string", "format": "date"},
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": True,
        "result_shape": "financial",
        "backing": "FinancialReportService.balance_sheet",
    },
    "general_ledger": {
        "description": (
            "General ledger rows for posted journal items. Optional account_id, "
            "partner_id, and date range."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "account_id": {"type": "string", "format": "uuid"},
                "partner_id": {"type": "string", "format": "uuid"},
                "start_date": {"type": "string", "format": "date"},
                "end_date": {"type": "string", "format": "date"},
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": True,
        "result_shape": "table",
        "backing": "GeneralLedgerReportService",
    },
    "sales_forecast": {
        "description": (
            "STRETCH / Week-11 gate: baseline sales forecast from posted "
            "monthly history. Disabled unless ANALYTICS_FORECASTING_ENABLED "
            "and data-sufficiency checks pass. Not production-ready."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "horizon_months": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 6,
                    "default": 3,
                },
            },
            "additionalProperties": False,
        },
        "requires_accounting_permission": False,
        "result_shape": "forecast",
        "backing": "Thin seasonal-naïve / mean baseline stub",
        "stretch": True,
    },
}


def list_tools(*, include_stretch: bool = True) -> list[dict]:
    tools = []
    for name, meta in TOOL_CATALOG.items():
        if not include_stretch and meta.get("stretch"):
            continue
        tools.append(
            {
                "name": name,
                **{k: v for k, v in meta.items() if k != "parameters"},
                "parameters": meta["parameters"],
            }
        )
    return tools


def get_tool_meta(name: str) -> dict | None:
    return TOOL_CATALOG.get(name)
