# Backend Service Business Workflows (Source-Verified)

**Repo:** `/agent/repos/erp_system`  
**Scope:** Service-layer workflows under `backend/apps/*/services/` plus core dashboard API logic and roles/permissions.  
**Rule:** Only behaviors visible in source. No invented features.

**Implementation legend**

| Label | Meaning |
| --- | --- |
| **Implemented** | End-to-end path exists in services (+ callers in API/admin where noted) |
| **Partial** | Core path exists but with gaps, side-effect caveats, or missing related ops |
| **Not present** | Referenced by model/status only; no service method |

---

## 1. Roles & permissions

### 1.1 Roles — `backend/apps/users/roles.py`

**System role group names (`SYSTEM_ROLES`):**

| Constant | Name |
| --- | --- |
| `ROLE_COMPANY_ADMIN` | `CompanyAdmin` |
| `ROLE_BRANCH_MANAGER` | `BranchManager` |
| `ROLE_SALES_USER` | `SalesUser` |
| `ROLE_SALES_MANAGER` | `SalesManager` |
| `ROLE_PURCHASE_USER` | `PurchaseUser` |
| `ROLE_PURCHASE_MANAGER` | `PurchaseManager` |
| `ROLE_INVENTORY_USER` | `InventoryUser` |
| `ROLE_INVENTORY_MANAGER` | `InventoryManager` |
| `ROLE_ACCOUNTANT` | `Accountant` |
| `ROLE_ACCOUNTING_MANAGER` | `AccountingManager` |
| `ROLE_AUDITOR` | `Auditor` |
| `ROLE_AI_USER` | `AIUser` |
| `ROLE_AI_ADMIN` | `AIAdmin` |

**Company-wide (no branch filter):** `CompanyAdmin`, `AccountingManager`, `Auditor` (`COMPANY_WIDE_ROLES`). Superuser / `system_admin` / `company_admin` user types also get company-wide access via helpers.

**Default roles by `user_type` (`USER_TYPE_DEFAULT_ROLES`):**

- `company_admin` → `CompanyAdmin`
- `branch_manager` → `BranchManager`

**ERP action gates (`ROLE_ACTIONS`) — used by API action permissions:**

| Action key | Allowed roles |
| --- | --- |
| `sales.invoice.post` | CompanyAdmin, SalesManager |
| `sales.invoice.cancel` | CompanyAdmin, SalesManager, AccountingManager |
| `purchases.invoice.post` | CompanyAdmin, PurchaseManager |
| `purchases.invoice.cancel` | CompanyAdmin, PurchaseManager, AccountingManager |
| `accounting.payment.post` | CompanyAdmin, Accountant, AccountingManager |
| `accounting.payment.cancel` | CompanyAdmin, AccountingManager |
| `accounting.payment.allocate` | CompanyAdmin, Accountant, AccountingManager |
| `inventory.stock_transaction.post` | CompanyAdmin, InventoryManager |
| `accounting.reports.view` | CompanyAdmin, Accountant, AccountingManager, Auditor |

Comment in code: Django model permissions in `ROLE_MODEL_PERMISSIONS` drive the **admin site only**; API privileged actions use `ROLE_ACTIONS`. No role gets `delete` or users/auth model permissions; deletion and user management stay with superusers / admin helpers.

**Helpers used across apps:** `has_role`, `has_erp_action_permission`, `has_company_wide_access`, `branch_filter_q` / `scope_queryset_to_user_branch`, `user_can_access_branch_object`, `can_manage_users`, `set_user_roles`, `sync_role_groups`.

### 1.2 API permission classes — `backend/apps/users/api/permissions.py`

| Class | Behavior |
| --- | --- |
| `IsCompanyMember` | Auth + `user.company_id`; object must match company (invoice/transaction fallbacks) |
| `HasBranchAccess` | Company member; object branch via `user_can_access_branch_object` unless company-wide |
| `HasERPActionPermission` | `has_erp_action_permission(user, self.action)` |
| `CanPostSalesInvoice` | `sales.invoice.post` |
| `CanCancelSalesInvoice` | `sales.invoice.cancel` |
| `CanPostPurchaseInvoice` | `purchases.invoice.post` |
| `CanCancelPurchaseInvoice` | `purchases.invoice.cancel` |
| `CanPostPayment` | `accounting.payment.post` |
| `CanCancelPayment` | `accounting.payment.cancel` |
| `CanAllocatePayment` | `accounting.payment.allocate` |
| `CanPostStockTransaction` | `inventory.stock_transaction.post` |
| `CanViewAccountingReports` | `accounting.reports.view` |
| `CanManageUsers` | `can_manage_users`; object: system admin any user; company admin only same company, not superuser/system_admin |

