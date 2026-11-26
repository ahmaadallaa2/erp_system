"""Rule-based visualization planner for analytics tool results."""

from __future__ import annotations


def plan_visualization(tool_name: str, data: dict, question: str = "") -> dict:
    """
    Return a viz spec the frontend can render with Recharts / KPI cards / tables.
    Always includes a table fallback when row-like data exists.
    """
    q = (question or "").lower()

    if tool_name == "dashboard_summary":
        kpis = [
            {"key": key, "label": key.replace("_", " ").title(), "value": value}
            for key, value in (data or {}).items()
        ]
        return {
            "primary": "kpi",
            "chart_type": None,
            "kpis": kpis,
            "series": [],
            "table": {
                "columns": ["metric", "value"],
                "rows": [[k["label"], k["value"]] for k in kpis],
            },
            "reason": "Dashboard summary maps to KPI cards.",
        }

    if tool_name == "sales_invoices_summary":
        rows = data.get("rows") or []
        group_by = (data.get("filters") or {}).get("group_by") or "none"
        if group_by == "month" and rows:
            series = [
                {
                    "name": row.get("month"),
                    "value": _num(row.get("total")),
                }
                for row in rows
            ]
            return {
                "primary": "line",
                "chart_type": "line",
                "kpis": [
                    {
                        "key": "total_sales",
                        "label": "Total sales",
                        "value": data.get("total_sales"),
                    },
                    {
                        "key": "invoice_count",
                        "label": "Invoices",
                        "value": data.get("invoice_count"),
                    },
                ],
                "series": series,
                "x_key": "name",
                "y_key": "value",
                "table": _rows_table(rows),
                "reason": "Monthly sales → line chart with table fallback.",
            }
        if group_by == "customer" and rows:
            series = [
                {
                    "name": row.get("customer_name") or str(row.get("customer_id")),
                    "value": _num(row.get("total")),
                }
                for row in rows
            ]
            return {
                "primary": "bar",
                "chart_type": "bar",
                "kpis": [
                    {
                        "key": "total_sales",
                        "label": "Total sales",
                        "value": data.get("total_sales"),
                    }
                ],
                "series": series,
                "x_key": "name",
                "y_key": "value",
                "table": _rows_table(rows),
                "reason": "Customer comparison → bar chart with table fallback.",
            }
        return {
            "primary": "kpi",
            "chart_type": None,
            "kpis": [
                {
                    "key": "total_sales",
                    "label": "Total sales",
                    "value": data.get("total_sales"),
                },
                {
                    "key": "invoice_count",
                    "label": "Invoices",
                    "value": data.get("invoice_count"),
                },
            ],
            "series": [],
            "table": _rows_table(rows) if rows else {
                "columns": ["metric", "value"],
                "rows": [
                    ["Total sales", data.get("total_sales")],
                    ["Invoices", data.get("invoice_count")],
                ],
            },
            "reason": "Aggregate sales summary → KPI cards.",
        }

    if tool_name == "inventory_warehouse_balances":
        rows = data.get("rows") or []
        series = [
            {
                "name": f"{row.get('warehouse_name')} / {row.get('product_name')}",
                "value": _num(row.get("quantity")),
            }
            for row in rows[:20]
        ]
        return {
            "primary": "bar" if series else "table",
            "chart_type": "bar" if series else None,
            "kpis": [{"key": "count", "label": "Rows", "value": data.get("count", 0)}],
            "series": series,
            "x_key": "name",
            "y_key": "value",
            "table": _rows_table(rows),
            "reason": "Warehouse balances → bar comparison with table.",
        }

    if tool_name in {"inventory_product_movements", "general_ledger"}:
        rows = data.get("rows") or []
        return {
            "primary": "table",
            "chart_type": None,
            "kpis": [{"key": "count", "label": "Rows", "value": data.get("count", 0)}],
            "series": [],
            "table": _rows_table(rows),
            "reason": "Detailed ledger/movement history → table.",
        }

    if tool_name == "financial_income_statement":
        income_total = (data.get("income") or {}).get("total")
        expense_total = (data.get("expenses") or {}).get("total")
        net = data.get("net_profit")
        series = [
            {"name": "Income", "value": _num(income_total)},
            {"name": "Expenses", "value": _num(expense_total)},
            {"name": "Net profit", "value": _num(net)},
        ]
        return {
            "primary": "bar",
            "chart_type": "bar",
            "kpis": [
                {"key": "net_profit", "label": "Net profit", "value": net},
                {"key": "income", "label": "Income", "value": income_total},
                {"key": "expenses", "label": "Expenses", "value": expense_total},
            ],
            "series": series,
            "x_key": "name",
            "y_key": "value",
            "table": {
                "columns": ["section", "total"],
                "rows": [
                    ["Income", income_total],
                    ["Expenses", expense_total],
                    ["Net profit", net],
                ],
            },
            "reason": "Income statement → comparison bar + KPI.",
        }

    if tool_name in {"financial_trial_balance", "financial_balance_sheet"}:
        return {
            "primary": "table",
            "chart_type": None,
            "kpis": [],
            "series": [],
            "table": _financial_table(data),
            "reason": "Complex financial statement → structured table.",
        }

    if tool_name == "sales_forecast":
        if data.get("status") != "stub":
            return {
                "primary": "kpi",
                "chart_type": None,
                "kpis": [
                    {
                        "key": "status",
                        "label": "Forecast status",
                        "value": data.get("status"),
                    }
                ],
                "series": [],
                "table": {
                    "columns": ["field", "value"],
                    "rows": [
                        ["status", data.get("status")],
                        ["reason", data.get("reason")],
                        ["week_11_gate", data.get("week_11_gate")],
                    ],
                },
                "reason": "Forecast unavailable → status KPI/table.",
            }
        forecasts = data.get("forecasts") or []
        history = data.get("history") or []
        series = [
            {"name": row.get("month"), "value": _num(row.get("total")), "kind": "history"}
            for row in history
        ] + [
            {
                "name": row.get("month"),
                "value": _num(row.get("forecast_total")),
                "kind": "forecast",
            }
            for row in forecasts
        ]
        return {
            "primary": "line",
            "chart_type": "line",
            "kpis": [
                {
                    "key": "method",
                    "label": "Method",
                    "value": data.get("method"),
                },
                {
                    "key": "production_ready",
                    "label": "Production ready",
                    "value": False,
                },
            ],
            "series": series,
            "x_key": "name",
            "y_key": "value",
            "table": _rows_table(forecasts),
            "reason": "Forecast stub → line of history + baseline forecast.",
            "disclaimer": data.get("week_11_gate"),
        }

    # Generic fallback
    if isinstance(data, dict) and "rows" in data:
        rows = data.get("rows") or []
        return {
            "primary": "table",
            "chart_type": None,
            "kpis": [],
            "series": [],
            "table": _rows_table(rows),
            "reason": "Generic table fallback.",
        }

    return {
        "primary": "kpi",
        "chart_type": None,
        "kpis": [
            {"key": k, "label": k, "value": v}
            for k, v in list((data or {}).items())[:8]
            if not isinstance(v, (list, dict))
        ],
        "series": [],
        "table": None,
        "reason": f"Default KPI packaging for {tool_name} ({q[:40]}).",
    }


def _num(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _rows_table(rows: list) -> dict:
    if not rows:
        return {"columns": [], "rows": []}
    columns = list(rows[0].keys())
    return {
        "columns": columns,
        "rows": [[row.get(col) for col in columns] for row in rows],
    }


def _financial_table(data: dict) -> dict:
    rows = []
    for section_key in ("sections", "assets", "liabilities", "equity", "income", "expenses"):
        section = data.get(section_key)
        if isinstance(section, list):
            for block in section:
                label = block.get("label") or block.get("account_type")
                for account in block.get("accounts") or []:
                    rows.append(
                        [
                            label,
                            account.get("code"),
                            account.get("name"),
                            account.get("balance")
                            or account.get("debit_balance")
                            or account.get("total_debit"),
                        ]
                    )
        elif isinstance(section, dict):
            for account in section.get("accounts") or []:
                rows.append(
                    [
                        section_key,
                        account.get("code"),
                        account.get("name"),
                        account.get("balance"),
                    ]
                )
    if not rows and data.get("totals"):
        for key, value in data["totals"].items():
            rows.append(["totals", key, None, value])
    return {
        "columns": ["section", "code", "name", "amount"],
        "rows": rows,
    }
