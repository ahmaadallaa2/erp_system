# Wethaq — Analytics Tool Catalog

| | |
| --- | --- |
| Document | DOC-02 Tool Catalog |
| Version | 0.3 |
| Date | 2026-12-25 |
| Status | **Frozen** with SRS v1.0 (2026-12-04). Changes only through the change log at the end |
| Related | [SRS v1.0](srs.md) · [Proposal Section 7.2](../00-proposal/graduation-proposal.md) · [API reference](../03-as-is/api-reference.md) · [Architecture §4.3](../04-design/architecture.md) |

The agent may call **only** the tools in this catalog (FR-07). Every tool is read-only, takes typed parameters, and runs with the asking user's company, branch and roles (FR-09, FR-11). Parameters such as `company`, `branch` or `user` are never accepted from the LLM.

Two kinds of tools:

- **Report tools** wrap an existing endpoint's logic unchanged.
- **Helper tools** are new, small, parameterized ORM aggregations, needed because list endpoints are not paginated and return raw rows (SRS A-2). Helpers reuse `scope_queryset_to_user_branch` and `has_company_wide_access` and count **posted** documents only.

## Summary

| # | Tool | Kind | Backing | Permission (beyond AIUser) | Default viz |
| --- | --- | --- | --- | --- | --- |
| 1 | `lookup_entity` | Helper | Products, partners, warehouses, accounts (company-scoped search) | View action of the kind asked for: products, partners, warehouses or accounts | — (used for resolution) |
| 2 | `dashboard_summary` | Report | `GET /api/dashboard/summary/` | `dashboard.summary.view` | KPI cards |
| 3 | `sales_summary` | Helper | Posted sales invoices and lines | `sales.invoice.view` | Bar / line / KPI |
| 4 | `purchases_summary` | Helper | Posted purchase invoices and lines | `purchases.invoice.view` | Bar / line / KPI |
| 5 | `open_receivables` | Helper | Posted sales invoices minus allocated inbound payments, as of a date | `sales.invoice.view` | Bar + table |
| 6 | `open_payables` | Helper | Posted purchase invoices minus allocated outbound payments, as of a date | `purchases.invoice.view` | Bar + table |
| 7 | `payments_summary` | Helper | Posted payments | `accounting.payment.view` | Bar / KPI |
| 8 | `warehouse_balances` | Report | `GET /api/inventory/reports/warehouse-balances/` | `inventory.stock_balance.view` | Table / bar |
| 9 | `product_movements` | Report | `GET /api/inventory/reports/product-movements/` | `inventory.stock_transaction.view` | Line / table |
| 10 | `income_statement` | Report | `GET /api/accounting/reports/income-statement/` | `accounting.reports.view` | KPI + bar |
| 11 | `balance_sheet` | Report | `GET /api/accounting/reports/balance-sheet/` | `accounting.reports.view` | Table / bar |
| 12 | `trial_balance` | Report | `GET /api/accounting/reports/trial-balance/` | `accounting.reports.view` | Table |
| 13 | `general_ledger` | Report | `GET /api/accounting/reports/general-ledger/` | `accounting.reports.view` | Table |

A permission is an action of `ROLE_ACTIONS` in `apps/users/roles.py`: a user can ask for the figures whose list they can open, and for no others. All results are limited to the user's branch unless the user sees the whole company.

## Common parameter rules

| Parameter | Type | Rule |
| --- | --- | --- |
| `start_date`, `end_date` | date `YYYY-MM-DD` | What the tool receives. The model writes one parameter, `period`: a word (`last_month`), `last_n_days`, a named month or two dates; the server turns it into dates (OI-20). A period that is still running ends today. Required unless stated: without one the user is asked |
| `as_of` | date | The last day of a period written by the model, never later than today. Default today |
| Rows | — | At most 200 per call, with `row_count` (OI-22). Totals are worked out before the cut |
| `*_id` | `EntityRef` | A UUID **or** `{ "name": "..." }`; must resolve to exactly one entity in the user's company (see *Entity references*) |
| `top_n` | integer | 1–50, default 10 |
| `group_by` | enum | Only the values listed for the tool |
| Ranking | — | Rows ranked by value descending; ties broken by code ascending (customer, supplier or product code), so results do not depend on database order |