---

## 2. Sales — `SalesService`

**File:** `backend/apps/sales/services/sales_service.py`  
**Callers:** `sales/api/views/invoices.py`, `sales/admin.py`

### 2.1 Post sales invoice — `SalesService.post_invoice(invoice, user=None)`

| Aspect | Source behavior |
| --- | --- |
| **Entry** | `post_invoice` (`@transaction.atomic`) |
| **Preconditions** | `invoice.status == "draft"`; has items; `total_amount > 0`; for non-service stock lines, `warehouse_id` required |
| **Side effects** | If any stockable lines (`product_type != "service"`): create `StockTransaction` type `OUT` (reference=`invoice_number`), `StockService.create_movement` per line with `unit_cost=product.average_cost`, then `StockService.post_transaction`. Always: `AccountingService.create_sales_invoice_entry`, link `invoice.journal_entry`, set `posted_by`/`posted_at` |
| **Status** | `draft` → `posted` |
| **Sequences** | Invoice number already from model save (`SINV-` / `sinv_branch_{branch_id}`). Stock TX code on create (`OUT-`). Journal entry number on JE save (`{journal.code}-`) |
| **Errors** | `ValueError`: not draft; empty; total ≤ 0; warehouse missing for stock items. Propagates stock/accounting errors (insufficient stock, missing accounts, duplicate JE, etc.) |
| **Implemented?** | **Implemented** (service-only invoices skip stock TX) |

**Accounting lines (via `AccountingService.create_sales_invoice_entry`):** Dr AR `1003` / Cr Revenue `4001` for `total_amount`; if COGS from non-service lines’ `average_cost` > 0: Dr COGS `5001` / Cr Inventory `1004`. Journal code `SAL`.

### 2.2 Cancel sales invoice — `SalesService.cancel_invoice(invoice, user=None, reason="")`

| Aspect | Source behavior |
| --- | --- |
| **Entry** | `cancel_invoice` (`@transaction.atomic`) |
| **Preconditions** | Status must be `posted` (rejects `draft`, `cancelled`, other); must have `journal_entry_id` |
| **Side effects** | If stockable items: find original posted `OUT` TX by company + reference=`invoice_number`; create reversal `IN` TX (`REV-{invoice_number}`) copying quantities/costs; post via `StockService`. Always: create reversing JE (swap debit/credit), `reversal_entry.post()`; `PaymentAllocationService.release_for_invoice`; set cancel audit fields |
| **Status** | `posted` → `cancelled`. Original JE and original stock TX remain `posted` (reversals are new documents) |
| **Errors** | `ValueError` for wrong status / missing JE / original stock TX not found / original JE not posted |
| **Implemented?** | **Implemented** |

---

## 3. Purchases — `PurchaseService`

**File:** `backend/apps/purchases/services/purchase_service.py`  
**Callers:** `purchases/api/views/invoices.py`, `purchases/admin/purchase_invoice_admin.py`

### 3.1 Post purchase invoice — `PurchaseService.post_invoice(invoice, user=None)`

| Aspect | Source behavior |
| --- | --- |
| **Entry** | `post_invoice` (`@transaction.atomic`) |
| **Preconditions** | `status == 'draft'`; non-empty items; after cost allocation, `allocated_stock_value == invoice.total_amount` (exact 2-decimal match) |
| **Side effects** | Recalculate `total_amount` = Σ line_total + shipping + clearance; allocate landed costs into per-line unit costs (proportional extra; last line absorbs remainder); create `StockTransaction` `IN` for **all** items (no service filter); movements with allocated unit costs; `StockService.post_transaction` (updates balances + weighted average cost); `AccountingService.create_purchase_invoice_entry`; link JE; set posted audit fields |
| **Status** | `draft` → `posted` |
| **Sequences** | Invoice `PINV-` on model save; stock `IN-`; JE via PUR journal |
| **Errors** | `ValueError`: not draft; empty; landed-cost allocation not exact. Accounting: zero total; duplicate JE; missing accounts |
| **Implemented?** | **Implemented** |

