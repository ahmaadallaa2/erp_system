# Wethaq ERP — Frontend Architecture

Source of truth: `/agent/repos/erp_system/frontend` (verified against code).  
Companion API catalog: `/agent/repos/erp_system/frontend/API_REFERENCE.md`.

Status legend: **Implemented** · **Partial** · **Placeholder** · **Backend-only (not in UI)**

---

## 1. Tech stack (`package.json`)

| Layer | Choice | Version (declared) |
| --- | --- | --- |
| Package name | `wethaq-erp-frontend` | `0.0.0` (private) |
| Runtime | ES modules (`"type": "module"`) | — |
| UI | React + React DOM | `^19.2.4` |
| Bundler / dev | Vite + `@vitejs/plugin-react` | Vite `^8.0.4` |
| Language | TypeScript | `~6.0.2` |
| Routing | `react-router` (v7 declarative `BrowserRouter`) | `^7.14.0` |
| HTTP | Axios | `^1.15.0` |
| Client state | Zustand (+ `persist` middleware) | `^5.0.12` |
| Toasts | `react-hot-toast` | `^2.6.0` |
| Lint | ESLint 9 + typescript-eslint + React Hooks / Refresh plugins | — |

**Scripts:** `dev` (Vite), `build` (`tsc -b && vite build`), `lint`, `preview`.

**Not present:** CSS framework (Tailwind/MUI/etc.), React Query, form library, i18n package, chart library. Styling is mostly inline React CSS + a small `theme.ts` and page-local CSS (login).

**Env:** `VITE_API_BASE_URL` (see `.env.example`). Default fallback in code: `http://127.0.0.1:9000/api`.

---

## 2. Route map (`src/App.tsx`)

Auth model:

- Public: `/login` only.
- Everything else sits under nested `<ProtectedRoute />` → `<AppLayout />`.
- Role gate: nested `<ProtectedRoute allowedRoles={["system_admin", "company_admin"]} />` around `/users` only.
- Unauthenticated → redirect to `/login`. Wrong role → redirect to `/dashboard`.
- Hydration wait: Arabic “جاري تحميل الجلسة...” until Zustand persist finishes.

| Path | Page component | Auth |
| --- | --- | --- |
| `/login` | `pages/LoginPage` | Public |
| `/` | `Navigate` → `/dashboard` | Authenticated |
| `/dashboard` | `features/dashboard/pages/DashboardPage` | Authenticated |
| `/partners` | `features/partners/pages/PartnersPage` | Authenticated |
| `/products` | `features/products/pages/ProductsPage` | Authenticated |
| `/warehouses` | `features/warehouses/pages/WarehousesPage` | Authenticated |
| `/stock-transactions` | `features/stock-transactions/pages/StockTransactionsPage` | Authenticated |
| `/stock-balances` | `features/stock-balances/pages/StockBalancesPage` | Authenticated |
| `/stock-movements` | `features/stock-movements/pages/StockMovementsPage` | Authenticated |
| `/product-movements` | `features/inventory/pages/ProductMovementHistoryPage` | Authenticated |
| `/warehouse-balances` | `features/inventory/pages/WarehouseBalancesReportPage` | Authenticated |
| `/purchase-invoices` | `features/purchase-invoices/pages/PurchaseInvoicesPage` | Authenticated |
| `/purchase-invoices/new` | `…/CreatePurchaseInvoicePage` | Authenticated |
| `/purchase-invoices/:id` | `…/PurchaseInvoiceDetailsPage` | Authenticated |
| `/sales-invoices` | `features/sales-invoices/pages/SalesInvoicesPage` | Authenticated |
| `/sales-invoices/new` | `…/CreateSalesInvoicePage` | Authenticated |
| `/sales-invoices/:id` | `…/SalesInvoiceDetailsPage` | Authenticated |
| `/payments` | `features/payments/pages/PaymentsPage` | Authenticated |
| `/general-ledger` | `features/accounting/pages/GeneralLedgerPage` | Authenticated |
| `/accounting/journal-entries/:id` | `features/accounting/pages/JournalEntryDetailPage` | Authenticated |
| `/users` | `pages/UsersPage` | Authenticated + `system_admin` \| `company_admin` |
| `/ai-assistant` | `features/ai-assistant/pages/AiAssistantPage` | Authenticated |

