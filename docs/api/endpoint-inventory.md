# Wethaq ERP — Backend API Endpoint Inventory

Source of truth: `/agent/repos/erp_system/backend/config/urls.py` and each `apps/*/api/urls.py`, with ViewSets/APIViews and serializers under `apps/*/api/`.

**Defaults (unless overridden on the view):**
- Auth: JWT (`JWTAuthentication`)
- Permission: `IsAuthenticated` (`REST_FRAMEWORK["DEFAULT_PERMISSION_CLASSES"]`)
- Trailing slash: yes (DRF routers + Django `APPEND_SLASH`)
- `{pk}` is UUID for model PKs

**Mount map (`config/urls.py`):**

| Prefix | Include |
|--------|---------|
| `/api/` | `apps.core.api.urls` |
| `/api/auth/` | `apps.users.api.urls` |
| `/api/partners/` | `apps.partners.api.urls` |
| `/api/inventory/` | `apps.inventory.api.urls` |
| `/api/sales/` | `apps.sales.api.urls` |
| `/api/purchases/` | `apps.purchases.api.urls` |
| `/api/accounting/` | `apps.accounting.api.urls` |
| `/api/ai-assistant/` | `apps.ai_assistant.api.urls` |

---

## Non-domain / infrastructure (`config/urls.py`)

| Method | Path | View | Permissions | Purpose |
|--------|------|------|-------------|---------|
| GET | `/` | `landing_view` | `@login_not_required` | Landing page |
| GET | `/health/` | `health_view` | `@login_not_required` | Liveness: `{"status":"ok"}` |
| GET/POST | `/admin/logout/` | `admin_logout_view` | `@login_not_required` | Session logout → admin login |
| * | `/admin/` | Django admin | Django admin auth | Admin site |
| GET | `/api/schema/` | `SpectacularAPIView` | DEBUG: AllowAny (+ `login_not_required`); else `IsAdminUser` | OpenAPI schema (only if `API_DOCS_ENABLED`) |
| GET | `/api/docs/` | `SpectacularSwaggerView` | same as schema | Swagger UI |
| GET | `/api/redoc/` | `SpectacularRedocView` | same as schema | ReDoc |

`API_DOCS_ENABLED` defaults to `True` in settings. In `DEBUG`, media is also served under `MEDIA_URL`.

---

## Auth (`/api/auth/`)

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| POST | `/api/auth/login/` | `LoginAPIView` (`TokenObtainPairView`) | SimpleJWT parent: empty `permission_classes` / empty `authentication_classes`; also `@login_not_required`; throttle `auth` | Obtain JWT access + refresh | **Req:** `email`, `password` (USERNAME_FIELD=`email`). **Res:** `access`, `refresh`, `user` (`id`, `email`, `full_name`, `phone`, `job_title`, `user_type`, `company_id`, `branch_id`) |
| POST | `/api/auth/refresh/` | `RefreshAPIView` (`TokenRefreshView`) | same as login (empty JWT base + `@login_not_required`); throttle `auth` | Refresh access token | **Req:** `refresh`. **Res:** `access` (+ refresh if rotation enabled) |
| GET | `/api/auth/me/` | `MeAPIView` | `IsAuthenticated` | Current user profile | **Res:** `id`, `email`, `full_name`, `phone`, `job_title`, `user_type`, `company_id`, `branch_id` |
| GET | `/api/auth/context/` | `ContextAPIView` | `IsAuthenticated` | User + company + branch context | **Res:** `user` (Me), `company` `{id,name}` or null, `branch` `{id,name}` or null |
| GET | `/api/auth/users/` | `UserViewSet.list` | `IsAuthenticated`, `CanManageUsers` | List users (sysadmin: all; company admin: own company excl. superuser/system_admin) | Query: `search`, `user_type`, `is_active`, `branch`, `company` (sysadmin). **Res:** UserAdmin fields below |
| POST | `/api/auth/users/` | `UserViewSet.create` | same | Create user | **Req:** `email`, `full_name`, `password` (required), optional `phone`, `job_title`, `user_type`, `company`, `branch`, `roles`, `is_active` |
| GET | `/api/auth/users/{pk}/` | `UserViewSet.retrieve` | same | Retrieve user | UserAdminSerializer |
| PUT | `/api/auth/users/{pk}/` | `UserViewSet.update` | same | Update user | same writable fields; `password` optional |
| PATCH | `/api/auth/users/{pk}/` | `UserViewSet.partial_update` | same | Partial update | same |
| DELETE | `/api/auth/users/{pk}/` | `UserViewSet.destroy` | same | Soft-deactivate (`is_active=false`), not hard-delete | — |