All amounts are returned as decimal strings in the company currency.

### Entity references (`EntityRef`)

Every entity parameter (`customer_id`, `supplier_id`, `product_id`, `warehouse_id`, `account_id`, `partner_id`) accepts either a UUID or `{ "name": "..." }`. The validator resolves a name with the same company-scoped matching as `lookup_entity` (rules below), run as that helper tool (read-only, 10 s timeout):

- exactly one match → the UUID is used and shown in the provenance panel;
- zero matches, or several matches in the deciding tier → clarification with up to 10 candidates (FR-15).

`lookup_entity` stays available for direct questions such as "do we have a customer called X?". Decided 2026-12-04 (architecture §4.3).

---

## 1. `lookup_entity`

Resolve a name to IDs (FR-05).

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `entity_type` | enum | yes | `product`, `customer`, `supplier`, `warehouse`, `account` |
| `query` | string | yes | 1–100 characters; matches name, code or SKU (case-insensitive) |

Output: up to 10 matches `{id, code, name, is_active}`. The existing list endpoints search by name only; this helper also matches code and SKU.

**Matching rules** (shared with `EntityRef`):

1. **Normalize** the query and the names: Unicode case-fold, trim, collapse spaces; Arabic: remove diacritics and tatweel, unify أ إ آ → ا, ة → ه, ى → ي; Arabic-Indic digits → Latin digits.
2. **Tiers**, in order: (1) exact code or SKU; (2) exact normalized name; (3) normalized substring of the name, code or SKU.
3. The **first tier with any match decides**: one match → resolved; several → clarification with those candidates. A query that equals one name exactly therefore resolves even when other names contain it.
4. Scope: the user's company only. Customers = `partner_type` customer or both; suppliers = supplier or both. Inactive entities are included (historical questions) and flagged with `is_active`.
5. Order of candidates: tier, then name, then code.

## 2. `dashboard_summary`

No parameters. Output: `total_sales`, `total_purchases`, `inventory_items`, `inventory_quantity`, `customers_receivable`, `suppliers_payable`, `low_stock_products` (all-time, posted documents, user scope). Note: receivable and payable here are posted invoices minus **all** posted payments, including unallocated ones, so they can differ from `open_receivables` / `open_payables`; total purchases include shipping and clearance (SRS A-6).

Example: "How are we doing overall?" / "الوضع العام إيه؟"

## 3. `sales_summary`

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `start_date`, `end_date` | date | yes | — |
| `metric` | enum | no | `revenue` (default, sum of `line_total`), `quantity`, `invoice_count` |
| `group_by` | enum | no | `none` (default), `month`, `customer`, `product`, `category`, `branch` |
| `customer_id`, `product_id` | `EntityRef` | no | Filter |
| `top_n` | integer | no | Applies when grouped by customer or product |

Output: `{metric, group_by, rows: [{key, label, value}], total}`. `branch` grouping returns only the user's branch for branch-scoped users. `category` groups by the product's **top-level** category; products without a category are grouped under `uncategorized`.

Examples: "Top 5 customers by sales last quarter", "مبيعات كل شهر السنة دي".

Limitation: no cost per line, so no profit per product or customer (SRS A-3).

## 4. `purchases_summary`