**UI helpers (not routes):** `components/ui/Guard.tsx` can hide children by role; sidebar has disabled “قريباً” items for trial balance / balance sheet / income statement (no routes).

**Nav note:** `/users` is routed and role-gated but **not linked** in `sidebar.tsx`.

---

## 3. Feature folders

Layout under `src/features/<name>/` is typically `pages/`, `api/`, `types/` (auth is types-only).

| Folder | Role |
| --- | --- |
| `auth/` | Shared types only (`UserRole`, `AuthUser`, `AuthContext`). Login lives in `lib/api/auth` + `pages/LoginPage`. |
| `dashboard/` | KPI summary cards from `GET /dashboard/summary/`. |
| `partners/` | List/read partners; customer/supplier helpers for invoice dropdowns. **No create/edit UI.** |
| `products/` | List/filter products. **No create/edit UI.** |
| `warehouses/` | List/filter warehouses. **No create/edit UI.** |
| `stock-transactions/` | List/filter stock documents. **No create/post/cancel UI.** |
| `stock-balances/` | List balances with client filters. |
| `stock-movements/` | List movement lines with client filters. |
| `inventory/` | Report pages: product movement history + warehouse balances report. |
| `purchase-invoices/` | Full draft lifecycle UI: list, create header, detail (add lines, post, cancel). |
| `sales-invoices/` | Same pattern as purchases for sales. |
| `payments/` | List + create draft + post + cancel. **No allocate UI.** |
| `accounting/` | Journal entry drill-down + general ledger report. |
| `ai-assistant/` | Document upload, process, ask, keyword/semantic search, delete. Paths hardcoded (not in `endpoints.ts`). |

**Outside `features/`:**

- `pages/LoginPage.tsx`, `pages/UsersPage.tsx` (placeholder copy only).
- `app/layouts/AppLayout.tsx` (shell, auth-context fetch, idle logout).
- `app/routes/ProtectedRoute.tsx`, `app/store/auth-store.ts`.
- `components/layout/*` (sidebar, navbar, footer), `components/ui/*` (`mvp.tsx` shared list UI, `Guard`).
- `lib/api/*` (axios client, endpoints map, errors, login).
- `hooks/useAutoLogout.ts` (30 min inactivity).
- `styles/theme.ts`.

---

## 4. API client setup

**File:** `src/lib/api/axios.ts`

| Concern | Behavior |
| --- | --- |
| Instance | `api = axios.create({ baseURL: resolveApiBaseUrl() })` |
| Base URL | `import.meta.env.VITE_API_BASE_URL` trimmed; empty/`undefined`/`null` → `http://127.0.0.1:9000/api`; trailing slashes stripped |
| Auth header | Request interceptor: if `useAuthStore.accessToken`, set `Authorization: Bearer <token>` (supports AxiosHeaders `.set` and plain object) |
| Refresh | Separate `refreshClient` (same baseURL, no interceptor loop). On `401` with prior Authorization and non-auth URL: single-flight `POST /auth/refresh/` with `{ refresh }`, then retry once |
| Refresh failure | `logout()` + `window.location.assign("/login")` if not already there |
| Skip refresh | Login/refresh URLs; requests that never sent Authorization (avoids hydration race logout) |

Login helper: `src/lib/api/auth/login.ts` → `POST` `API_ENDPOINTS.auth.login`.  
Errors: `src/lib/api/errors.ts` (`getApiErrorMessage`).