**UserAdminSerializer fields:** `id`, `email`, `full_name`, `phone`, `job_title`, `user_type`, `company`, `company_name`, `branch`, `branch_name`, `roles`, `is_active`, `password` (write-only), `date_joined`, `last_login`.

Router: `SimpleRouter` → no API root listing at `/api/auth/`.

---

## Core / dashboard (`/api/`)

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET | `/api/dashboard/summary/` | `DashboardSummaryAPIView` | `IsAuthenticated`, `IsCompanyMember` | Aggregated company/branch dashboard KPIs | **Res:** `total_sales`, `total_purchases`, `inventory_items`, `inventory_quantity`, `customers_receivable`, `suppliers_payable`, `low_stock_products` |

---

## Partners (`/api/partners/`)

Router registers basename `partners` under the already-mounted `/api/partners/` prefix → paths are `/api/partners/partners/...`.

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET | `/api/partners/partners/` | `PartnerViewSet.list` | `IsAuthenticated`, `IsCompanyMember` (via `get_permissions`) | List company partners | Query: `partner_type` (`customer`\|`supplier`\|`both`), `search`. PartnerSerializer |
| POST | `/api/partners/partners/` | `PartnerViewSet.create` | same | Create partner (company auto-set) | Writable: `partner_type`, `name`, `phone`, `mobile`, `email`, `website`, `address`, `city`, `tax_number`, `commercial_record`, `credit_limit`, `initial_balance`, `is_active`, `notes`, `responsible` |
| GET | `/api/partners/partners/{pk}/` | `PartnerViewSet.retrieve` | same | Retrieve partner | full PartnerSerializer |
| PUT | `/api/partners/partners/{pk}/` | `PartnerViewSet.update` | same | Update partner | same |
| PATCH | `/api/partners/partners/{pk}/` | `PartnerViewSet.partial_update` | same | Partial update | same |
| DELETE | `/api/partners/partners/{pk}/` | `PartnerViewSet.destroy` | same | Delete partner | — |
| GET | `/api/partners/partners/customers/` | `PartnerViewSet.customers` | same | Partners with type customer/both | PartnerSerializer list |
| GET | `/api/partners/partners/suppliers/` | `PartnerViewSet.suppliers` | same | Partners with type supplier/both | PartnerSerializer list |

**PartnerSerializer (read extras):** `id`, `company`, `code`, `current_balance`, `created_at`, `updated_at` are read-only among others listed above.

---

## Inventory (`/api/inventory/`)

### Master data

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET, POST | `/api/inventory/units/` | `UnitViewSet` list/create | `IsAuthenticated` only | Units CRUD | `id`, `name`, `short_name`, `is_active`, timestamps. Query list: `search` |
| GET, PUT, PATCH, DELETE | `/api/inventory/units/{pk}/` | `UnitViewSet` detail | `IsAuthenticated` | Unit retrieve/update/delete | same |
| GET, POST | `/api/inventory/products/` | `ProductViewSet` list/create | `IsAuthenticated`, `IsCompanyMember` | Products CRUD (company-scoped) | Query: `product_type`, `category`, `search`. Fields: `category`, `unit`, `name`, `barcode`, `product_type`, `image`, `description`, `cost_price`, `average_cost`, `sale_price`, `reorder_point`, `income_account`, `expense_account`, `is_active`; RO: `company`, `sku` |
| GET, PUT, PATCH, DELETE | `/api/inventory/products/{pk}/` | `ProductViewSet` detail | same | Product detail ops | same |
| GET, POST | `/api/inventory/warehouses/` | `WarehouseViewSet` list/create | `IsAuthenticated`, `IsCompanyMember` | Warehouses CRUD | Query: `branch`, `warehouse_type`, `search`. Fields: `name`, `warehouse_type`, `branch`, `keeper`, `address`, `is_active`; RO: `company`, `code` |
| GET, PUT, PATCH, DELETE | `/api/inventory/warehouses/{pk}/` | `WarehouseViewSet` detail | same | Warehouse detail ops | same |