Same as `sales_summary`, with `supplier_id` instead of `customer_id` and `group_by` values `none`, `month`, `supplier`, `product`, `category`, `branch`. `revenue` is named `amount` (sum of purchase `line_total`; shipping and clearance are excluded from line totals, unlike the dashboard's `total_purchases`, SRS A-6).

## 5. `open_receivables`

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `as_of` | date | no | Default today (`ANALYTICS_FIXED_TODAY` in evaluation and demo settings); invoices dated on or before |
| `customer_id` | `EntityRef` | no | Filter |
| `top_n` | integer | no | Default 10 |

Output: per customer `{customer, invoice_count, amount_due, oldest_invoice_date}`, plus total.

**Amount due as of a date** (decided 2026-12-04): for each posted sales invoice dated on or before `as_of`, `amount_due = total_amount − paid_as_of`, where `paid_as_of` is the sum of the invoice's active (not deleted) payment allocations whose payment is posted and dated on or before `as_of`. Invoices with `amount_due > 0` are listed. When `as_of` is today this equals `total_amount − amount_paid`. Known limit: document status is the current one, so an invoice or payment cancelled after `as_of` is treated as never posted.

This is not the same measure as the dashboard's `customers_receivable` (posted sales minus **all** posted inbound payments, including unallocated ones; SRS A-6).

Example: "Who owes us the most?" / "مين أكتر عميل عليه فلوس؟"

## 6. `open_payables`

Mirror of `open_receivables` for posted purchase invoices and outbound payments, per supplier, with the same `as_of` rule.

## 7. `payments_summary`

| Parameter | Type | Required | Values |
| --- | --- | --- | --- |
| `start_date`, `end_date` | date | yes | — |
| `payment_type` | enum | no | `inbound`, `outbound` |
| `group_by` | enum | no | `none`, `month`, `method`, `partner` |
| `partner_id` | `EntityRef` | no | Filter |
| `top_n` | integer | no | Applies when grouped by partner |

Output: per row `amount` and `count`, plus the total. Without `payment_type`, money in and money out are separate figures with their difference; they are never added together.

## 8. `warehouse_balances`

Parameters: `warehouse_id`, `product_id` (`EntityRef`, optional), `low_stock` (boolean, optional). Output rows: warehouse, product, `quantity`, `reorder_point`, `is_low_stock`, `average_cost`, `estimated_value`. The reorder point is the one stored **per product and warehouse** (`StockBalance.reorder_point`), and low stock means `quantity <= reorder_point`; `Product.reorder_point` is not used.

Example: "Which products are below reorder point?" / "إيه المنتجات اللي قربت تخلص؟"

## 9. `product_movements`

Parameters: `start_date`, `end_date` (required), `product_id`, `warehouse_id`, `transaction_type` (`IN`, `OUT`, `TRANSFER`, optional). Output rows: date, document number, type, warehouse, `quantity_in`, `quantity_out`, `unit_cost`.

## 10. `income_statement`

Parameters: `start_date`, `end_date` (required, OI-24). Output: income and expense sections with account balances, totals, `net_profit` (negative = loss).

Example: "What was net profit last month?" / "صافي الربح الشهر اللي فات كام؟"

## 11. `balance_sheet`

Parameter: `as_of`. Output: assets, liabilities, equity (with the profit so far as a line of its own); a note when the sides differ.

## 12. `trial_balance`

Parameters: `start_date`, `end_date` (optional: everything up to today). Output: sections by account type with debit/credit totals and balances, `totals.is_balanced`.

## 13. `general_ledger`

Parameters: `start_date`, `end_date`, `account_id` (optional), `partner_id` (optional). Output: lines with date, entry number, account, partner, debit, credit, running balance. It needs an account or a partner, or a range of 31 days or less; otherwise the user is asked to choose.

---

## Not available (answer with FR-17)

| Question type | Why |
| --- | --- |
| Profit or margin per product / customer | Sales lines store no cost (SRS A-3) |
| Anything that changes data | Read-only agent (C-2) |
| Forecasts and anomalies | Stretch goals FR-40 / FR-41, only after the Week 11 gate |
| Data from uploaded documents | Document RAG is a separate, existing feature |

---

## Change log

| Version | Date | Changes |
| --- | --- | --- |
| 0.1 | 2026-12-01 | First draft |
| 0.2 | 2026-12-04 | Frozen with SRS v1.0. `EntityRef` for every entity parameter; exact matching rules for `lookup_entity`; ranking tie-break by code; `group_by=category` in `sales_summary` and `purchases_summary`; `as_of` semantics of `open_receivables` / `open_payables` from allocations; notes on the two receivable and purchase measures (SRS A-6) |
| 0.3 | 2026-12-25 | As built. Permissions are the view actions of the ERP roles instead of "any company user"; `period` and `as_of` (OI-20); at most 200 rows (OI-22); a period is required in `income_statement` and `product_movements` (OI-24); `partner_id` and `top_n` in `payments_summary` |