**Accounting:** Dr Inventory `1004` / Cr AP `2001` for full `total_amount`. Journal `PUR`.

**Note vs sales:** Purchase always creates stock for every line; sales skips `product_type == "service"`.

### 3.2 Cancel purchase invoice — `PurchaseService.cancel_invoice(...)`

| Aspect | Source behavior |
| --- | --- |
| **Entry** | `cancel_invoice` (`@transaction.atomic`) |
| **Preconditions** | Must be `posted` with `journal_entry_id` |
| **Side effects** | Find original posted `IN` by reference; create `OUT` reversal `REV-{invoice_number}`; post stock; reverse JE; `release_for_invoice`; cancel audit fields |
| **Status** | `posted` → `cancelled` |
| **Errors** | Same pattern as sales cancel |
| **Implemented?** | **Implemented** |

---

## 4. Inventory — `StockService`

**File:** `backend/apps/inventory/services/stock_service.py`  
**Callers:** sales/purchase services; `inventory/api/views/stock_transactions.py`; `inventory/admin.py`

### 4.1 Create movement — `StockService.create_movement(...)`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | Parent TX `status == 'draft'` |
| **Side effects** | Creates `StockMovement` |
| **Errors** | `ValueError` if non-draft |
| **Implemented?** | **Implemented** |

### 4.2 Post stock transaction — `StockService.post_transaction(transaction_obj, user=None)`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | TX `draft`; has items |
| **Side effects by type** | **IN:** lock/create `StockBalance` on `source_warehouse`, `+= quantity`; if `unit_cost > 0`, update product weighted `average_cost`. **OUT:** available = qty − reserved; reject if insufficient; `-= quantity` (average cost unchanged). **TRANSFER:** require destination; check source available; source `-=`, destination `+=` |
| **Status** | `draft` → `posted` (+ `posted_by`/`posted_at`) |
| **Accounting** | **None** in this service. Model has optional `journal_entry` FK; posting stock alone does not create a JE |
| **Errors** | Not draft; empty; insufficient stock; missing destination for TRANSFER; unsupported type |
| **Implemented?** | **Implemented** for IN/OUT/TRANSFER post |

### 4.3 Cancel stock transaction

| Aspect | Source behavior |
| --- | --- |
| **Status choices** | Model includes `cancelled` |
| **Service** | **Not present** — no `cancel` / reverse method in `StockService` |

### 4.4 Reservation

`reserved_quantity` is read on OUT/TRANSFER availability checks. **No service method writes** `reserved_quantity` (defaults to 0 on create). **Partial** field usage.

### 4.5 Inventory reports — `inventory/services/reports.py`

| Service | Entry | Behavior | Implemented? |
| --- | --- | --- | --- |
| `ProductMovementHistoryReportService.rows` | Read-only | Posted movements → in/out rows; TRANSFER emits two rows | **Implemented** |
| `WarehouseBalanceReportService.rows` | Read-only | Balances + `estimated_value = qty * average_cost`; optional low-stock filter | **Implemented** |

---

## 5. Accounting

### 5.1 `AccountingService` — `accounting/services/accounting_service.py`

| Method | Purpose | Implemented? |
| --- | --- | --- |
| `_get_or_create_journal` | Ensure journal by company+code | **Implemented** |
| `_get_account_by_code` | `Account` by company+code, not deleted | **Implemented** |
| `create_purchase_invoice_entry` | PUR JE; Dr 1004 / Cr 2001; `entry.post()` | **Implemented** |
| `create_sales_invoice_entry` | SAL JE; AR/Revenue + optional COGS/Inventory; `entry.post()` | **Implemented** |
| `create_payment_journal_entry` | CSH/BNK JE by method; inbound/outbound lines; outbound checks cash `current_balance` | **Implemented** |

**Shared JE post side effects (`JournalEntry.post`):** status draft→posted; `clean`/`validate_balanced` (non-empty, debit=credit, non-zero). Entry number via `Sequence` key `journal_{company_id}_{journal.code}`, prefix `{code}-`.

**Hard-coded account codes used by services:** `1003` AR, `1004` Inventory, `2001` AP, `4001` Sales Revenue, `5001` COGS.