`AppLayout` loads session context after hydrate: `GET API_ENDPOINTS.auth.context` → `setAuthContext`.

---

## 5. `endpoints.ts` inventory

**File:** `src/lib/api/endpoints.ts` — constant map `API_ENDPOINTS`.

| Group | Keys → path |
| --- | --- |
| `auth` | `login` → `/auth/login/`; `refresh` → `/auth/refresh/`; `context` → `/auth/context/` |
| `dashboard` | `summary` → `/dashboard/summary/` |
| `partners` | `list` → `/partners/partners/`; `customers` → `…/customers/`; `suppliers` → `…/suppliers/` |
| `inventory` | `products`, `warehouses`, `stockTransactions`, `stockBalances`, `stockMovements` under `/inventory/…/` |
| `inventory.reports` | `productMovements` → `/inventory/reports/product-movements/`; `warehouseBalances` → `/inventory/reports/warehouse-balances/` |
| `purchases` | `invoices` → `/purchases/invoices/`; `invoiceItems` → `/purchases/invoice-items/` |
| `sales` | `invoices` → `/sales/invoices/`; `invoiceItems` → `/sales/invoice-items/` |
| `accounting` | `payments` → `/accounting/payments/`; `accounts` → `/accounting/accounts/`; `journalEntryDetail(id)` → `/accounting/journal-entries/${id}/`; `reports.generalLedger` → `/accounting/reports/general-ledger/` |

**Not in `endpoints.ts` (but called from feature API modules with string literals):**

- All `/ai-assistant/documents/…` routes
- Action suffixes composed at call sites: `…/{id}/post/`, `…/{id}/cancel/` (payments, sales, purchases)

**Also absent from the map (backend exists per `API_REFERENCE.md`):** `/auth/me/`, `/auth/users/`, inventory `units`, CRUD detail paths for masters, payment `allocate`, trial-balance / income-statement / balance-sheet reports, AI `chunks`, document GET-by-id.

---

## 6. Auth store (Zustand)

**File:** `src/app/store/auth-store.ts`

```
persist name: "auth-storage"
partialized: accessToken, refreshToken, isAuthenticated
```

| Field / action | Purpose |
| --- | --- |
| `accessToken`, `refreshToken` | JWT pair |
| `isAuthenticated` | Derived/set with tokens; rehydration realigns to both tokens present |
| `hasHydrated` | Gates `ProtectedRoute` |
| `authContext`, `user`, `isContextLoading` | From `/auth/context/` (not persisted) |
| `setTokens(access, refresh)` | Login; clears context/user; throws if either token missing |
| `setAccessToken` | Refresh path |
| `setAuthContext` / `setContextLoading` / `setHasHydrated` | Layout / route bootstrap |
| `logout` | Clears tokens, flags, context, user |

**Roles** (`features/auth/types.ts`): `system_admin` \| `company_admin` \| `branch_manager` \| `employee`.

---

## 7. Backend APIs: wired in UI vs missing / placeholder

Compared to `API_REFERENCE.md` and actual `src/**/api` + pages.

### Wired (Implemented)

| Domain | UI usage |
| --- | --- |
| Auth login / refresh / context | Login page, axios interceptor, AppLayout |
| Dashboard summary | Dashboard page |
| Partners list + customers + suppliers | Partners list; invoice create/detail dropdowns |
| Products / warehouses list | List pages + filters on related screens |
| Stock transactions / balances / movements list | List pages (read + client-side filter) |
| Inventory reports (product movements, warehouse balances) | Report pages |
| Purchase invoices list/create/get + items create + post/cancel | Purchase pages |
| Sales invoices list/create/get + items create + post/cancel | Sales pages |
| Payments list/create/post/cancel + accounts lookup | Payments page |
| Journal entry by id + general ledger report | Accounting pages |
| AI documents list/upload/process/ask/search/keyword-search/delete | AI Assistant page |

### Partial

