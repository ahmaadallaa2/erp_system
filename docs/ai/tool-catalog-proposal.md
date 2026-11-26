# Proposed Analytics Tool Catalog

**Status: Proposed / NOT IMPLEMENTED**

Each tool would call an **existing** backend endpoint under the caller’s JWT.

| Tool id (proposed) | Wraps | Notes |
| --- | --- | --- |
| `dashboard_summary` | `GET /api/dashboard/summary/` | KPIs |
| `product_movements` | inventory product-movements report | Filters: product, warehouse, dates |
| `warehouse_balances` | warehouse-balances report | low_stock flag |
| `general_ledger` | accounting GL report | Requires report permission |
| `trial_balance` | TB report | |
| `income_statement` | IS report | |
| `balance_sheet` | BS report | |
| `list_sales_invoices` | sales invoices list | Posted filter recommended |
| `list_purchase_invoices` | purchases list | |
| `list_payments` | payments list | |
| `get_journal_entry` | journal-entries retrieve | |

Guardrails: read-only; refuse inventing numbers; company/branch scope from auth context.