### 5.2 `PaymentService` — `accounting/services/payment_service.py`

**Callers:** `accounting/api/views.py`, `accounting/admin/payment_admin.py`

#### Post — `post_payment(payment, user=None)`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | `status == 'draft'`; no existing `journal_entry_id` |
| **Side effects** | `AccountingService.create_payment_journal_entry`; link JE; posted audit |
| **Status** | `draft` → `posted` |
| **Errors** | `ValidationError` (Arabic messages for draft-only / existing JE); plus account company/postable/asset checks; outbound insufficient cash balance |
| **Implemented?** | **Implemented** |

**JE shape:** Outbound: Dr AP / Cr cash-bank. Inbound: Dr cash-bank / Cr AR. Partner on partner lines.

#### Cancel — `cancel_payment(payment, user=None, reason="")`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | Must be `posted` with JE |
| **Side effects** | Reversal JE (`REV-{voucher_number}`); `PaymentAllocationService.release_for_payment`; cancel audit |
| **Status** | `posted` → `cancelled` |
| **Implemented?** | **Implemented** |

Voucher sequences (model save): inbound `REC-` / `receipt_branch_{branch_id}`; outbound `PAY-` / `payment_branch_{branch_id}`.

### 5.3 `PaymentAllocationService` — `accounting/services/payment_allocation_service.py`

**Caller allocate:** `accounting/api/views.py`

#### Allocate — `allocate_payment(payment_id, invoice_id, invoice_type, amount, *, company=None, branch=None)`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | `invoice_type` in `sales`\|`purchase`; amount > 0, ≤2 decimals; payment & invoice found (scoped); both `posted`; same company; same partner (`customer_id` / `supplier_id`); payment type matches (sales→inbound, purchase→outbound); amount ≤ `unallocated_amount` and ≤ `invoice.amount_due` |
| **Side effects** | Create `PaymentAllocation` (GFK); `invoice.amount_paid += amount` |
| **Status** | No payment/invoice status change; invoice `payment_status` property derives unpaid/partial/paid |
| **Errors** | `ValidationError` with field keys where applicable |
| **Implemented?** | **Implemented** |

#### Release — `release_for_payment` / `release_for_invoice`

| Aspect | Source behavior |
| --- | --- |
| **Side effects** | Subtract allocation amounts from `amount_paid`; `allocation.soft_delete()` |
| **Callers** | Payment/sales/purchase cancel paths |
| **Implemented?** | **Implemented** |

### 5.4 Reports — `accounting/services/reports.py`

| Service / method | Behavior | Implemented? |
| --- | --- | --- |
| `GeneralLedgerReportService.rows` | Posted JE items; optional dates/account/partner/branch via `branch_entry_q`; per-account running balance by `normal_balance` | **Implemented** |
| `FinancialReportService.trial_balance` | Posted items by account type; `is_balanced` on totals | **Implemented** |
| `FinancialReportService.income_statement` | Income − expense → `net_profit` | **Implemented** |
| `FinancialReportService.balance_sheet` | Assets/liab/equity to `end_date`; injects retained earnings (P&L before start) + period net profit; `is_balanced` | **Implemented** |

**API:** `accounting/api/report_views.py` with `CanViewAccountingReports`; non–company-wide users forced to their branch (`report_branch`).

### 5.5 Chart of accounts seed — `accounting/services/chart_of_accounts_seed.py`

| Entry | Behavior | Implemented? |
| --- | --- | --- |
| `create_default_chart_of_accounts(company)` | Atomic wrapper → `seed_standard_chart_of_accounts` | **Implemented** |
| `seed_standard_chart_of_accounts` | Idempotent ensure of `STANDARD_CHART_OF_ACCOUNTS` (1000–5003 tree); updates non-name fields if drift | **Implemented** |

**Trigger:** `accounting/signals.py` `post_save` on `Company` when `created` and not `raw`. Also migrations `0004`/`0005`.

**Seeded codes (names as in source):** 1000 Assets; 1001 Bank; 1002 Cash; 1003 Accounts Receivable; 1004 Inventory; 2000 Liabilities; 2001 Accounts Payable; 3000 Equity; 3001 Owner Capital; 4000 Income; 4001 Sales Revenue; 5000 Expenses; 5001 Cost of Goods Sold; 5002 Operating Expenses; 5003 Purchase Expenses.