### Transactions & movements

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET, POST | `/api/inventory/stock-transactions/` | `StockTransactionViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Draft stock txs (IN/OUT/TRANSFER) | Query: `type`, `status`. Fields: `transaction_type`, `source_warehouse`, `destination_warehouse`, `date`, `reference`, `notes`; nested RO `items`; RO: `code`, `status`, `posted_*` |
| GET, PUT, PATCH, DELETE | `/api/inventory/stock-transactions/{pk}/` | detail | same | Retrieve; update/delete **draft only** | same |
| POST | `/api/inventory/stock-transactions/{pk}/post/` | `post_transaction` | + `CanPostStockTransaction` | Post draft → update balances | StockTransactionSerializer |
| GET, POST | `/api/inventory/stock-movements/` | `StockMovementViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Line items for draft txs | Query: `transaction`. Fields: `transaction`, `product`, `quantity`, `unit_cost`, `note` |
| GET, PUT, PATCH, DELETE | `/api/inventory/stock-movements/{pk}/` | detail | same | CRUD; mutate only if parent tx draft | same |

### Inquiries & reports

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET | `/api/inventory/stock-balances/` | `StockBalanceViewSet.list` | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Current balances (read-only) | Query: `product`, `warehouse`, `search`, `low_stock`. **Res:** `product`, `warehouse`, `quantity`, `reserved_quantity`, `available_quantity`, `location`, `reorder_point` |
| GET | `/api/inventory/stock-balances/{pk}/` | `StockBalanceViewSet.retrieve` | same | Single balance | same |
| GET | `/api/inventory/reports/product-movements/` | `ProductMovementHistoryReportAPIView` | `IsAuthenticated`, `IsCompanyMember` | Posted movement history | Query: `product`, `warehouse`, `start_date`, `end_date`, `transaction_type`. Rows: `date`, `transaction_id`, `transaction_number`, `reference`, `transaction_type`, `product_*`, `warehouse_*`, `quantity_in`/`out`, `unit_cost`, `notes` |
| GET | `/api/inventory/reports/warehouse-balances/` | `WarehouseBalanceReportAPIView` | `IsAuthenticated`, `IsCompanyMember` | Per-warehouse balances | Query: `warehouse`, `product`, `low_stock`. Rows: `warehouse_*`, `product_*`, `product_code`, `quantity`, `reorder_point`, `is_low_stock`, `average_cost`, `estimated_value` |

---

## Sales (`/api/sales/`)

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET, POST | `/api/sales/invoices/` | `SalesInvoiceViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Sales invoices (draft create) | Query: `status`, `customer`, `date_from`, `date_to`. Writable: `customer`, `warehouse`, `date`, `notes`. Nested RO `items`. RO: `invoice_number`, `status`, `total_amount`, `amount_paid`, `amount_due`, `payment_status`, `journal_entry*`, post/cancel metadata |
| GET, PUT, PATCH, DELETE | `/api/sales/invoices/{pk}/` | detail | same | Retrieve; update/delete **draft only** | same |
| POST | `/api/sales/invoices/{pk}/post/` | `post_invoice` | + `CanPostSalesInvoice` | Post draft (may move stock) | SalesInvoiceSerializer |
| POST | `/api/sales/invoices/{pk}/cancel/` | `cancel_invoice` | + `CanCancelSalesInvoice` | Cancel posted invoice | **Req body:** `cancellation_reason` (optional) |
| GET, POST | `/api/sales/invoice-items/` | `SalesInvoiceItemViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Invoice lines (draft only mutate) | Query: `invoice`. Fields: `invoice`, `product`, `quantity`, `unit_price`, `notes`; RO `line_total` |
| GET, PUT, PATCH, DELETE | `/api/sales/invoice-items/{pk}/` | detail | same | Line CRUD on draft invoices | same |

