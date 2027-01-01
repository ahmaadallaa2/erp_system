# Wethaq ERP — Backend API Reference

Reference for the React frontend. Generated from the backend's OpenAPI schema
(`python manage.py spectacular`) and checked against the view, serializer and
permission code. The interactive version is at `/api/docs/` (Swagger) and
`/api/redoc/` — public when `DEBUG=True`, staff-only (`is_staff`) in production.

## Contents

- [Conventions](#conventions)
- [Roles and permissions](#roles-and-permissions)
- [Auth and Users](#auth-and-users)
- [Core (Dashboard)](#core-dashboard)
- [Partners](#partners)
- [Inventory](#inventory)
- [Sales](#sales)
- [Purchases](#purchases)
  - [Purchase decisions](#purchase-decisions)
- [Accounting](#accounting)
- [AI Assistant](#ai-assistant)
- [Analytics (Ask Wethaq)](#analytics-ask-wethaq)
- [System administration](#system-administration)
- [System endpoints](#system-endpoints)

---

## Conventions

| Topic | Rule |
| --- | --- |
| Base URL | Set `VITE_API_BASE_URL` (see `frontend/.env.example`). Default locally is `http://127.0.0.1:9000/api` (`src/lib/api/axios.ts`). All paths below are relative to that root and end with `/`. |
| Auth header | `Authorization: Bearer <access>` on every endpoint except login and refresh. |
| Tokens | Access token lives 60 minutes, refresh token 7 days. The Axios client refreshes once on `401` via `POST /auth/refresh/` and retries the request; failed refresh clears the session and sends the user to `/login`. Login and refresh are rate limited per IP (default `10/minute`, HTTP 429). |
| Content type | `application/json`, except AI document upload (`multipart/form-data`). |
| IDs | Every primary key and foreign key is a UUID string. |
| Money / quantities | Decimal values are sent and returned as **strings**, e.g. `"1250.00"`. Send strings (or numbers) and never do float math on them. |
| Dates | `date` = `YYYY-MM-DD`; `date-time` = ISO 8601 with timezone (UTC). |
| Lists | A plain JSON array with every record, unless `page` or `page_size` is sent: then `{"count", "next", "previous", "results"}` with 25 rows (`page_size` up to 100). **Always send `page` for sales and purchase invoices, stock transactions and payments**: the full lists reach 12 MB. Partners and products accept it too. A page past the end returns `404`. The journal entry list always answers in pages. |
| Search and ordering | `search` ignores case and matches Arabic letter variants (`أ` and `ا`, `ة` and `ه`) and Arabic digits on invoices, stock transactions and journal entries. `ordering=date` is ascending and `ordering=-date` descending; an unknown name returns `400`. |
| Company scoping | Every query is limited to the signed-in user's company; objects of other companies return 404. Users without a company get 403 on business endpoints. |
| Branch scoping | Users with company-wide access (superuser, `system_admin`/`company_admin` user types, or the CompanyAdmin, AccountingManager, Auditor roles) see all branches. Everyone else only sees documents of their own branch. Documents are created in the user's branch. |
| Read-only fields | Fields marked *(read-only)* below are returned but ignored if sent. |

### Document lifecycle

Sales invoices, purchase invoices, payments and stock transactions share one lifecycle:

`draft` → **post** → `posted` → **cancel** → `cancelled`

- Only `draft` documents can be edited or deleted, and only draft documents accept new line items.
- Posting creates the stock movements and/or journal entry and is irreversible; cancelling a posted document creates reversing entries.
- Two requests for one document at the same moment run one after the other ([ADR-0023](../adr/0023-locks-of-documents.md)). The second one sees what the first one did: a second post or cancel, and a change of a draft that was just posted, answer `400`.
- Deletes of master data and documents are soft deletes (the record is hidden, not removed).

### Errors

| Status | Body |
| --- | --- |
| 400 Validation | `{"field_name": ["message", ...]}` or `{"non_field_errors": ["message"]}`. Business-rule errors from services use the same shape (often `non_field_errors` or a `detail` string). |
| 401 | `{"detail": "Authentication credentials were not provided."}` or an invalid/expired token message. Refresh the token and retry once; on failure send the user to login. |
| 403 | `{"detail": "..."}` — missing role, wrong branch, or no company. |
| 404 | `{"detail": "No ... matches the given query."}` — also returned for other companies' objects. |
| 429 | `{"detail": "Request was throttled. Expected available in N seconds."}` (login / refresh). |

---

## Roles and permissions

Users have one `user_type` and any number of ERP **roles** (Django groups).

| `user_type` | Meaning |
| --- | --- |
| `system_admin` | Platform administrator. Same as a superuser for the API: all companies, all actions. |
| `company_admin` | Administrator of one company. Always gets the CompanyAdmin role. |
| `branch_manager` | Manager of one branch. Always gets the BranchManager role. |
| `employee` | Regular user; access comes from roles. |

Roles: `CompanyAdmin`, `BranchManager`, `SalesUser`, `SalesManager`, `PurchaseUser`, `PurchaseManager`, `InventoryUser`, `InventoryManager`, `Accountant`, `AccountingManager`, `Auditor`, `AIUser`, `AIAdmin`.

**Base rule:** every read and write needs a role, within the user's company and branch. A user without a role can only read units, branches, the own profile and an empty dashboard. Superusers and the `system_admin` / `company_admin` user types pass every role check, except that a company admin cannot delete units.

**Read**

| Records | Allowed roles |
| --- | --- |
| Everything below | CompanyAdmin, BranchManager, Auditor |
| Partners | sales, purchase and accounting roles |
| Products, categories, warehouses, stock balances | sales, purchase and inventory roles |
| Company details | CompanyAdmin and Auditor only |
| Stock transactions and movements | inventory roles |
| Sales invoices | sales and accounting roles |
| Purchase invoices | purchase and accounting roles |
| Payments, accounts, journal entries | accounting roles |

Sales roles are SalesUser and SalesManager, and so on; accounting roles are Accountant and AccountingManager. AIUser and AIAdmin read no business records by themselves.

**Create and edit**

| Records | Allowed roles |
| --- | --- |
| Partners | CompanyAdmin, BranchManager, SalesUser, SalesManager, PurchaseUser, PurchaseManager |
| Products, categories, units, warehouses | CompanyAdmin, InventoryManager (warehouses: own branch only) |
| Branches | CompanyAdmin |
| Stock transactions and their lines | CompanyAdmin, BranchManager, InventoryUser, InventoryManager |
| Sales invoices and their lines | CompanyAdmin, BranchManager, SalesUser, SalesManager |
| Purchase invoices and their lines | CompanyAdmin, BranchManager, PurchaseUser, PurchaseManager |
| Payments | CompanyAdmin, Accountant, AccountingManager |

**Delete**

- Drafts of invoices, stock transactions and payments: the roles that can edit them.
- Partners, products, categories and warehouses: CompanyAdmin.
- Units: system administrators only, because all companies share them.

The rules come from `ROLE_MODEL_PERMISSIONS` in `users/roles.py`. Login returns them as `permissions`, for example `sales.invoice.view`, `sales.invoice.create`, `partners.partner.edit`, `inventory.product.delete`.

**Actions**

| Action | Endpoint | Allowed roles |
| --- | --- | --- |
| Post sales invoice | `POST /api/sales/invoices/{id}/post/` | CompanyAdmin, SalesManager |
| Cancel sales invoice | `POST /api/sales/invoices/{id}/cancel/` | CompanyAdmin, SalesManager, AccountingManager |
| Post purchase invoice | `POST /api/purchases/invoices/{id}/post/` | CompanyAdmin, PurchaseManager |
| Cancel purchase invoice | `POST /api/purchases/invoices/{id}/cancel/` | CompanyAdmin, PurchaseManager, AccountingManager |
| Post stock transaction | `POST /api/inventory/stock-transactions/{id}/post/` | CompanyAdmin, InventoryManager |
| Cancel a posted stock transaction | `POST /api/inventory/stock-transactions/{id}/cancel/` | CompanyAdmin, InventoryManager |
| Begin, write or delete a stock count | `/api/inventory/stock-counts/` | CompanyAdmin, InventoryUser, InventoryManager |
| Post a stock count | `POST /api/inventory/stock-counts/{id}/post/` | CompanyAdmin, InventoryManager |
| Ask for a transfer | `POST /api/inventory/transfer-requests/` | CompanyAdmin, BranchManager, SalesUser, SalesManager, InventoryUser, InventoryManager |
| Approve or reject a transfer request | `POST /api/inventory/transfer-requests/{id}/approve/`, `/reject/` | The keeper of the source warehouse, whatever their role; CompanyAdmin; InventoryManager with access to its branch. Never the user who asked |
| Write, change or delete a draft manual entry | `/api/accounting/journal-entries/` | CompanyAdmin, Accountant, AccountingManager |
| Post or reverse a manual entry | `POST /api/accounting/journal-entries/{id}/post/`, `/reverse/` | CompanyAdmin, AccountingManager |
| Write, change or delete a draft expense | `/api/accounting/expenses/` | CompanyAdmin, BranchManager, Accountant, AccountingManager |
| Post an expense | `POST /api/accounting/expenses/{id}/post/` | CompanyAdmin, Accountant, AccountingManager |
| Cancel an expense | `POST /api/accounting/expenses/{id}/cancel/` | CompanyAdmin, AccountingManager |
| Add or change an account | `POST`, `PATCH /api/accounting/accounts/` | CompanyAdmin, AccountingManager |
| Close the books up to a day | `POST /api/accounting/closing/` | CompanyAdmin, AccountingManager; opening again: CompanyAdmin |
| Write a quotation or a purchase order | `/api/orders/` | Quotations: CompanyAdmin, SalesUser, SalesManager. Purchase orders: CompanyAdmin, PurchaseUser, PurchaseManager |
| Send, approve, close or take back to draft | `POST /api/orders/{id}/open/`, `/close/`, `/draft/` | Quotations: whoever writes them. Purchase orders: CompanyAdmin, PurchaseManager |
| Write a return | `/api/returns/` | Sales: CompanyAdmin, SalesUser, SalesManager. Purchases: CompanyAdmin, PurchaseUser, PurchaseManager |
| Post a return | `POST /api/returns/{id}/post/` | Sales: CompanyAdmin, SalesManager. Purchases: CompanyAdmin, PurchaseManager |
| Link the company to ZATCA | `/api/zatca/unit/` | CompanyAdmin |
| Read e-invoices | `GET /api/zatca/documents/` | CompanyAdmin, SalesManager, Accountant, AccountingManager, Auditor |
| Send e-invoices | `POST /api/zatca/documents/{id}/send/`, `/send-waiting/` | CompanyAdmin, SalesManager, Accountant, AccountingManager |
| Read a statement and the ages of debts | `GET /api/partners/partners/{id}/statement/`, `GET /api/partners/ageing/` | CompanyAdmin, BranchManager, sales, purchase and accounting roles, Auditor |
| Read sales reps | `GET /api/sales/reps/` | CompanyAdmin, BranchManager, sales and accounting roles, Auditor |
| Write sales reps and targets | `/api/sales/reps/`, `/api/sales/targets/` | CompanyAdmin, SalesManager |
| Read price levels, prices and their history | `GET /api/sales/price-levels/`, `/product-prices/`, `/customer-prices/`, `/price-changes/` | CompanyAdmin, BranchManager, SalesUser, SalesManager, InventoryManager, Accountant, AccountingManager, Auditor |
| Write them, and change many prices | the same addresses | CompanyAdmin, SalesManager |
| Give another price than the suggested one when `lock_prices` is on, and a price level to a customer (`sales.price.edit`) | sales invoices, quotations, partners | CompanyAdmin, BranchManager, SalesManager |
| Sell under `minimum_price` (`sales.price.below_minimum`) | sales invoices, quotations | CompanyAdmin, SalesManager |
| Read targets | `GET /api/sales/targets/` | CompanyAdmin, BranchManager, SalesManager, AccountingManager, Auditor |
| Read collections by rep, and the profit of sales | `GET /api/sales/collections/`, `/api/sales/profit/` | CompanyAdmin, BranchManager, SalesManager, Accountant, AccountingManager, Auditor |
| See what goods cost (`inventory.cost.view`) | `cost_price`, `average_cost`, `estimated_value` and the value of the stock | Every role that reads products, except SalesUser: they get `null` |
| Change a customer's credit limit | `PATCH /api/partners/partners/{id}/` | CompanyAdmin, SalesManager |
| Post payment | `POST /api/accounting/payments/{id}/post/` | CompanyAdmin, Accountant, AccountingManager |
| Cancel payment | `POST /api/accounting/payments/{id}/cancel/` | CompanyAdmin, AccountingManager |
| Allocate payment | `POST /api/accounting/payments/{id}/allocate/` | CompanyAdmin, Accountant, AccountingManager |
| Accounting reports | `GET /api/accounting/reports/*` | CompanyAdmin, Accountant, AccountingManager, Auditor |
| User administration (`users.user.manage` in `permissions`) | `/api/auth/users/` | `system_admin` / superuser (all users) or company admin (`company_admin` type or CompanyAdmin role; own company only) |

Hide or disable buttons in the UI based on these rules, but always handle a 403 from the API.

---

## Auth and Users

### `POST /api/auth/login/`

Authenticate with email and password. **Public**, rate limited.

Request:

```json
{ "email": "user@example.com", "password": "secret" }
```

Response `200`:

```json
{
  "refresh": "<jwt>",
  "access": "<jwt>",
  "user": {
    "id": "uuid", "email": "user@example.com", "full_name": "Ahmed Ali",
    "phone": null, "job_title": null, "user_type": "employee",
    "company_id": "uuid | null", "branch_id": "uuid | null",
    "company_wide": false, "roles": ["AIUser", "SalesManager"],
    "permissions": ["partners.partner.create", "sales.invoice.create", "sales.invoice.post", "..."]
  }
}
```

- `company_wide`: the user sees every branch of the company, even when a branch is assigned (an Auditor, for example).
- `permissions`: the protected actions (`ROLE_ACTIONS` in `users/roles.py`) this user may perform. They are for showing or hiding controls; every endpoint checks again.
- A user without a company gets `company_wide: false` and no permissions, a superuser included.

The access token also carries `email`, `company_id` and `branch_id` claims. Wrong credentials or an inactive user return `401`.

### `POST /api/auth/refresh/`

Exchange a refresh token for a new access token. **Public**, rate limited.

Request `{ "refresh": "<jwt>" }` → Response `200` `{ "access": "<jwt>" }`. A deleted or deactivated user gets `401`.

### `GET /api/auth/me/`

Current user profile: `id`, `email`, `full_name`, `phone`, `job_title`, `user_type`, `company_id`, `branch_id`, `company_wide`, `roles`, `permissions` (as in login). Any authenticated user.

### `PATCH /api/auth/me/`

Users change their own `full_name` and `phone`; every other field is ignored. Response as `GET`.

### `POST /api/auth/me/password/`

Body `{"current_password": "...", "new_password": "..."}`. Response `200` `{"access", "refresh"}`; `400` names the field that is wrong. Rate limited like login. Every token that was issued before stops working, so the client goes on with the new ones.

### `POST /api/auth/password/forgot/`

**Public**. Body `{"email", "lang": "ar | en"}`. Response `204` whether or not there is such a user; the message has the link `${FRONTEND_URL}/reset-password#uid.token`. `503`: this server has no e-mail settings. `429`: more than 3 messages an hour to one address, or too many attempts. Design: [ADR-0017](../adr/0017-activity-notifications-and-passwords.md).

### `POST /api/auth/password/reset/`

**Public**. Body `{"uid", "token", "new_password"}`. Response `204`. `400` with `new_password`: the password is too weak, and the link still works. Any other `400`: the link was used, or is older than one hour.

### `GET /api/auth/context/`

Current user plus names for the header/sidebar. Any authenticated user.

```json
{
  "user": { "...same as /me/..." },
  "company": { "id": "uuid", "name": "Wethaq Co." },
  "branch": { "id": "uuid", "name": "Main Branch" }
}
```

`company` and `branch` are `null` when not assigned.

### User administration — `/api/auth/users/`

**Permission:** system admins (`system_admin` user type or superuser) manage every user. Company admins (`company_admin` user type or CompanyAdmin role) manage users of their own company only; superusers and system admins are invisible to them (404). Everyone else gets 403.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/auth/users/` | List users (inactive users included). |
| POST | `/api/auth/users/` | Create a user. |
| GET | `/api/auth/users/{id}/` | Retrieve a user. |
| PUT / PATCH | `/api/auth/users/{id}/` | Update a user. |
| DELETE | `/api/auth/users/{id}/` | **Deactivate** (sets `is_active=false`, returns `204`). Users are never hard-deleted. |

List query parameters: `search` (email or full name), `user_type` (`system_admin`, `company_admin`, `branch_manager`, `employee`), `company` (UUID), `branch` (UUID), `is_active` (`true`/`false`).

User object:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | uuid | read-only |
| `email` | string | required, unique (case-insensitive) |
| `full_name`, `phone`, `job_title` | string | optional |
| `user_type` | enum | `system_admin`, `company_admin`, `branch_manager`, `employee` |
| `company` | uuid \| null | company admins: always their own company (ignored/forced on create, error if changed) |
| `company_name` | string | read-only |
| `branch` | uuid \| null | must belong to `company` |
| `branch_name` | string | read-only |
| `roles` | string[] | ERP roles. Sending it **replaces** the user's roles; the default role of the `user_type` is always kept. |
| `is_active` | boolean | `PATCH {"is_active": true}` reactivates a user |
| `password` | string | **write-only**. Required on create; on update sets a new password. Checked against Django's password validators and stored hashed. |
| `date_joined`, `last_login` | date-time | read-only |

Create example:

```json
{
  "email": "sara@example.com",
  "full_name": "Sara Hassan",
  "user_type": "employee",
  "branch": "uuid",
  "roles": ["SalesUser", "SalesManager"],
  "password": "a-strong-password"
}
```

Validation errors (`400`): duplicate email; missing password on create; weak password (`{"password": [...]}`); branch outside the company; a company admin assigning `system_admin` (`{"user_type": ...}`) or another company (`{"company": ...}`); deactivating your own account (`{"is_active": ...}`).

---

## Core (Dashboard)

### `GET /api/dashboard/`

The dashboard of the signed-in user: one section per area the user's roles can read, `null` for the others. Company and branch scope as everywhere. Any company user.

| Section | Needs | Fields |
| --- | --- | --- |
| `sales`, `purchases` | `sales.invoice.view`, `purchases.invoice.view` | `posted_total` (all time), `month_total`, `unpaid_count`, `unpaid_total` (posted invoices minus what was allocated to them), `draft_count`, `latest_drafts` (5), `latest` (10, any status) |
| `inventory` | `inventory.stock_balance.view` | `items` (products), `low_stock_count` (balances at or under the reorder point, zero included), `out_of_stock_count` |
| `stock_transactions` | `inventory.stock_transaction.view` | `draft_count` |
| `payments` | `accounting.payment.view` | `draft_count`, `month_inbound`, `month_outbound`, `customers_receivable`, `suppliers_payable` (as in the summary below) |

`as_of` is today's date on the server, or `ANALYTICS_FIXED_TODAY` when it is set; month figures run from the first day of that month to `as_of`. Invoice row: `id`, `number`, `date`, `partner_name`, `status`, `total_amount`.

### `GET /api/dashboard/summary/`

All-time totals of posted documents in the user's company and branch scope. **Roles:** CompanyAdmin, BranchManager, Auditor.

```json
{
  "total_sales": "0.00",
  "total_purchases": "0.00",
  "inventory_items": 0,
  "inventory_quantity": "0.00",
  "customers_receivable": "0.00",
  "suppliers_payable": "0.00",
  "low_stock_products": 0
}
```

`customers_receivable` / `suppliers_payable` are posted invoices minus posted payments (an approximation, not a ledger balance).

### `GET /api/dashboard/<view>/`

The figures behind the charts of the dashboard. Read-only; the server works out every total, share, average and change, so a page only prints them.

| View | Needs | Content |
| --- | --- | --- |
| `overview/` | any company user | `sales`, `purchases` (`total`, `count`, `average`, `unpaid`, `monthly`), `profit` (`net_profit`, `monthly`), `cash` (`money_in`, `money_out`, `net`, `monthly`), `inventory` (`value`, `null` without `inventory.cost.view`; `items`, `low_stock_count`). A part is `null` without its permission: `sales.invoice.view`, `purchases.invoice.view`, `accounting.reports.view`, `accounting.payment.view`, `inventory.stock_balance.view` |
| `sales/` | `sales.invoice.view` | `revenue`, `invoice_count`, `average_invoice`, `unpaid`, `monthly` (with `year_earlier`), `top_customers`, `top_products`, `categories` (top level), `branches` |
| `purchases/` | `purchases.invoice.view` | `total`, `invoice_count`, `average_invoice`, `unpaid`, `monthly`, `shipping`, `clearance`, `top_suppliers`, `top_products` |
| `inventory/` | `inventory.stock_balance.view` | `value`, `items`, `warehouses`, `categories`, `low_stock`; `monthly` (`quantity_in`, `quantity_out`) also needs `inventory.stock_transaction.view`; `not_sold` needs that or `sales.invoice.view`. Both are `null` otherwise. Without `inventory.cost.view` every value is `null` and the rows are in the order of the quantity |
| `finance/` | `accounting.reports.view` | `profit` (`revenue`, `cost_of_goods`, `expenses`, `net_profit`, `monthly`), `cash`, `receivables` and `payables` (`total`, `unallocated_payments`, `ages`), each `null` without the permission of its documents |
| `days/?measure=sales\|purchases` | the `view` permission of that kind of invoice | `days`: every day of the period (`date`, `total`, `count`), days without an invoice too. `total`, `active_days` (days with an invoice), `average` over those days, and `best`, `null` when nothing was posted. At most 400 days |

**Parameters**

| Name | Meaning |
| --- | --- |
| `start_date`, `end_date` | Default: the last 12 calendar months, the current one included, up to today. At most 60 months. `400` for a wrong period |
| `branch` | One branch the user may see. It only narrows the user's own scope; any other branch, known or not, returns `403` |

A user without company-wide access works in their own branch, and gets `403` when they have none, as in the reports.

**Common fields:** `as_of` (today on the server), `start_date`, `end_date`, `previous_start_date`, `previous_end_date`, `branch` (`null` for the whole company) and `notes`.

**Rules**

- Posted documents only, without deleted ones. Sales are counted by `date`, purchases by `invoice_date`.
- A figure is `{"value", "previous", "change_percent"}`. `previous` is the period of the same length that ends the day before `start_date`, and `null` when it has no documents. `change_percent` (one decimal) is also `null` when the previous value is zero or negative.
- `monthly` has a row for every month the period touches: `month`, `start_date`, `end_date`, `partial` and the values, `"0.00"` without documents. `partial` marks a month that the period does not cover completely or that is not over yet.
- `year_earlier` covers the same days a year earlier, so an unfinished month is compared with the same part of the other one. It is `null` before the first posted invoice.
- Ranked lists have at most 10 rows with a `share` (percent) of the whole, not of the ten. Product shares are of the invoice lines; shipping and clearance belong to an invoice, not to a product.
- `unpaid`, `receivables` and `payables` are of today, on all posted invoices. The summary below also takes off payments that are not matched with an invoice; the difference is `unallocated_payments`.
- Stock is of today, valued at the average cost and rounded per balance. Moving stock between warehouses counts as in or out only when it crosses the branch asked for.
- `not_sold`: products in stock without a posted sale in the last 90 days, `count` and `value` of all of them and the 10 of most value.
- `profit` is built from the same journal rows as the [income statement](#accounting) and equals it for the same dates. `cost_of_goods` is account 5001.

**Notes** are codes of limits that a page must show:

| Code | Meaning |
| --- | --- |
| `no_product_profit` | The profit of each product is not here: `GET /api/sales/profit/?by=product` has it |
| `age_not_overdue` | Invoices have no due date: `ages` (`0_30`, `31_60`, `61_90`, `over_90`) are days since the invoice date, never "overdue" |
| `company_expenses_excluded` | Expenses booked on the company, without a branch, are missing from the profit of a branch |
| `ledger_dates` | Profit follows the ledger: a cancellation counts on the day it was made, so it can differ from the sales view |
| `stock_now` | Stock is of today, whatever the period: values of earlier days are not kept |
| `mixed_units` | Quantities add up different units of measure |
| `no_reorder_points` | No product has a reorder point, so only products at zero are listed |

### `GET /api/branches/`

Branches the user can work in: every branch of the company for a company-wide user, otherwise the user's own. Any company user.

| Method | Path | Description |
| --- | --- | --- |
| GET / POST | `/api/branches/` | List / create. **Create:** CompanyAdmin. |
| GET / PUT / PATCH | `/api/branches/{id}/` | Retrieve / update. **Update:** CompanyAdmin. |

Fields: `name` (required), `address`, `phone`, `is_active`. Read-only: `id`, `code` (generated: `BR-`). There is no delete: `is_active: false` closes a branch, and new invoices and payments can no longer use it.

### `GET`, `PATCH /api/company/`

The signed-in user's own company: `id`, `name`, `tax_number`, `commercial_record`, `email`, `phone`, `website`, `address`. **Read:** CompanyAdmin, Auditor. **Update:** CompanyAdmin changes `email`, `phone`, `website` and `address`; changing `name`, `tax_number` or `commercial_record` needs a system administrator (`403`, see [System administration](#system-administration)). The logo: `PUT /api/company/logo/`.

`enforce_credit_limit` (default `false`): a sales invoice that takes a customer over their `credit_limit` cannot be posted. The answer is 400 with the limit, what the customer owes in the whole company, and the total of the invoice. A limit of 0 is no limit.

---

## Partners

Customers and suppliers. See [roles](#roles-and-permissions).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/partners/partners/` | List partners. Query: `partner_type` (`customer`, `supplier`, `both`), `search` (name, code, phone or mobile), `is_active`. |
| POST | `/api/partners/partners/` | Create a partner. |
| GET | `/api/partners/partners/{id}/` | Retrieve. |
| PUT / PATCH | `/api/partners/partners/{id}/` | Update. |
| DELETE | `/api/partners/partners/{id}/` | Soft delete. |
| GET | `/api/partners/partners/customers/` | Partners usable as customers (`customer` or `both`). Use for sales dropdowns. |
| GET | `/api/partners/partners/suppliers/` | Partners usable as suppliers (`supplier` or `both`). Use for purchase dropdowns. |

Partner fields: `name` (required), `partner_type` (default `customer`), `phone`, `mobile`, `email`, `website`, `address`, `city`, `tax_number`, `commercial_record`, `credit_limit`, `initial_balance`, `is_active`, `notes`, `responsible` (user UUID). Read-only: `id`, `company`, `code` (generated: `CUST-`, `SUP-`, `PRT-`), `current_balance`, `created_at`, `updated_at`.

- `credit_limit` is changed by CompanyAdmin and SalesManager (`partners.credit.edit`). Others may send it back unchanged.
- `price_level` (or `null`): the prices new sales of the customer start with; read-only `price_level_name`. Changing it needs `sales.price.edit`.
- `sales_rep` (or `null`): the rep whom new documents of the customer start with; read-only `sales_rep_name`. A supplier has none.
- `payment_days` (or `null`): a new invoice of the partner that does not send `due_date` is due that many days after its date.

### Statement and ages

`GET /api/partners/partners/{id}/statement/?date_from=&date_to=` returns the posted entries of the partner, oldest first: `opening`, `debit`, `credit`, `closing` and `rows` (`date`, `reference`, `source`, `description`, `debit`, `credit`, `balance`). The balance has the sign of `current_balance`: what a customer owes, or what a supplier is owed. For a user of one branch it holds the entries of the branch only, without the opening balance of the company, and `branch_only` is true.

`GET /api/partners/ageing/?side=customer|supplier` returns the unpaid posted invoices by partner and by the days since they were due: `not_due`, `d30`, `d60`, `d90`, `older`, `total`, and `unallocated` (payments that no invoice has used yet), with `totals` and `as_of`. An invoice without a due date counts from its own date.

Both need `partners.statement.view`: every role that sells, buys, manages a branch, or works in accounting, and the auditor.

### Categories, delivery branches and what a customer bought

Requirements: [FEAT-006](../05-features/FEAT-006-details-and-stock-reports/requirements.md).

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST, PATCH, DELETE | `/api/partners/categories/` | `name` (once), `is_active`; `partner_count` is read only. One that partners have is closed, not deleted |
| GET, POST, PATCH, DELETE | `/api/partners/places/?partner=` | Where goods of a customer go: `partner`, `name` (once for a customer), `address`, `city`, `phone`, `is_active` |
| GET | `/api/partners/partners/{id}/bought/` | What a customer bought on posted invoices, without what came back: `last_price` (for `last_unit`, before the discount), `last_discount`, `last_date`, `last_invoice`, `quantity`, `total` (before VAT). Query: `search`, `ordering`, `page`. Needs `sales.invoice.view` |

A partner has `category`, `sales_stopped` and `sales_stopped_reason`, and the list takes `category` and `sales_stopped`. With `sales_stopped` on, a new invoice or quotation for the customer, sending or invoicing a quotation, and posting a draft answer `400` with the reason. Changing it needs `partners.credit.edit`.

---

## Inventory

### Master data

Reading and writing need a [role](#roles-and-permissions); units are readable by everyone. Units are shared across companies; products and warehouses are per company.

| Method | Path | Description |
| --- | --- | --- |
| GET / POST | `/api/inventory/units/` | List (query: `search`) / create units. |
| GET / PUT / PATCH / DELETE | `/api/inventory/units/{id}/` | Unit detail. |
| GET / POST | `/api/inventory/categories/` | List (query: `search`) / create categories. `DELETE` on one is refused with `400` while it has products or subcategories. |
| GET / POST | `/api/inventory/products/` | List (query: `category`, `product_type` = `storable`/`service`/`consumable`, `search` in name, SKU, barcode, part number and brand, `is_active`, `brand`, `size`, `color`, `origin_country`, `main_supplier`, `attribute=<id>:<value>`, `ids`: at most 100 with commas) / create products. |
| GET / PUT / PATCH / DELETE | `/api/inventory/products/{id}/` | Product detail. |
| GET | `/api/inventory/products/values/` | The values products have for each detail, to choose a filter from: `{detail: [{value, label}]}` |
| GET, POST, PATCH, DELETE | `/api/inventory/product-attributes/` | Details that the company adds to its products: `name` (once), `is_active`. Whoever may change products may change them |
| GET / POST | `/api/inventory/warehouses/` | List (query: `branch`, `warehouse_type` = `main`/`sub`, `search`) / create warehouses. |
| GET / PUT / PATCH / DELETE | `/api/inventory/warehouses/{id}/` | Warehouse detail. |

Key payloads:

- **Unit:** `name` (required), `short_name` (required), `is_active`.
- **Category:** `name` (required, unique under the same parent), `parent` (category UUID or null), `description`, `is_active`.
- **Product:** `name` (required), `unit` (required UUID), `category`, `barcode`, `product_type` (default `storable`), `description`, `cost_price`, `sale_price`, `reorder_point`, `income_account`, `expense_account`, `is_active`. Read-only: `id`, `company`, `sku` (generated). `average_cost` is recalculated automatically when inbound stock is posted. `cost_price` and `average_cost` are `null` for a user without `inventory.cost.view`. `minimum_price` (or `null`) is the lowest price for one unit of the product, after every discount. `units` has the other units; `search` finds their barcodes too.
- **Details of a product:** `part_number`, `brand`, `origin_country`, `size`, `color`, `main_supplier`, `maximum_stock` (or `null`) and `attributes`, `{id of the detail: value}`. An empty value takes a detail away, and one that is not sent stays.
- **Units of a product** — `/api/inventory/product-units/?product=`: `product`, `unit`, `factor` (how many of the product's own unit are in it, two decimals, at most 100,000), `barcode` (on one product or unit of the company), `sale_price` (`null`: the price of the product times the factor), `is_active`. Whoever may change the product may change them. A unit that is on a document is closed, not deleted.
- **Warehouse:** `name` (required), `branch` (required UUID; a branch user can only write warehouses of the own branch), `warehouse_type` (`main`/`sub`), `keeper` (user UUID), `address`, `is_active`. Read-only: `code`.

### Stock transactions

Manual stock documents (receipts, issues, transfers). See [roles](#roles-and-permissions).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/inventory/stock-transactions/` | List. Query: `status` (`draft`, `posted`, `cancelled`), `type` (`IN`, `OUT`, `TRANSFER`), `warehouse` (UUID, source or destination), `search` (code or reference), `ordering` (`number`, `date`), `page`, `page_size`. |
| POST | `/api/inventory/stock-transactions/` | Create a draft. |
| GET / PUT / PATCH / DELETE | `/api/inventory/stock-transactions/{id}/` | Detail; update and delete only while draft. |
| POST | `/api/inventory/stock-transactions/{id}/post/` | Post the draft: updates stock balances and weighted average cost (inbound lines with `unit_cost > 0`). Rejects insufficient available quantity. Empty body. Returns the transaction. |
| GET | `/api/inventory/stock-movements/` | List lines. Query: `transaction` (UUID). |
| POST | `/api/inventory/stock-movements/` | Add a line to a draft transaction. |
| GET / PUT / PATCH / DELETE | `/api/inventory/stock-movements/{id}/` | Line detail; only for draft transactions. |

- **Transaction payload:** `transaction_type` (required: `IN`, `OUT`, `TRANSFER`), `source_warehouse` (required), `destination_warehouse` (required for `TRANSFER`, must differ from source; must be empty otherwise), `date`, `reference`, `notes`. Read-only: `id`, `code`, `status`, `posted_by`, `posted_at`, `items` (array of movement lines).
- **Movement payload:** `transaction` (required), `product` (required), `quantity` (required), `unit_cost`, `note`. Read-only: `product_name`, `product_sku`, `unit_name`.

### Transfer requests

A request asks the keeper of a warehouse to move stock to another one. It changes no balance itself: approving it makes and posts a `TRANSFER` stock transaction with the number of the request as its reference. When the user who asks may decide for the source warehouse, the transfer is made at once and the reply says `approved`.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/inventory/transfer-requests/` | Pages. Query: `status` (`pending`, `approved`, `rejected`, `withdrawn`, with commas), `waiting=true` (only those this user may decide), `search`, `ordering` (`number`, `created_at`). A branch user sees requests from or to their branch, their own, and those of a warehouse they keep. |
| POST | `/api/inventory/transfer-requests/` | `{ "source_warehouse", "destination_warehouse", "notes", "lines": [ { "product", "quantity" } ] }`. Any active warehouse of the company; one of the two in the user's branch. |
| GET | `/api/inventory/transfer-requests/{id}/` | The request with `can_decide` and `can_withdraw`. A line has `available` only for whoever decides. |
| POST | `/api/inventory/transfer-requests/{id}/approve/` | Moves the stock. 400 when the warehouse has too little: the request keeps waiting. |
| POST | `/api/inventory/transfer-requests/{id}/reject/` | `{ "reason" }`, required. |
| POST | `/api/inventory/transfer-requests/{id}/withdraw/` | Only the user who asked, only while it waits. |

A request that is already decided answers 409.

### Cancelling a stock transaction, and its journal entry

`POST /api/inventory/stock-transactions/{id}/cancel/` `{ "reason" }` posts the opposite transaction, dated today, and returns it. Both stay `posted`; `reversal_of` and `reversed_by` link them. It is refused for the stock of an invoice (cancel the invoice), for a document of a stock count, and when the stock is no longer there. `can_cancel` says it in advance, in every answer but the list.

A receipt or an issue may carry a `reason`: `opening` or `surplus` for `IN`; `damage`, `use` or `shortage` for `OUT`. When the company turns on `post_stock_entries` (`PATCH /api/company/`, default `false`), posting one creates a journal entry between Inventory and Owner Capital (`opening`) or Inventory Differences (the rest). That account is created the first time it is needed. A transfer has no entry: the company owns the same stock.

### Stock counts

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/inventory/stock-counts/` | Pages. `status` (`draft`, `posted`), `warehouse`, `search`, `ordering` (`number`, `date`) |
| POST | `/api/inventory/stock-counts/` | `{ "warehouse", "category" (or null), "date", "notes" }`. Its lines are the products the warehouse holds now |
| GET, DELETE | `/api/inventory/stock-counts/{id}/` | Only a draft is deleted |
| PUT | `/api/inventory/stock-counts/{id}/lines/` | `{ "lines": [ { "product", "counted" (or null) } ] }`. Only the products sent change; a product that is not on the list is added |
| POST | `/api/inventory/stock-counts/{id}/post/` | Corrects the balances |

Posting adds the difference between what was counted and the balance when the count began, so sales during the count stay counted in. It creates one receipt and one issue at most (`receipt`, `issue`). A line without `counted` is left as it is. `expected`, `difference` and `summary` are null for a user who may not post the count, while it is a draft: whoever counts is not shown what should be there.

### Serial numbers and batches

A product has `tracking` (`none`, `serial`, `batch`) and `tracked_on` (`both`, `in`, `out`: when people write the numbers; a serial number is not `in`). Neither changes while numbers of the product are in stock, nor into a way that its history does not fit. ADR-0026.

A line of a sale, a purchase, a return, a stock document, a transfer request or a stock count takes `lots`: `[{"number", "quantity", "made_on", "expires_on"}]`, at most 2,000. `quantity` is in the unit of the product, and `1` for a serial number. `lots` is not in the lists of documents. The dates are for goods that come in. A draft may name fewer; posting answers `400` when the numbers do not fit the quantity, a serial number is somewhere else, or a batch expired before the day of the sale. A transfer request takes them on `approve/`: `{"lines": [{"line", "lots"}]}`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/inventory/lots/` | Pages. `product`, `warehouse`, `state` (`in_stock`, `expiring`, `expired`, `gone`), `search` in number, product and SKU, `ordering` |
| GET | `/api/inventory/lots/{id}/` | One number with `history`: the last 200 posted documents that moved it (`history_cut` says that there are older ones). `source` is null for a user who may not read that invoice |
| PATCH | `/api/inventory/lots/{id}/` | `made_on`, `expires_on` only. Needs `inventory.stock_balance.edit`, and a user of one branch gets `400` while another branch holds some of it |
| GET | `/api/inventory/lots/available/` | `product`, `warehouse` (both required), `quantity`, `fresh_on`, `search`. What expires first is first, with how much of it is `suggested` |
| GET | `/api/inventory/lots/unnamed/` | `product`, `warehouse`. `{"quantity"}` in stock without a number |
| POST | `/api/inventory/lots/name-stock/` | `{"product", "warehouse", "lots"}`: numbers for those goods. Nothing moves. Needs `inventory.stock_balance.edit` |

`expiry_notice_days` of the company (`PATCH /api/company/`, default 30) says how long before the date people are told.

### Balances and inventory reports

See [roles](#roles-and-permissions); branch users only see their branch's warehouses.

| Method | Path | Query | Response (per row) |
| --- | --- | --- | --- |
| GET | `/api/inventory/stock-balances/` | `product`, `warehouse`, `low_stock` (bool), `search` | `id`, `product`, `warehouse`, `quantity`, `reserved_quantity`, `available_quantity`, `location`, `reorder_point` |
| GET | `/api/inventory/stock-balances/{id}/` | — | one balance |
| PATCH | `/api/inventory/stock-balances/{id}/` | — | `reorder_point` (0 or more) and `location` only. **Roles:** CompanyAdmin, InventoryManager (`inventory.stock_balance.edit`) |
| GET | `/api/inventory/reports/warehouse-balances/` | `warehouse`, `product`, `low_stock` (bool) | `warehouse_id`, `warehouse_name`, `product_id`, `product_name`, `product_code`, `quantity`, `reorder_point`, `is_low_stock`, `average_cost`, `estimated_value` |
| GET | `/api/inventory/reports/product-movements/` | `product`, `warehouse`, `start_date`, `end_date`, `transaction_type` (`IN`/`OUT`/`TRANSFER`) | `date`, `transaction_id`, `transaction_number`, `reference`, `transaction_type`, `product_id`, `product_name`, `warehouse_id`, `warehouse_name`, `quantity_in`, `quantity_out`, `unit_cost`, `notes` |
| GET | `/api/inventory/reports/over-maximum/` | `warehouse` | `quantity`, `maximum`, `excess`, `value` of the excess |
| GET | `/api/inventory/reports/stock-at/` | `date` (required), `warehouse` | `quantity` at the end of that day, from the movements |
| GET | `/api/inventory/reports/stock-age/` | `warehouse` | `d30`, `d60`, `d90`, `d180`, `older`, `oldest`, `value`, `old_value` |
| GET | `/api/inventory/reports/not-sold/` | `days` (default 90), `warehouse` | `last_sale`, `idle_days`, `value` |
| GET | `/api/inventory/reports/differences/` | `warehouse` | `quantity`, `moved`, `difference`. Needs `inventory.stock_transaction.view` too |

The last five also have `product`, `name`, `sku`, `unit`, `warehouse` and `warehouse_name`, and take `search`, `ordering` and `page`. A value is `null` without `inventory.cost.view`.

All of them are limited to the user's branch, unless the user has company-wide access. A user with neither gets `403`.

---

## Sales

Credit sales invoices. See [roles](#roles-and-permissions).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/sales/invoices/` | List. Query: `page`, `page_size`, `status` (one or more: `draft,posted`), `customer` (UUID), `sales_rep` (UUID), `date_from`, `date_to`, `unpaid=true` (posted, with an amount due), `search` (number or customer name), `ordering` (`number`, `date`, `customer`, `total`). |
| GET | `/api/sales/invoices/summary/` | `draft`, `posted`, `cancelled`: `{count, total}` each, and `oldest_draft` `{id, number, date}` or `null`. Takes the filters of the list, except `status`. |
| POST | `/api/sales/invoices/` | Create a draft. `branch` is optional; see below. |
| GET / PUT / PATCH / DELETE | `/api/sales/invoices/{id}/` | Detail; update and delete only while draft. |
| POST | `/api/sales/invoices/{id}/post/` | Post: issues stock for storable products from `warehouse` and creates the journal entry (AR / revenue, COGS / inventory). Empty body. Returns the invoice. **Roles:** CompanyAdmin, SalesManager. |
| POST | `/api/sales/invoices/{id}/cancel/` | Cancel a posted invoice with reversing stock and journal entries. Body: `{"cancellation_reason": "optional text"}`. Returns the invoice. Releases any payment allocations. **Roles:** CompanyAdmin, SalesManager, AccountingManager. |
| GET | `/api/sales/invoice-items/` | List lines. Query: `invoice` (UUID). |
| POST | `/api/sales/invoice-items/` | Add a line to a draft invoice. |
| GET / PUT / PATCH / DELETE | `/api/sales/invoice-items/{id}/` | Line detail; only for draft invoices. |

- **Branch:** optional on create. The default is the user's branch; a user without one (a company admin, usually) must send it. It must be an active branch of the company that the user can access, and it cannot change later, because the document number belongs to the branch. The warehouse must be in the same branch.
- **Invoice payload:** `customer` (required), `warehouse` (required before posting when the invoice has stock items), `date`, `notes`.
- **Invoice response adds (read-only):** `id`, `invoice_number`, `customer_name`, `company`, `branch`, `branch_name`, `warehouse_name`, `status`, `total_amount`, `amount_paid`, `amount_due`, `payment_status` (`unpaid`, `partially_paid`, `paid`), `journal_entry_id`, `posted_by`, `posted_at`, `cancelled_by`, `cancelled_at`, `cancellation_reason`, `items[]`.
- **Item payload:** `invoice` (required), `product` (required), `quantity` (required), `unit_price` (required), `notes`. Read-only: `line_total`, `product_name`, `product_sku`, `product_type`, `unit_name`.

### Lines in another unit

Sales, purchases, quotations, orders and stock documents ([ADR-0025](../adr/0025-units-and-prices.md)). A line without `unit` works as before.

- Send `unit` (the id of a unit of that product), `entered_quantity` and `entered_price` in place of `quantity` and `unit_price`. A stock line sends `unit`, `entered_quantity` and `unit_cost`, which stays the cost of one unit of the product.
- The reply has all of them: `quantity` and `unit_price` for the unit of the product, and `unit`, `entered_unit_name`, `unit_factor`, `entered_quantity`, `entered_price`. They are `null` on a line in the unit of the product.
- `400` when the conversion needs more than two decimals, or the unit is closed or belongs to another product. A line keeps the factor it was written with. `unit: null` goes back to the unit of the product and needs `quantity` and `unit_price` again.

### Prices

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/sales/prices/?products=&customer=` | For each product (ids with commas) and each of its units: `factor` (of today), `price`, `source` (`customer`, `level`, `product`) and `minimum`. Needs `sales.price_list.view`, because it tells what was agreed with a customer |
| GET, POST, PATCH, DELETE | `/api/sales/price-levels/` | `name` (once), `is_active`. A level that customers have is closed, not deleted |
| GET, POST, PATCH, DELETE | `/api/sales/product-prices/` | `level`, `product`, `unit` (`null`: that of the product), `price`. Query: `level`, `product`, `search`, `ordering`, `page` |
| GET, POST, PATCH, DELETE | `/api/sales/customer-prices/` | The same for one `customer` |
| POST | `/api/sales/price-changes/preview/` | `level` (`null`: the usual prices), `category` (with those inside it), `supplier` (bought from them), `method` (`percent`, `amount`), `value`, `rounding`, `from_sale_price` (work out the level from the usual prices). Returns `rows` and a `token`. Saves nothing |
| POST | `/api/sales/price-changes/` | The same body with the `token`. `409` when a price has changed since. At most 5,000 prices |
| GET | `/api/sales/price-changes/`, `/{id}/` | The history, and one change with its prices before and after |

With `lock_prices` on (`PATCH /api/company/`), a sales line of a user without `sales.price.edit` has to carry the suggested price and no discount. When they change the customer of a draft, the lines take the prices of the new one. What somebody with the right wrote stays only for the same product, unit, factor, price and customer, and a discount may not become a larger part of the goods.

### Sales reps, targets and collections

Requirements: [FEAT-004](../05-features/FEAT-004-sales-reps-and-profit/requirements.md). A company without reps gets the same documents as before.

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST | `/api/sales/reps/` | `name` (once in the company), `phone`, `user` (once), `branch` (`null`: every branch), `is_active`. Query: `search`, `is_active`, `ordering` (`name`, `branch`). With `page` the list has pages, without it is a plain list. `customer_count` is read-only |
| GET, PATCH, DELETE | `/api/sales/reps/{id}/` | A rep who is on a document or a customer is not deleted (`400`): set `is_active` to `false` |
| GET, POST | `/api/sales/targets/` | `month` (any day of it), `sales_rep` or `customer` (one of them), `amount`, `invoice_count`. Query: `month`, `of` (`rep`, `customer`), `search`, `ordering` (`month`, `amount`) |
| GET, PATCH, DELETE | `/api/sales/targets/{id}/` | One target for each rep or customer in a month |
| GET | `/api/sales/collections/` | `rows` by rep (`receipt_count`, `received`, `refunded`, `net`) and `totals`, of posted receipts and refunds of customers. Query: `start_date`, `end_date`, `branch`, `search`, `ordering` |

- `sales_rep` is optional on sales invoices, quotations and receipts, with the read-only `sales_rep_name`. A new document that does not send it takes the rep of the customer, if that rep is active and sells for the branch. `null` leaves it empty. A quotation gives its rep to its invoices, and an invoice to its returns.
- `achieved_amount` and `achieved_count` of a target are the net sales, after returns, and the number of the posted invoices of that month. `amount_percent` and `count_percent` are `null` when the target does not ask for them.
- A user of one branch sees the reps of the branch and those of every branch, and the figures of the branch. They change only reps of the branch and targets of those reps (`can_edit`); the rest answers `403`.

### Profit of sales

Decision: [ADR-0024](../adr/0024-profit-from-the-cost-of-the-sale.md). Posted invoices by the day of the invoice, without VAT, after discounts and returns, with the cost of their stock document. Needs `sales.profit.view`. Both take `start_date`, `end_date`, `branch` (as the views of the dashboard), `customer`, `sales_rep`, `product`, `category`, `search`, `ordering`, `page` and `page_size` (at most 5,000, for a file).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/sales/profit/?by=` | `by`: `product`, `invoice`, `category`, `customer`, `rep`, `branch`, `month`. Rows: `id`, `name`, `code`, `date`, `sales`, `sales_with_cost`, `cost`, `profit`, `margin` (percent of the sales with a cost, or `null`), `sales_without_cost`, `quantity`, `invoice_count`. `totals` are of all rows, before the search |
| GET | `/api/sales/profit/lines/?problem=` | Lines of `below_cost` (at the cost or under it), `no_cost` (goods that left at zero) or `service` |

`ledger` compares the totals with the accounts of sales and of the cost of goods sold: `report`, `ledger`, `other_days` (returns and cancellations, which the ledger counts on their own day), `other_entries` (written by hand) and `difference`, which has to be zero. It is `null` when the report is limited to a customer, rep, product or category.

**Discounts and VAT** (sales and purchases). Prices are before VAT.

- A line may carry `discount_percent`; the invoice may carry `discount_amount`, which the server shares over the lines by their value (`discount_share`). `line_total` is what is left of the line after both, before VAT.
- When the company is registered (`vat_registered`, `vat_rate` in `/api/company/`; default off, 15), each line takes `tax_category` from its product: `S` standard, `Z` zero-rated, `E` exempt. The VAT is worked out on the sum of the `S` lines, not line by line, as ZATCA asks. `tax_amount` of a line is only for showing.
- `total_amount` = `net_amount` + `tax_amount`. It is what the partner pays, so payments, balances, credit limits and ages use it. Sales and purchases as a measure (dashboards, Ask Wethaq) are without VAT and after discounts.
- A purchase has `has_vat`: whether the supplier charged VAT. When it is not sent, it is true for a supplier with a tax number. The VAT also covers shipping and clearance. It is not part of the cost of the goods.
- Registering, or changing the rate, works out every draft again. Posted invoices never change.
- The entries use two accounts, "VAT on Sales" (liability) and "VAT on Purchases" (asset), created the first time they are needed.

**Due dates** (sales and purchases): `due_date` may be empty and is not before the date of the invoice. A new invoice that does not send it takes it from the partner's `payment_days`; sending `null` leaves it empty. `is_overdue` is true for a posted invoice past its due date with something still to pay, and `overdue=true` lists those. The list summary counts them in `overdue`, and so does each invoice section of the dashboard (`overdue_count`). "Today" follows `ANALYTICS_FIXED_TODAY`.

---

## Purchases

Supplier invoices. Same rules as sales; see [roles](#roles-and-permissions).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/purchases/invoices/` | List. Query: `page`, `page_size`, `status` (one or more: `draft,posted`), `supplier` (UUID), `warehouse` (UUID), `date_from`, `date_to`, `unpaid=true` (posted, with an amount due), `search` (number or supplier name), `ordering` (`number`, `date`, `supplier`, `total`). |
| GET | `/api/purchases/invoices/summary/` | As the sales summary. |
| POST | `/api/purchases/invoices/` | Create a draft. `branch` is optional; see below. |
| GET / PUT / PATCH / DELETE | `/api/purchases/invoices/{id}/` | Detail; update and delete only while draft. |
| POST | `/api/purchases/invoices/{id}/post/` | Post: receives stock into `warehouse` with shipping and clearance spread over the lines, updates weighted average cost, creates the journal entry (inventory / AP, and a landed-cost rounding difference on 5003; see below). Empty body. **Roles:** CompanyAdmin, PurchaseManager. |
| POST | `/api/purchases/invoices/{id}/cancel/` | Cancel a posted invoice. Body: `{"cancellation_reason": "optional text"}`. Releases any payment allocations. **Roles:** CompanyAdmin, PurchaseManager, AccountingManager. |
| GET | `/api/purchases/invoice-items/` | List lines. Query: `invoice` (UUID). |
| POST | `/api/purchases/invoice-items/` | Add a line to a draft invoice. |
| GET / PUT / PATCH / DELETE | `/api/purchases/invoice-items/{id}/` | Line detail; only for draft invoices. |

- **Branch:** optional on create. The default is the user's branch; a user without one (a company admin, usually) must send it. It must be an active branch of the company that the user can access, and it cannot change later, because the document number belongs to the branch. The warehouse must be in the same branch.
- **Invoice payload:** `supplier` (required), `warehouse` (required), `invoice_date`, `vendor_bill_number`, `shipping_cost`, `clearance_cost`, `commission_percentage`, `notes`.
- **Invoice response adds (read-only):** `id`, `invoice_number`, `supplier_name`, `company`, `branch`, `branch_name`, `warehouse_name`, `status`, `total_amount`, `amount_paid`, `amount_due`, `payment_status` (`unpaid`, `partially_paid`, `paid`), `journal_entry_id`, `posted_by`, `posted_at`, `cancelled_by`, `cancelled_at`, `cancellation_reason`, `items[]`.
- **Item payload:** `invoice`, `product`, `quantity`, `unit_price` (all required), `notes`. Read-only: `line_total`, `product_name`, `product_sku`, `product_type`, `unit_name`.
- **Landed cost on posting:** shipping + clearance is spread over the lines in proportion to their line totals, in a stable order (line total, SKU, quantity, unit price; the largest line takes the remainder), and each unit cost is rounded to two decimals. The entry debits 1004 with the stock value the movements record and credits 2001 with `total_amount`. If the two differ (a few cents at most: half a cent per unit), the difference is debited or credited to **5003 Purchase Expenses** on its own line; there is no such line when they are equal. Cancelling reverses every line, 5003 included.
- **Posting refusals (400):** `Shipping and clearance cannot be negative in total.`; `Shipping and clearance cannot be allocated: the invoice lines have no value.`; `Account 5003 (Purchase Expenses) is missing or not postable; it receives landed-cost rounding differences.`; and `Landed-cost rounding difference <amount> exceeds the limit <amount>.` (an internal check that should never trigger).

### Purchase decisions

"I have this budget. What should I buy?" A decision is a record in six steps; it never creates an invoice. Bodies, replies and reasons: [decision-api-contract.md](../../frontend/docs/decision-api-contract.md). How the figures are made: [ADR-0006](../adr/0006-purchase-decisions.md).

**Roles:** `purchases.invoice.create` for everything (CompanyAdmin, BranchManager, PurchaseManager, PurchaseUser). A branch user sees the decisions of the warehouses of their branch.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/purchases/decisions/` | List, always in pages. Query: `page`, `page_size`, `search` (number), `status` (one or more, or `open`), `ordering` (`created_at`, `budget`). |
| POST | `/api/purchases/decisions/` | Step 1: warehouse, budget, period and 1 to 50 products. Fixes today's stock, cost and past sales. |
| GET | `/api/purchases/decisions/{id}/` | One decision. `proposal` and `scenarios` are `null` until the owner's quantities are saved. |
| POST | `/api/purchases/decisions/{id}/own-plan/` | Step 2: the owner's quantities, once. Makes the proposal and three scenarios (up to about 7 seconds for the largest decision). |
| POST | `/api/purchases/decisions/{id}/recalculate/` | Step 3: changed forecasts; makes the next `revision`. |
| POST | `/api/purchases/decisions/{id}/decide/` | Step 5: `accept`, `edit` or `reject`. Final. |
| GET | `/api/purchases/decisions/{id}/outcome/` | Step 6: expected against actual, measured from the day after the period. |

- **409:** the step does not fit the status, or `revision` is not the latest. Read the decision again.
- **Refusals (400):** `The period starts in the past. Today is <date>.`; `The period ends before it starts.`; `The period must end within 26 weeks, by <date>.`; `The same product is there twice.`; `'<name>' is a service and is not kept in stock.`; `'<name>' has no average cost yet. Post a purchase of it first.`; `The quantities cost <amount>, more than the budget of <amount>.`
- **Today** is the day in `ANALYTICS_DEFAULT_TIMEZONE`, or `ANALYTICS_FIXED_TODAY` on a server with frozen data.

---

## Quotations and purchase orders

One resource for both, by `kind`: `sales` is a quotation (`QT-…`), `purchases` a purchase order (`PO-…`). Design: [ADR-0011](../adr/0011-quotations-and-purchase-orders.md).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/orders/?kind=` | `state`: `draft`, `open`, `done` (all of it is on invoices), `closed`; `search`, `ordering` (`number`, `date`, `until`, `total`), `page` |
| POST, PUT | `/api/orders/`, `/api/orders/{id}/` | `kind`, `branch`, `partner`, `warehouse`, `date`, `until`, `has_vat`, `discount_amount`, `notes`, `lines` (`product`, `quantity`, `unit_price`, `discount_percent`). Written whole; drafts only. A product appears once |
| DELETE | `/api/orders/{id}/` | Drafts only |
| POST | `/api/orders/{id}/open/` | A quotation is sent, a purchase order is approved |
| POST | `/api/orders/{id}/invoice/` | `{ "warehouse", "lines": [{ "line", "quantity" }] }`. Makes a draft invoice and returns `{ "invoice", "number" }`. Needs `<kind>.invoice.create` |
| POST | `/api/orders/{id}/draft/` | Back to draft, while nothing of it is on an invoice |
| POST | `/api/orders/{id}/close/` | `{ "reason" }`. Declined, or the rest is not coming |

`progress` (`none`, `some`, `all`), and `invoiced` and `left` of each line, are read from the invoices that are not cancelled, drafts included. `is_past` is true for an open order that is not finished and whose `until` has passed. A step that no longer fits the status returns `409`.

## Returns

Goods of a posted invoice that go back, all or some: a credit note to a customer (`CN-`) or a return to a supplier (`DN-`). `kind` is `sales` or `purchases`, and decides the permissions: `sales.return.*` or `purchases.return.*`. Whoever writes invoices writes their returns; whoever posts invoices posts them.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/returns/?kind=` | Pages. `invoice`, `status`, `search`, `ordering` (`number`, `date`, `total`) |
| GET | `/api/returns/returnable/?kind=&invoice=` | The lines of the invoice, with `left`: what can still be returned |
| POST | `/api/returns/` | A draft: `{ "kind", "invoice", "date", "reason", "warehouse", "lines": [ { "item", "quantity" } ] }`. `item` is a line of the invoice. `warehouse: null` means that the goods did not move |
| GET, PUT, DELETE | `/api/returns/{id}/` | `PUT` writes a draft again whole; only a draft is changed or deleted |
| POST | `/api/returns/{id}/post/` | Moves the goods, writes the entry and lowers what is due |

- The value comes from the invoice: `line_total`, so after its discounts, and its VAT. Many small returns add up to the invoice exactly.
- Posting raises `returned_amount` of the invoice, and `amount_due` = `total_amount` - `returned_amount` - `amount_paid`. When the invoice was paid, the newest allocations give the excess back to their payments, so it can settle another invoice or be refunded.
- Goods of a sale come back at the cost they left with. Goods of a purchase leave at the average cost; the difference from the supplier's price goes to Inventory Differences.
- Sales and purchases as a measure go down on the day of the invoice, as with a cancellation. The ledger and the VAT return use the day of the return.
- An invoice with a return cannot be cancelled, and a posted return is final.

**Refunds.** A payment with `is_refund: true` goes the other way: `outbound` to a customer, `inbound` from a supplier. It is refused when it is more than the credit of the partner, and it is not allocated to an invoice.

---

## E-invoices (ZATCA)

Design and limits: [ADR-0010](../adr/0010-zatca-e-invoicing.md). Nothing here changes a company that is not linked.

| Method | Path | Notes |
| --- | --- | --- |
| GET, PATCH | `/api/zatca/unit/` | The unit of the company: `environment` (`simulation`, `production`, `sandbox`), `branch_name`, `industry` and the national address. `missing` names what has to be filled in before linking. Keys are never returned |
| POST | `/api/zatca/unit/link/` | `{ "otp" }`, six digits from the Fatoora portal. Takes some seconds |
| DELETE | `/api/zatca/unit/link/` | Deletes the keys. What was issued stays |
| GET | `/api/zatca/qr/?kind=invoice\|return&id=` | `qr`, `image` (SVG data URI) and `document`. For a company that is not linked: the five tags of phase 1, or empty without VAT |
| GET | `/api/zatca/documents/` | Issued documents. `status` (`waiting`, `accepted`, `warned`, `rejected`), `search`, `page` |
| GET | `/api/zatca/documents/{id}/xml/` | The signed XML |
| POST | `/api/zatca/documents/{id}/send/`, `/send-waiting/` | Sends one, or all that wait. An unreachable server leaves them `waiting` |

- Posting a sales invoice or a sales return of a linked company issues the document in the same transaction. A customer with a tax number or a commercial record gets a tax invoice and needs the full address (`street`, `building_number`, `district`, `city`, `postal_code`); without it posting returns `400`.
- A product with `tax_category` `Z` or `E` needs its `tax_reason` (codes `VATEX-SA-…`).
- An issued invoice cannot be cancelled. Return it.
- `python manage.py zatca_send` sends what waits, for every linked company.

## Accounting

### Account lookup

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/accounting/accounts/` | Active, postable accounts of the company (read-only). Query: `account_type` (`asset`, `liability`, `equity`, `income`, `expense`), `search` (code or name). |
| GET | `/api/accounting/accounts/?all=true` | The whole chart, with group accounts and inactive ones. Adds `parent` (UUID or `null`), which builds the tree. |
| GET | `/api/accounting/accounts/{id}/` | One account. |

Row: `id`, `code`, `name`, `account_type`, `normal_balance` (`debit`/`credit`), `is_postable`, `is_active`. **Roles:** CompanyAdmin, BranchManager, Auditor, Accountant, AccountingManager.

`POST` adds an account under a group: `{ "code", "name", "parent" }`. Its type and normal side are those of the group. `PATCH` changes `code`, `name`, `parent` or `is_active`; of an account of the standard chart only the name, because the services post to it by code.

### Journal entries

`GET /api/accounting/journal-entries/` — entries in the user's company and branch scope, newest first, **in pages**: `{"count", "next", "previous", "results"}`. Query: `page`, `page_size` (default 25, up to 100), `date_from`, `date_to`, `status` (`draft`, `posted`, `cancelled`), `journal_type` (`sale`, `purchase`, `cash`, `bank`, `general`), `branch`, `search` (entry number or reference). An invalid value returns `400`. Row: the fields of one entry below, without `items`.

`GET /api/accounting/journal-entries/{id}/` — one entry with its lines, for drill-down from the list, an invoice or a payment (`journal_entry_id`).

Posting a document creates its entry. For the others see [manual journal entries](#manual-journal-entries). Same roles as accounts.

Response: `id`, `entry_number`, `date`, `status`, `reference`, `description`, `branch` (UUID, or `null` for a company-level entry), `journal` `{id, code, name, type}`, `total_debit`, `total_credit`, `items[]` `{id, account_id, account_code, account_name, partner_id, partner_name, debit, credit, description}`, `source` `{type, id}` (the `sales_invoice`, `purchase_invoice` or `payment` that created it, or `null`).

### Payments

Receipts from customers (`inbound`) and payments to suppliers (`outbound`). See [roles](#roles-and-permissions).

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/accounting/payments/` | List. Query: `page`, `page_size`, `status` (one or more: `draft,posted`), `payment_type` (`inbound`/`outbound`), `payment_method` (`cash`/`bank`), `partner` (UUID), `invoice` (UUID: payments allocated to it), `date_from`, `date_to`, `search` (number, partner or reference), `ordering` (`number`, `date`, `partner`, `amount`). |
| GET | `/api/accounting/payments/{id}/allocations/` | The invoices the payment settles, newest first (rows as in the answer of `allocate`). Same roles as reading payments. |
| POST | `/api/accounting/payments/` | Create a draft. |
| GET / PUT / PATCH / DELETE | `/api/accounting/payments/{id}/` | Detail; update and delete only while draft. |
| POST | `/api/accounting/payments/{id}/post/` | Post: inbound debits cash/bank and credits AR; outbound debits AP and credits cash/bank. Outbound payments are rejected if the cash/bank balance is insufficient. Empty body. **Roles:** CompanyAdmin, Accountant, AccountingManager. |
| POST | `/api/accounting/payments/{id}/cancel/` | Cancel a posted payment with a reversing entry. Body: `{"cancellation_reason": "optional text"}`. Releases its allocations. **Roles:** CompanyAdmin, AccountingManager. |
| POST | `/api/accounting/payments/{id}/allocate/` | Allocate to an invoice — see below. |

- **Branch:** optional on create. The default is the user's branch; a user without one (a company admin, usually) must send it. It must be an active branch of the company that the user can access, and it cannot change later, because the document number belongs to the branch.
- **Payment payload:** `partner` (required), `payment_type` (required), `payment_method` (required), `account` (required: the cash or bank account UUID from the account lookup), `amount`, `date`, `reference`, `notes`.
- **Response adds (read-only):** `id`, `voucher_number`, `company`, `branch`, `branch_name`, `partner_name`, `account_name`, `status`, `allocated_amount`, `unallocated_amount`, `journal_entry_id`, `posted_by`, `posted_at`, `cancelled_by`, `cancelled_at`, `cancellation_reason`, `created_at`, `updated_at`.

### Payment allocation — `POST /api/accounting/payments/{id}/allocate/`

Settle a specific invoice (fully or partially) with a posted payment. Can be called several times to split one payment across invoices.

**Roles:** CompanyAdmin, Accountant, AccountingManager. Branch-scoped users can only allocate payments and invoices of their branch.

Request:

```json
{
  "invoice_id": "uuid",
  "invoice_type": "sales",
  "amount": "500.00"
}
```

`invoice_type` is `sales` or `purchase`.

Response `201`:

```json
{
  "id": "uuid",
  "payment": "uuid",
  "invoice_type": "sales",
  "invoice_id": "uuid",
  "invoice_number": "INV-0001",
  "amount": "500.00",
  "invoice_amount_paid": "500.00",
  "invoice_amount_due": "750.00",
  "invoice_payment_status": "partially_paid",
  "payment_unallocated_amount": "0.00",
  "created_at": "2026-10-04T12:00:00Z"
}
```

Rules (violations return `400`):

- Payment and invoice are both `posted`, in the same company, for the same partner.
- Inbound payments only allocate to sales invoices; outbound payments only to purchase invoices.
- `amount` > 0 with at most 2 decimal places, and not more than the payment's `unallocated_amount` or the invoice's `amount_due`.

Cancelling the payment or the invoice releases its allocations and reduces the invoice's `amount_paid`. After allocating, refresh the payment and invoice to show the new `unallocated_amount`, `amount_paid`, `amount_due` and `payment_status`.

### Manual journal entries

`POST /api/accounting/journal-entries/` writes a draft in the `GEN` journal, and `PUT …/{id}/` writes it again whole: `{ "date", "branch" (null for the whole company), "reference", "description", "items": [ { "account", "partner", "debit", "credit", "description" } ] }`. An account that takes a partner (receivables, payables) needs one. A draft may be unbalanced; `POST …/{id}/post/` refuses it then. `DELETE` removes a draft. `POST …/{id}/reverse/` `{ "reason" }` posts the opposite entry, dated today, and returns it.

These steps are only for an entry with `is_manual: true`. The entry of a document is corrected by cancelling the document. `reversal_of` and `reversed_by` link an entry and its reversal. The accountant writes; the accounting manager and the company admin post and reverse.

### Expenses

`/api/accounting/expenses/` is money spent on something other than goods: list (`search`, `status`, `account`, `branch`, `date_from`, `date_to`, `ordering` by `number`, `date`, `amount`, `account`), create, read, `PATCH` and `DELETE` of a draft. Body: `{ "date", "branch", "account" (an expense account), "paid_from" (cash or bank), "amount", "payee", "reference", "notes" }`.

`POST …/{id}/post/` debits the expense account and credits `paid_from`; it is refused when the account does not hold the amount. `POST …/{id}/cancel/` `{ "cancellation_reason" }` posts the reversal. A branch manager records the expenses of the branch and does not post them.

### Cost centers

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST | `/api/accounting/cost-centers/` | `code` (once), `name`, `parent` (or null), `is_active`. Query: `search`, `ordering` (`code`, `name`); pages when `page` is sent. Writing needs `accounting.cost_center.edit` |
| GET, PATCH, DELETE | `/api/accounting/cost-centers/{id}/` | One that is used, or has others under it, is not deleted: `400`. Nor is the last open one closed or deleted while an account asks for a center. At most 20 levels |
| GET | `/api/accounting/reports/cost-centers/` | `start_date`, `end_date`. `rows` in the order of the tree with `level`, `own` and `total` (`income`, `expenses`, `net`), `without_center`, and `total`, which is the income statement of these days |

Sales and purchase invoices, expenses and payments take `cost_center` (or null), and so does each line of a manual entry. Posting gives it to every line of the entry. An account with `requires_cost_center` refuses them without one (`400`). `cost_center=<id>` or `cost_center=none` filters the ledger and the income statement; a center includes those under it. ADR-0027.

### Closing a period

`GET /api/accounting/closing/` (report readers) returns `closed_until` (a date or `null`). With `until=YYYY-MM-DD` it also counts the drafts up to that day in `drafts`: `sales`, `purchases`, `payments`, `expenses`, `stock_transactions`, `journal_entries`, `owners`, `payroll`.

`POST` `{ "closed_until": "2026-10-31" }` closes the books through that day: CompanyAdmin and AccountingManager. Moving the day back, or opening everything with `null`, is for CompanyAdmin. A day in the future is refused.

No invoice, payment, stock transaction or journal entry dated on or before that day can be posted (400, "The accounting period is closed until …"). The same holds inside a `FiscalYear` with `is_closed`. A posted document of a closed period can still be cancelled: its reversal entry is dated on the day of the cancellation.

### VAT return

`GET /api/accounting/reports/vat/?start_date=&end_date=` (report readers) returns `sales`, `purchases` and their returns (`sales_returns`, `purchase_returns`) by category (`taxable`, `tax`), `expenses`, `output_tax`, `input_tax`, `net_tax` (negative: the company gets VAT back), and `ledger_net_tax` with `matches_ledger`, the same figure from the VAT accounts. A cancelled invoice counts on its own date and is taken off on the day of the cancellation, so a return that was already sent does not change.

An expense with `has_vat: true` includes VAT in its amount; `tax_amount` is the part of it that is VAT.

### Financial reports

All reports are `GET`, read posted journal items only, and are limited to the user's branch unless the user has company-wide access (a branch-scoped user without a branch gets 403). A branch's figures are the entries of that branch: entries of its invoices, payments and stock transactions **and the reversal entries of their cancellations**. Company-level entries (no branch, for example opening capital or central expenses) appear only in company-wide reports.

**Roles:** CompanyAdmin, Accountant, AccountingManager, Auditor.

Common query parameters: `start_date`, `end_date` (both optional, `YYYY-MM-DD`; `start_date` must not be after `end_date`).

Section object used below:

```json
{
  "account_type": "asset",
  "label": "Assets",
  "accounts": [
    { "account_id": "uuid", "code": "1001", "name": "Cash", "balance": "1500.00" }
  ],
  "total": "1500.00"
}
```

Balances are signed by the account's normal side (positive = normal balance).

#### `GET /api/accounting/reports/trial-balance/`

```json
{
  "start_date": "2026-01-01",
  "end_date": "2026-12-31",
  "sections": [
    {
      "account_type": "asset", "label": "Assets",
      "accounts": [
        {
          "account_id": "uuid", "code": "1001", "name": "Cash", "normal_balance": "debit",
          "total_debit": "2000.00", "total_credit": "500.00",
          "debit_balance": "1500.00", "credit_balance": "0.00", "balance": "1500.00"
        }
      ],
      "total_debit": "2000.00", "total_credit": "500.00",
      "debit_balance": "1500.00", "credit_balance": "0.00"
    }
  ],
  "totals": {
    "total_debit": "...", "total_credit": "...",
    "debit_balance": "...", "credit_balance": "...",
    "is_balanced": true
  }
}
```

#### `GET /api/accounting/reports/income-statement/`

```json
{
  "start_date": "2026-01-01",
  "end_date": "2026-12-31",
  "income":   { "...section...": "" },
  "expenses": { "...section...": "" },
  "net_profit": "1200.00"
}
```

`net_profit` is negative for a loss.

#### `GET /api/accounting/reports/balance-sheet/`

Balances as of `end_date`.

```json
{
  "start_date": "2026-01-01",
  "end_date": "2026-12-31",
  "assets":      { "...section...": "" },
  "liabilities": { "...section...": "" },
  "equity": {
    "...section...": "",
    "retained_earnings": "300.00",
    "net_profit": "1200.00"
  },
  "total_liabilities_and_equity": "...",
  "is_balanced": true
}
```

`retained_earnings` is profit before `start_date`; `net_profit` is profit inside the range. Both are included in `equity.total`, so `assets.total == total_liabilities_and_equity`.

#### `GET /api/accounting/reports/general-ledger/`

Extra query parameters: `account` (UUID), `partner` (UUID).

Response: array of `{date, journal_entry_id, entry_number, reference, account_code, account_name, partner, debit, credit, running_balance}`.

---

## Owners and profit

Who owns the company, what each owner paid and took, and how profit is divided. Design: [ADR-0014](../adr/0014-owners-and-profit.md). CompanyAdmin, AccountingManager and Auditor read; CompanyAdmin and AccountingManager write drafts; only CompanyAdmin changes owners and shares, approves and cancels.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/owners/` | The whole picture: `owners` (`ownership`, `profit`, `agreed_capital`, `paid`, `left`, `entitled`, `withdrawn`, `balance`), `year_profit`, `available` (profit that is left to divide), `books` (the accounts and their difference from the owners), `waiting` |
| POST, PATCH, DELETE | `/api/owners/`, `/api/owners/{id}/` | `name`, `phone`, `agreed_capital`, `opening_capital` (paid before the system, no entry), `notes`. An owner with shares or movements is not deleted |
| GET | `/api/owners/{id}/statement/` | Every step between the company and the owner, with `capital` and `current` after each |
| GET, POST, DELETE | `/api/owners/shares/` | `effective_from` and `shares` (`owner`, `ownership`, `profit`). Each column adds up to 100. A table that divided a profit stays |
| GET, POST, PATCH, DELETE | `/api/owners/movements/` | `OWN-…`. `kind`: `capital_in`, `capital_out`, `deposit`, `withdrawal`; `owner`, `date`, `amount`, `account` (cash or bank), `notes`. Drafts only for the last two |
| GET | `/api/owners/distributions/preview/` | `period_start`, `period_end`, `amount` (optional): what each owner would get. Saves nothing |
| GET, POST, PUT, DELETE | `/api/owners/distributions/` | `DIV-…`. `period_start`, `period_end`, `amount`, `date`, `notes` |
| POST | `…/{id}/approve/`, `…/{id}/cancel/` | Of movements and distributions. Cancel takes `{ "reason" }` and posts the reversal |

A step that no longer fits the status returns `409`. The dashboard has `owners.waiting_count` for who may approve, and the closing check counts the drafts in `owners`.

## Files and pictures

Design: [ADR-0016](../adr/0016-files-and-pictures.md).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/attachments/?on=&id=` | The files of a record. `on`: `sales_invoice`, `purchase_invoice`, `return`, `order`, `payment`, `expense`, `journal_entry`, `stock_transaction`, `partner`, `owner_movement`, `employee`, `advance`. `404` when the user may not read the record |
| POST | `/api/attachments/` | A form with `on`, `id`, `file` and `note`. PDF, JPG, PNG, WebP, XLSX or DOCX, at most 10 MB and 10 files. Needs the `create` permission of the record |
| GET, DELETE | `/api/attachments/{id}/` | The file itself, and deleting it (`may_delete` in the list) |
| PUT, DELETE | `/api/company/logo/` | A form with `file`: JPG, PNG or WebP, at most 5 MB. CompanyAdmin |
| PUT, DELETE | `/api/inventory/products/{id}/picture/` | The same for a product. Needs `inventory.product.edit` |
| GET | `/api/pictures/{token}/` | The picture behind an address that the API gave (`logo` of the company, `image` of a product). No token of a user |

`image` of a product is read-only now, and it is an address that starts with `/api/pictures/`.

## Activity log

Design: [ADR-0017](../adr/0017-activity-notifications-and-passwords.md). Needs `core.activity.view` (CompanyAdmin, Auditor).

`GET /api/activity/` → `{"rows", "next", "people"}`, newest first. Send `next` as `before` to read on.

| Parameter | Notes |
| --- | --- |
| `user`, `kind`, `action` | `action`: `create`, `update`, `delete`. `kind`: `KINDS` in `apps/core/services/activity.py` |
| `date_from`, `date_to` | Days in the time zone of the server, both included |
| `on`, `id` | The changes of one record, with the same names as attachments. `404` when the user may not read the record |

A row: `at`, `user_name` (null for a change from before the log knew people), `action`, `kind`, `record` (its id), `name`, `exists`, and `changes`: `[{"field", "label", "old", "new"}]`. Ids in the values are already names.

## Notifications

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/notifications/` | `{"unread", "rows"}`: the newest 30 messages of the signed-in user. `?count=true` gives only the number |
| POST | `/api/notifications/read/` | `{"up_to": id}` marks the messages up to this one as read |

The first request of the day also does what is looked at once a day (batches that expire soon). `manage.py daily_checks` does the same.

A row: `kind` (`Notification.Kind`), `record_id`, `number`, `actor_name`, `detail`, `created_at`, `is_read`.

## Employees and payroll

Employees, salaries by month, advances and the monthly payroll. Design and entries: [ADR-0015](../adr/0015-payroll-and-advances.md). A user without company-wide access works in their own branch.

| Method | Path | Notes |
| --- | --- | --- |
| GET, POST, PATCH, DELETE | `/api/payroll/employees/` | `state` (`working`, `left`), `branch`, `search`, `ordering`. `monthly_salary` and `owes` are of today. `POST` may take the first `salary`. An employee with a payroll or an advance is not deleted; set `left_on` |
| GET | `/api/payroll/employees/names/` | Names without salaries, for whoever may ask for an advance |
| GET, POST | `/api/payroll/employees/{id}/salaries/` | `effective_from` (a month), `basic`, `housing`, `transport`, `other`. Writing the same month again corrects it, until a payroll used it |
| DELETE | `/api/payroll/employees/{id}/salaries/{salary}/` | Only one that no payroll used |
| GET | `/api/payroll/employees/{id}/payslips/` | Approved payrolls of the employee |
| GET, POST, PATCH, DELETE | `/api/payroll/advances/` | `ADV-…`. `status`, `open=true` (paid, with something left), `employee`, `branch`. Body: `employee`, `date`, `amount`, `instalment`, `first_month`, `reason`. Changed only while `requested` |
| POST | `…/advances/{id}/approve/`, `reject/`, `cancel/` | `{ "reason" }`, required for `reject` |
| POST | `…/advances/{id}/pay/` | `{ "account", "date" }` |
| POST | `…/advances/{id}/repay/`, `…/repayments/{repayment}/cancel/` | Cash that came back: `{ "account", "date", "amount" }`, and taking it back |
| GET, POST, DELETE | `/api/payroll/runs/` | `PAY-…`. `POST` `{ "branch", "month" }` makes a draft with every employee of the branch |
| PATCH | `…/runs/{id}/lines/` | `{ "lines": [ { "id", "days", "addition", "addition_note", "deduction", "deduction_note", "advance" } ] }`: only the lines that change |
| POST | `…/runs/{id}/refresh/`, `submit/`, `return/`, `approve/`, `pay/`, `cancel-payment/`, `cancel/` | The steps. `return`, `cancel-payment` and `cancel` take `{ "reason" }`; `pay` takes `{ "account", "date" }` |
| GET | `/api/payroll/runs/summary/` | This month by branch, the last 12 months, and what waits for this user |

| Permission | CompanyAdmin | AccountingManager | Accountant | BranchManager | Auditor |
| --- | --- | --- | --- | --- | --- |
| Employees and salaries | edit | edit | read | names only | read |
| Advances | ask, approve, pay | ask, pay | ask, pay | ask | read |
| Payroll | write, approve, pay | write, pay | write, pay | no | read |

Each line of a payroll may carry `warnings`: `loan_over_tenth` and `over_half`, the limits of the Saudi labour law. A step that no longer fits the status returns `409`.

## Import from Excel

`kind` is `products`, `partners` or `stock`. It needs the permission to create such a record. Design: [ADR-0012](../adr/0012-import-from-excel.md).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/imports/{kind}/template/?lang=ar\|en` | The empty `.xlsx` file, with a second sheet that explains the columns |
| POST | `/api/imports/{kind}/` | `multipart/form-data`: `file` (`.xlsx`, 5 MB, 2000 rows), `save` (default `false`: only check). For `stock` also `warehouse` and `date` |

The reply of both steps: `total`, `new`, `updated`, `error_count`, `errors` (the first 200: `row`, `column`, `message`), `ignored_columns`, `new_categories`, `saved`, and `document`, the draft receipt of opening stock. With an error in any row nothing is saved, and the reply is still `200` with `saved: false`. A file that cannot be read, without a needed column or without a row, returns `400` with `file`.

## AI Assistant

Document Q&A over uploaded PDF/DOCX files. Any company user; documents are company-scoped. Processing needs the AI packages; `ask` also needs a local Ollama server.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/ai-assistant/documents/` | List documents. |
| POST | `/api/ai-assistant/documents/` | Upload (`multipart/form-data`: `file` = PDF or DOCX, max 20 MB by default; `notes` optional). Returns status `uploaded`. |
| GET | `/api/ai-assistant/documents/{id}/` | Retrieve. |
| DELETE | `/api/ai-assistant/documents/{id}/` | Delete document, chunks and index. |
| POST | `/api/ai-assistant/documents/{id}/process/` | Extract text, chunk, embed and index. Returns the document (`status`: `processing` → `ready` / `failed`). |
| GET | `/api/ai-assistant/documents/{id}/chunks/` | Extracted chunks `{id, chunk_index, text, page_number, char_start, char_end}`. |
| POST | `/api/ai-assistant/documents/{id}/search/` | Semantic search. Body `{"query": "...", "top_k": 5}` → `[{score, chunk}]`. |
| POST | `/api/ai-assistant/documents/{id}/keyword-search/` | Keyword search. Body `{"query": "...", "top_k": 5}` → `[{chunk_id, chunk_index, page_number, text, score, method}]`. |
| POST | `/api/ai-assistant/documents/{id}/ask/` | Question answering. Body `{"question": "...", "top_k": 5}` → `{answer, citations: [{chunk_id, chunk_index, page_number, text, score}]}`. |

Document fields: `id`, `company`, `uploaded_by`, `file` (URL), `original_filename`, `file_type`, `file_size`, `status` (`uploaded`, `processing`, `ready`, `failed`), `notes`, `chunks_count`, `created_at`, `updated_at`.

---

## Analytics (Ask Wethaq)

Questions about the ERP data in Arabic or English, answered by read-only tools. The caller's company, branch and roles decide what a tool may read. Fields of the reply: `frontend/docs/ask-api-contract.md`; status codes and `reason_code`: `docs/04-design/architecture.md` §8.

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| POST | `/api/analytics/ask/` | AIUser | Body `{"question": "...", "conversation_id"?, "candidate_id"?}`. 200 with an `outcome`: `answered`, `clarification`, `refused`, `not_available` or `failed`. Can take up to 120 s |
| GET | `/api/analytics/conversations/` | AIUser | The caller's own conversations, in pages: `{id, title, turn_count, created_at}` |
| GET | `/api/analytics/conversations/{id}/` | AIUser (owner) | The turns, each as `ask/` replied |
| GET | `/api/analytics/tools/` | AIUser | Names, descriptions and parameters of the tools |
| GET | `/api/analytics/traces/` | AIAdmin | Questions of the company, in pages. Filters: `outcome`, `user`, `start_date`, `end_date` |
| GET | `/api/analytics/traces/{id}/` | AIAdmin | One question with the plans of the model, tool calls, facts and timings |

---

## System administration

For system administrators only (`core.system.manage`, [ADR-0019](../adr/0019-system-administration.md)). Everybody else gets `403`. The user needs no company.

| Method | Path | Body or description |
| --- | --- | --- |
| GET | `/api/system/companies/` | Every company: `id`, `name`, `tax_number`, `commercial_record`, `email`, `phone`, `website`, `address`, `currency`, `currency_fixed`, `branches`, `users` (active ones), `created_at` |
| POST | `/api/system/companies/` | `name`, `branch_name`, `admin_name`, `admin_email`, `admin_password`, and the optional details above. Creates the company with its chart of accounts, its first branch and its company admin, or nothing (`400` with the field) |
| GET, PATCH | `/api/system/companies/{id}/` | The details, legal ones too. `currency` (SAR, EGP, AED, QAR, MAD, EUR or USD) is refused with `400` once something is posted ([ADR-0020](../adr/0020-currency-of-a-company.md)). No delete |
| GET, POST | `/api/system/companies/{id}/years/` | Financial years: `name`, `start_date`, `end_date`, `is_closed`. Years of one company share no day |
| PATCH | `/api/system/years/{id}/` | The same fields. Nothing is posted on a day of a closed year |
| GET | `/api/system/companies/{id}/numbers/` | For each branch and `kind` (`sales`, `purchases`, `receipts`, `payouts`): `next` and `text`, the number as it stands on the document |
| PUT | `/api/system/companies/{id}/numbers/` | `branch`, `kind`, `next`. A number below the present one is refused (`400`) |
| POST | `/api/system/docs/` | `path` of the API reference, valid for an hour; `null` when it is off |

System and company admins are users: `/api/auth/users/?user_type=system_admin`. The first system admin is made on the server with `python manage.py createsuperuser`.

---

## System endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health/` | public | `{"status": "ok"}` — load balancer health check. |
| GET | `/` | public | `{"name": "Wethaq ERP API", "status": "ok"}`. |
| GET | `/api/schema/` | public in DEBUG; in production a system admin, or the signed link of `POST /api/system/docs/` | OpenAPI 3 schema (YAML; `?format=json` for JSON). |
| GET | `/api/docs/` | same | Swagger UI. |
| GET | `/api/redoc/` | same | ReDoc. |

In production the docs can be removed entirely with `API_DOCS_ENABLED=False`.