---

## 6. Users — `UserAdminService`

**File:** `backend/apps/users/services/user_admin_service.py`  
**Callers:** `users/api/serializers.py` (create/update), `users/api/views.py` (deactivate)

### 6.1 `create_user(*, password, roles=None, **fields)`

| Aspect | Source behavior |
| --- | --- |
| **Side effects** | `create_user`; `_sync_roles` with `roles or []` |
| **Implemented?** | **Implemented** |

### 6.2 `update_user(user, *, actor, password=None, roles=None, **fields)`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | Cannot set own `is_active=False` |
| **Side effects** | Field updates; optional `set_password`; `_sync_roles` |
| **Errors** | `ValidationError` on self-deactivate |
| **Implemented?** | **Implemented** |

### 6.3 `deactivate_user(user, *, actor)`

| Aspect | Source behavior |
| --- | --- |
| **Preconditions** | Not self |
| **Side effects** | `user.soft_delete()` → sets `is_active=False` (not hard delete) |
| **Implemented?** | **Implemented** |

### 6.4 `_sync_roles`

- Explicit `roles` replaces ERP role groups (via `set_user_roles`).
- If `roles is None`: keep current SYSTEM_ROLES groups; if `user_type` changed, drop previous type’s default role.
- Always add `USER_TYPE_DEFAULT_ROLES[user.user_type]` when defined.
- Unknown role names → `ValueError` from `set_user_roles`.

---

## 7. AI Assistant — RAG pipeline (`ai_assistant/services/*`)

**Orchestration caller:** `DocumentViewSet` actions in `ai_assistant/api/views.py` (`process`, `search`, `ask`; keyword search is view-local, not a service).

### 7.1 Document status model

`uploaded` → `processing` → `ready` | `failed` (`Document.Status`).

### 7.2 Process pipeline — `DocumentProcessingService.process(document)`

| Step | Service | What it does |
| --- | --- | --- |
| 1 | `DocumentProcessingService` | Set `PROCESSING`; clear notes |
| 2 | `ExtractionService.extract` | PDF via `pypdf` (per-page blocks) or DOCX via `python-docx` (single block); reject other extensions |
| 3 | `ChunkingService.chunk_blocks` | Default size 1200, overlap 150; normalize blank lines |
| 4 | DB | Delete existing chunks; `bulk_create` `DocumentChunk` |
| 5 | `FaissStoreService.build_document_index` | Embed missing chunks (`EmbeddingService` / `sentence-transformers/all-MiniLM-L6-v2`); FAISS `IndexFlatIP`; write `index.faiss` + `metadata.json` under `MEDIA_ROOT/ai_assistant/faiss/company_{id}/{doc_id}/` |
| 6 | Success | Status `READY` |

| Aspect | Source behavior |
| --- | --- |
| **Errors** | No text; unsupported type; missing deps (`pypdf`, `python-docx`, `faiss`, `sentence-transformers`); PDF unreadable/scanned |
| **On exception** | Sets `FAILED` + `notes=str(exc)` then **re-raises**. Method is `@transaction.atomic`, so that FAILED write is rolled back with the exception — document remains at prior status from DB perspective after rollback |
| **Implemented?** | **Partial** (happy path **Implemented**; FAILED persistence conflicting with atomic rollback) |

### 7.3 Semantic search — `FaissStoreService.search_document`

Rebuilds index if missing or model mismatch; embeds query; top_k clamped 1–20; returns `{score, chunk}`.

### 7.4 Q&A — `QAService.answer_question(document, question, top_k=5)`

| Aspect | Source behavior |
| --- | --- |
| **Flow** | FAISS search → citations → context → Ollama `llama3` (langchain-ollama or community fallback) with system prompt that forbids inventing |
| **Empty context** | Returns fixed `FALLBACK_ANSWER`, empty citations (no LLM call) |
| **Errors** | Empty question; missing LangChain/Ollama; Ollama/model unavailable |
| **ERP mutation** | None (API schema text: “No ERP core data is modified”) |
| **Implemented?** | **Implemented** (runtime deps: Ollama + llama3 + embedding/FAISS stack) |

### 7.5 Other AI services