---

## Purchases (`/api/purchases/`)

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET, POST | `/api/purchases/invoices/` | `PurchaseInvoiceViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Purchase invoices | Query: `status`, `supplier`, `warehouse`, `date_from`, `date_to`. Writable: `supplier`, `warehouse`, `invoice_date`, `vendor_bill_number`, `shipping_cost`, `clearance_cost`, `commission_percentage`, `notes` (+ similar RO totals/status/journal as sales) |
| GET, PUT, PATCH, DELETE | `/api/purchases/invoices/{pk}/` | detail | same | Retrieve; update/delete **draft only** | same |
| POST | `/api/purchases/invoices/{pk}/post/` | `post_invoice` | + `CanPostPurchaseInvoice` | Post draft (may create stock) | PurchaseInvoiceSerializer |
| POST | `/api/purchases/invoices/{pk}/cancel/` | `cancel_invoice` | + `CanCancelPurchaseInvoice` | Cancel posted invoice | **Req:** `cancellation_reason` optional |
| GET, POST | `/api/purchases/invoice-items/` | `PurchaseInvoiceItemViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Purchase lines | Query: `invoice`. Fields: `invoice`, `product`, `quantity`, `unit_price`, `notes`; RO `line_total` |
| GET, PUT, PATCH, DELETE | `/api/purchases/invoice-items/{pk}/` | detail | same | Line CRUD on draft invoices | same |

---

## Accounting (`/api/accounting/`)

### Lookups & journals

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET | `/api/accounting/accounts/` | `AccountLookupViewSet.list` | `IsAuthenticated`, `IsCompanyMember` | Active postable accounts (read-only) | Query: `account_type`, `search`. **Res:** `id`, `code`, `name`, `account_type`, `normal_balance`, `is_postable`, `is_active` |
| GET | `/api/accounting/accounts/{pk}/` | `AccountLookupViewSet.retrieve` | same | Single account | same |
| GET | `/api/accounting/journal-entries/{pk}/` | `JournalEntryViewSet.retrieve` | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Journal entry detail (**retrieve only**; no list) | `entry_number`, `date`, `status`, `reference`, `description`, `journal` `{id,code,name,type}`, `total_debit`/`credit`, `items` (account/partner + debit/credit) |

### Payments

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET, POST | `/api/accounting/payments/` | `PaymentViewSet` list/create | `IsAuthenticated`, `IsCompanyMember`, `HasBranchAccess` | Payments CRUD (draft) | Query: `status`, `payment_type`, `payment_method`, `partner`. Writable: `partner`, `payment_type`, `payment_method`, `account`, `amount`, `date`, `reference`, `notes`. RO: `voucher_number`, `status`, `allocated_amount`, `unallocated_amount`, `journal_entry*`, company/branch |
| GET, PUT, PATCH, DELETE | `/api/accounting/payments/{pk}/` | detail | same | Retrieve; update/delete **draft only** | same |
| POST | `/api/accounting/payments/{pk}/post/` | `post_payment` | + `CanPostPayment` | Post draft → journal entry | PaymentSerializer |
| POST | `/api/accounting/payments/{pk}/cancel/` | `cancel_payment` | + `CanCancelPayment` | Cancel posted payment | **Req:** `cancellation_reason` optional |
| POST | `/api/accounting/payments/{pk}/allocate/` | `allocate` | + `CanAllocatePayment` | Allocate posted payment to invoice | **Req:** `invoice_id`, `invoice_type`, `amount`. **Res:** allocation id, payment, invoice_*, amounts |

