# Wethaq — Analytics Tool Catalog (draft)

| | |
| --- | --- |
| Document | DOC-02 Tool Catalog |
| Version | 0.1 (draft) |
| Date | 2026-12-01 |
| Related | [SRS](srs.md) · [Proposal Section 7.2](../00-proposal/graduation-proposal.md) · [API reference](../03-as-is/api-reference.md) |

The agent may call **only** the tools in this catalog (FR-07). Every tool is read-only, takes typed parameters, and runs with the asking user's company, branch and roles (FR-09, FR-11). Parameters such as `company`, `branch` or `user` are never accepted from the LLM.

Two kinds of tools:

- **Report tools** wrap an existing endpoint's logic unchanged.
- **Helper tools** are new, small, parameterized ORM aggregations, needed because list endpoints are not paginated and return raw rows (SRS A-2). Helpers reuse `scope_queryset_to_user_branch` and `has_company_wide_access` and count **posted** documents only.

## Summary

| # | Tool | Kind | Backing | Permission (beyond AIUser) | Default viz |
| --- | --- | --- | --- | --- | --- |
| 1 | `lookup_entity` | Helper | Products, partners, warehouses, accounts (company-scoped search) | Any company user | — (used for resolution) |
| 2 | `dashboard_summary` | Report | `GET /api/dashboard/summary/` | Any company user | KPI cards |
| 3 | `sales_summary` | Helper | Posted sales invoices and lines | Any company user (branch-scoped) | Bar / line / KPI |
| 4 | `purchases_summary` | Helper | Posted purchase invoices and lines | Any company user (branch-scoped) | Bar / line / KPI |
| 5 | `open_receivables` | Helper | Posted sales invoices: `total_amount` − `amount_paid` | Any company user (branch-scoped) | Bar + table |
| 6 | `open_payables` | Helper | Posted purchase invoices: `total_amount` − `amount_paid` | Any company user (branch-scoped) | Bar + table |
| 7 | `payments_summary` | Helper | Posted payments | Any company user (branch-scoped) | Bar / KPI |
| 8 | `warehouse_balances` | Report | `GET /api/inventory/reports/warehouse-balances/` | Any company user (branch-scoped) | Table / bar |
| 9 | `product_movements` | Report | `GET /api/inventory/reports/product-movements/` | Any company user (branch-scoped) | Line / table |
| 10 | `income_statement` | Report | `GET /api/accounting/reports/income-statement/` | Accounting-report role | KPI + bar |
| 11 | `balance_sheet` | Report | `GET /api/accounting/reports/balance-sheet/` | Accounting-report role | Table / bar |
| 12 | `trial_balance` | Report | `GET /api/accounting/reports/trial-balance/` | Accounting-report role | Table |
| 13 | `general_ledger` | Report | `GET /api/accounting/reports/general-ledger/` | Accounting-report role | Table |

Accounting-report role = CompanyAdmin, Accountant, AccountingManager or Auditor (or a company-wide user type).

## Common parameter rules

| Parameter | Type | Rule |
| --- | --- | --- |
| `start_date`, `end_date` | date `YYYY-MM-DD` | Optional unless stated; `start_date` ≤ `end_date`; relative dates resolved by the server (FR-04) |
| `*_id` | UUID | Must exist in the user's company, normally obtained from `lookup_entity` |
| `top_n` | integer | 1–50, default 10 |
| `group_by` | enum | Only the values listed for the tool |

All amounts are returned as decimal strings in the company currency.

---

## 1. `lookup_entity`

Resolve a name to IDs (FR-05).

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `entity_type` | enum | yes | `product`, `customer`, `supplier`, `warehouse`, `account` |
| `query` | string | yes | 1–100 characters; matches name, code or SKU (case-insensitive) |

Output: up to 10 matches `{id, code, name}`. The existing list endpoints search by name only; this helper also matches code and SKU. Zero or more than one match → the agent asks the user (FR-15).

## 2. `dashboard_summary`