| Area | Gap |
| --- | --- |
| Sales / purchase invoice lists | UI shows “Ready when API supports date filtering” while backend already documents `date_from` / `date_to` — filters not wired |
| Master data (partners, products, warehouses) | List only; no POST/PATCH/DELETE UI despite backend CRUD |
| Stock transactions / movements | List only; no create / add lines / post |
| Payments | Create/post/cancel wired; **allocate** API not used |
| Accounting reports | GL only; trial balance / income statement / balance sheet are sidebar “قريباً” (backend endpoints exist) |
| Invoice line / header update-delete | Detail can add lines and post/cancel; no full draft edit/delete of headers or line PATCH/DELETE UI verified as primary flows |

### Placeholder / stub UI

| Item | Evidence |
| --- | --- |
| `/users` (`UsersPage`) | Static Arabic copy only; no `/auth/users/` client |
| Sidebar financial reports (ميزان المراجعة، الميزانية، قائمة الدخل) | `disabled: true`, badge `قريباً`, no `to` |
| Login “Forgot Password?” | Non-functional link (`<a className="tb-forgot">`) |
| Remember me | Checkbox state only; no distinct token persistence path beyond default Zustand persist |

### Backend-only (documented API, no frontend wiring found)

- `GET /auth/me/`
- `/auth/users/` CRUD (+ deactivate)
- `/inventory/units/` CRUD
- Product / warehouse / partner create-update-delete UIs
- Stock transaction create / update / post; stock movement create / update / delete
- Payment `POST …/allocate/`
- Accounting reports: trial-balance, income-statement, balance-sheet
- AI `GET …/documents/{id}/`, `GET …/chunks/`
- System: `/health/`, OpenAPI docs (not used by SPA)

---

## 8. Branding strings (TRUST ERP / Wethaq)

**`TRUST ERP`:** not found anywhere under `frontend/` (or repo-wide grep). Do not treat as current product name in this codebase.

**Wethaq / وثاق — current branding:**

| Location | String |
| --- | --- |
| `package.json` `name` | `wethaq-erp-frontend` |
| `index.html` `<title>` | `وثاق \| Wethaq ERP` |
| `README.md` | `وثاق \| Wethaq ERP Frontend` |
| `LoginPage` brand mark / hero | `وثاق`; subtitle `Wethaq ERP · نظام تخطيط موارد المؤسسات` |
| `sidebar.tsx` | Title `وثاق`; subtitle `نظام إدارة المؤسسات`; mark letter `و` |
| `footer.tsx` | `وثاق ERP` + `Frontend MVP` |
| `API_REFERENCE.md` | Title `Wethaq ERP`; sample company name `Wethaq Co.` |

Direction: Arabic-first **وثاق (Wethaq)** ERP MVP; English “Wethaq ERP” as secondary label. No TRUST ERP legacy string in this frontend.

---

## Quick topology

```mermaid
flowchart LR
  Login["/login"] --> Store["Zustand auth-storage"]
  Store --> PR["ProtectedRoute"]
  PR --> Layout["AppLayout + Sidebar"]
  Layout --> Features["features/* pages"]
  Features --> Axios["axios api client"]
  Axios --> API["Django /api/*"]
  Axios -->|401 + refresh| Refresh["POST /auth/refresh/"]
```

---

## Source files (primary)

- `/agent/repos/erp_system/frontend/package.json`
- `/agent/repos/erp_system/frontend/src/App.tsx`
- `/agent/repos/erp_system/frontend/src/lib/api/axios.ts`
- `/agent/repos/erp_system/frontend/src/lib/api/endpoints.ts`
- `/agent/repos/erp_system/frontend/src/app/store/auth-store.ts`
- `/agent/repos/erp_system/frontend/src/app/routes/ProtectedRoute.tsx`
- `/agent/repos/erp_system/frontend/src/components/layout/sidebar.tsx`
- `/agent/repos/erp_system/frontend/API_REFERENCE.md`