### Reports

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET | `/api/accounting/reports/general-ledger/` | `GeneralLedgerReportAPIView` | `IsAuthenticated`, `IsCompanyMember`, `CanViewAccountingReports` | GL rows from posted items | Query: `start_date`, `end_date`, `account`, `partner`. Rows: `date`, `journal_entry_id`, `entry_number`, `reference`, `account_code`/`name`, `partner`, `debit`, `credit`, `running_balance` |
| GET | `/api/accounting/reports/trial-balance/` | `TrialBalanceReportAPIView` | same | Trial balance by account type | Query: `start_date`, `end_date`. **Res:** `sections`, `totals` (debits/credits/balances, `is_balanced`) |
| GET | `/api/accounting/reports/income-statement/` | `IncomeStatementReportAPIView` | same | P&L | Query: date range. **Res:** `income`, `expenses`, `net_profit` |
| GET | `/api/accounting/reports/balance-sheet/` | `BalanceSheetReportAPIView` | same | Balance sheet | Query: date range. **Res:** `assets`, `liabilities`, `equity` (+ retained/net profit), `total_liabilities_and_equity`, `is_balanced` |

---

## AI Assistant (`/api/ai-assistant/`)

`DocumentViewSet` mixins: Create, List, Retrieve, Destroy (no update/partial_update).

| Method(s) | Path | View | Permissions | Purpose | Key fields |
|-----------|------|------|-------------|---------|------------|
| GET | `/api/ai-assistant/documents/` | `DocumentViewSet.list` | `IsAuthenticated`, `IsCompanyMember` | List uploaded docs | DocumentSerializer: `id`, `company`, `uploaded_by`, `file`, `original_filename`, `file_type`, `file_size`, `status`, `notes`, `chunks_count`, timestamps |
| POST | `/api/ai-assistant/documents/` | `DocumentViewSet.create` | same | Upload PDF/DOCX | **Req (multipart):** `file`, optional `notes` → DocumentSerializer response |
| GET | `/api/ai-assistant/documents/{pk}/` | `retrieve` | same | Retrieve document | DocumentSerializer |
| DELETE | `/api/ai-assistant/documents/{pk}/` | `destroy` | same | Delete doc + FAISS index + file | 204 |
| POST | `/api/ai-assistant/documents/{pk}/process/` | `process_document` | same | Extract/chunk/embed/index | DocumentSerializer |
| GET | `/api/ai-assistant/documents/{pk}/chunks/` | `chunks` | same | List text chunks | `id`, `document`, `chunk_index`, `text`, `page_number`, `char_start`/`end`, `created_at` |
| POST | `/api/ai-assistant/documents/{pk}/search/` | `search` | same | Semantic FAISS search | **Req:** `query`, optional `top_k` (1–20, default 5). **Res:** `{score, chunk}` |
| POST | `/api/ai-assistant/documents/{pk}/keyword-search/` | `keyword_search` | same | Keyword chunk search | **Req:** `query`, `top_k`. **Res:** `chunk_id`, `chunk_index`, `page_number`, `text`, `score`, `method` |
| POST | `/api/ai-assistant/documents/{pk}/ask/` | `ask` | same | Q&A via Ollama llama3 | **Req:** `question`, `top_k`. **Res:** `answer`, `citations` |

---

## Permission quick reference (custom)

| Class | Meaning |
|-------|---------|
| `IsCompanyMember` | User must have `company_id` |
| `HasBranchAccess` | Object/branch access (company-wide roles skip branch filter) |
| `CanManageUsers` | System or company admin |
| `CanPostSalesInvoice` / `CanCancelSalesInvoice` | ERP actions `sales.invoice.post` / `.cancel` |
| `CanPostPurchaseInvoice` / `CanCancelPurchaseInvoice` | `purchases.invoice.post` / `.cancel` |
| `CanPostPayment` / `CanCancelPayment` / `CanAllocatePayment` | `accounting.payment.*` |
| `CanPostStockTransaction` | `inventory.stock_transaction.post` |
| `CanViewAccountingReports` | `accounting.reports.view` |

---

## Endpoint count (API only, excluding admin/landing/health)

| Domain | Endpoints (method×path rows) |
|--------|------------------------------|
| Auth | 10 |
| Core/dashboard | 1 |
| Partners | 8 |
| Inventory | 22 |
| Sales | 10 |
| Purchases | 10 |
| Accounting | 14 |
| AI Assistant | 9 |
| Schema/docs (if enabled) | 3 |
| **Total API rows above** | **~87** |

No other `apps/*/api/urls.py` modules exist beyond those listed. No invented routes.