No parameters. Output: `total_sales`, `total_purchases`, `inventory_items`, `inventory_quantity`, `customers_receivable`, `suppliers_payable`, `low_stock_products` (all-time, posted documents, user scope). Note: receivable and payable here are approximations (posted invoices minus posted payments).

Example: "How are we doing overall?" / "الوضع العام إيه؟"

## 3. `sales_summary`

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `start_date`, `end_date` | date | yes | — |
| `metric` | enum | no | `revenue` (default, sum of `line_total`), `quantity`, `invoice_count` |
| `group_by` | enum | no | `none` (default), `month`, `customer`, `product`, `branch` |
| `customer_id`, `product_id` | UUID | no | Filter |
| `top_n` | integer | no | Applies when grouped by customer or product |

Output: `{metric, group_by, rows: [{key, label, value}], total}`. `branch` grouping returns only the user's branch for branch-scoped users.

Examples: "Top 5 customers by sales last quarter", "مبيعات كل شهر السنة دي".

Limitation: no cost per line, so no profit per product or customer (SRS A-3).

## 4. `purchases_summary`

Same as `sales_summary`, with `supplier_id` instead of `customer_id` and `group_by` values `none`, `month`, `supplier`, `product`, `branch`. `revenue` is named `amount` (sum of purchase `line_total`; shipping and clearance are excluded from line totals).

## 5. `open_receivables`

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `as_of` | date | no | Default today; invoices dated on or before |
| `customer_id` | UUID | no | Filter |
| `top_n` | integer | no | Default 10 |

Output: per customer `{customer, invoice_count, amount_due, oldest_invoice_date}` for posted sales invoices where `total_amount` > `amount_paid`, plus total. (`amount_due` and `payment_status` are model properties, not database columns, so the helper filters on the two stored fields.)

Example: "Who owes us the most?" / "مين أكتر عميل عليه فلوس؟"

## 6. `open_payables`

Mirror of `open_receivables` for posted purchase invoices, per supplier.

## 7. `payments_summary`

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `start_date`, `end_date` | date | yes | — |
| `payment_type` | enum | no | `inbound`, `outbound` |
| `group_by` | enum | no | `none`, `month`, `method`, `partner` |

Output: `{rows: [{key, label, amount, count}], total}`.

## 8. `warehouse_balances`

Parameters: `warehouse_id`, `product_id` (UUID, optional), `low_stock` (boolean, optional). Output rows: warehouse, product, `quantity`, `reorder_point`, `is_low_stock`, `average_cost`, `estimated_value`.

Example: "Which products are below reorder point?" / "إيه المنتجات اللي قربت تخلص؟"

## 9. `product_movements`

Parameters (all optional): `product_id`, `warehouse_id`, `start_date`, `end_date`, `transaction_type` (`IN`, `OUT`, `TRANSFER`, optional). Output rows: date, document number, type, warehouse, `quantity_in`, `quantity_out`, `unit_cost`.

## 10. `income_statement`

Parameters: `start_date`, `end_date`. Output: income and expense sections with account balances, totals, `net_profit` (negative = loss).

Example: "What was net profit last month?" / "صافي الربح الشهر اللي فات كام؟"

## 11. `balance_sheet`

Parameters: `start_date`, `end_date` (balances as of `end_date`). Output: assets, liabilities, equity (with `retained_earnings`, `net_profit`), `is_balanced`.

## 12. `trial_balance`

Parameters: `start_date`, `end_date`. Output: sections by account type with debit/credit totals and balances, `totals.is_balanced`.

## 13. `general_ledger`

Parameters: `start_date`, `end_date`, `account_id` (optional), `partner_id` (optional). Output: lines with date, entry number, account, partner, debit, credit, running balance. The agent should require at least an account or a partner, or a range of 31 days or less, to keep answers readable.

---

## Not available (answer with FR-17)

| Question type | Why |
| --- | --- |
| Profit or margin per product / customer | Sales lines store no cost (SRS A-3) |
| Anything that changes data | Read-only agent (C-2) |
| Forecasts and anomalies | Stretch goals FR-40 / FR-41, only after the Week 11 gate |
| Data from uploaded documents | Document RAG is a separate, existing feature |