| Service | Role | Implemented? |
| --- | --- | --- |
| `EmbeddingService` | Lazy-load SentenceTransformer; normalize embeddings | **Implemented** |
| `FaissStoreService.delete_document_index` | `shutil.rmtree` index dir | **Implemented** |
| Keyword search | In `api/views.py` only (term count scoring) | **Implemented** (not under `services/`) |

---

## 8. Core dashboard

**No `core/services/` module.** Logic lives in `backend/apps/core/api/dashboard.py` → `DashboardSummaryAPIView.get`.

| Aspect | Source behavior |
| --- | --- |
| **Entry** | `GET /api/dashboard/summary/` |
| **Permissions** | `IsAuthenticated`, `IsCompanyMember` |
| **Scope** | Posted sales/purchases/payments and stock balances filtered by `scope_queryset_to_user_branch` |
| **Payload** | `total_sales`, `total_purchases`, distinct `inventory_items`, `inventory_quantity`, `customers_receivable` (= sales − inbound payments), `suppliers_payable` (= purchases − outbound payments), `low_stock_products` (qty ≤ reorder_point) |
| **Empty company** | Zeroed `empty_summary()` |
| **Implemented?** | **Implemented** as API aggregation (not a named service class) |

---

## 9. Cross-cutting status machines (documents)

| Document | Statuses in models | Service transitions |
| --- | --- | --- |
| Sales invoice | draft, posted, cancelled | post, cancel |
| Purchase invoice | draft, posted, cancelled | post, cancel |
| Payment | draft, posted, cancelled | post, cancel |
| Stock transaction | draft, posted, cancelled | **post only** (cancel not in service) |
| Journal entry | draft, posted, cancelled | `post()`; `cancel()` only if not posted (posted must reverse) |
| AI document | uploaded, processing, ready, failed | process → ready/failed (see atomic caveat) |

---

## 10. Side-effect map (posting)

```
Sales post
  ├─ Stock OUT (non-service lines) → balances ↓
  └─ JE SAL: AR / Revenue [+ COGS / Inventory]

Purchase post
  ├─ Stock IN (all lines, landed unit costs) → balances ↑, average_cost update
  └─ JE PUR: Inventory / AP

Payment post
  └─ JE CSH|BNK: cash ↔ AR|AP

Payment allocate
  └─ PaymentAllocation + invoice.amount_paid ↑

Any cancel (posted doc)
  ├─ Reversal JE (new posted entry)
  ├─ Sales/Purchase: reversal stock TX if applicable
  └─ release allocations → amount_paid ↓, soft-delete allocations
```

---

## 11. Source file index

| Path | Role |
| --- | --- |
| `backend/apps/sales/services/sales_service.py` | Sales post/cancel |
| `backend/apps/purchases/services/purchase_service.py` | Purchase post/cancel + landed cost |
| `backend/apps/inventory/services/stock_service.py` | Movements + post IN/OUT/TRANSFER |
| `backend/apps/inventory/services/reports.py` | Movement history + warehouse balances |
| `backend/apps/accounting/services/accounting_service.py` | Invoice/payment JE builders |
| `backend/apps/accounting/services/payment_service.py` | Payment post/cancel |
| `backend/apps/accounting/services/payment_allocation_service.py` | Allocate / release |
| `backend/apps/accounting/services/reports.py` | GL + financial statements |
| `backend/apps/accounting/services/chart_of_accounts_seed.py` | Standard COA seed |
| `backend/apps/users/services/user_admin_service.py` | User CRUD + roles |
| `backend/apps/ai_assistant/services/*.py` | Extract → chunk → embed → FAISS → QA |
| `backend/apps/core/api/dashboard.py` | Dashboard summary |
| `backend/apps/users/roles.py` | Roles, ROLE_ACTIONS, scoping |
| `backend/apps/users/api/permissions.py` | DRF permission classes |

---

## 12. Coverage checklist (this document)

| Area | Covered |
| --- | --- |
| Sales post/cancel | Yes |
| Purchase post/cancel | Yes |
| Stock post + reports | Yes; cancel **Not present** |
| Payment post/cancel/allocate | Yes |
| Accounting JE builders + reports + COA seed | Yes |
| User admin | Yes |
| AI RAG services | Yes (full `services/*`) |
| Core dashboard | Yes (API, no service module) |
| Roles + API permissions | Yes |
