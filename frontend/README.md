# Wethaq frontend

React 19 + TypeScript + Vite UI for Wethaq (وثاق), built page by page from the Figma file `o2P1bSSbdb1hIpVMisG4Ew`. Arabic (RTL) is the default; English (LTR) is a toggle in the top bar.

**Status:** every page reads the backend except Ask Wethaq, which is a stub that always fails until `POST /api/analytics/ask/` exists (see [Pages](#pages)).

## Run

From `frontend/`:

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build into dist/
npm test           # unit tests (Vitest), once
npm run test:watch # unit tests, rerun on save
```

Tests sit next to the code they cover (`*.test.ts`). They cover the pure logic where a mistake shows wrong numbers or
breaks a link: ledger balances and periods, invoice links, API error messages, sorting. CI runs typecheck, tests and a
build on every push to `feat/frontend` or `main` that touches `frontend/` (`.github/workflows/frontend.yml`).

Pages are designed for desktop (1440 px wide). Mobile layouts are not built.

## Run with the backend

Sign-in and the Sales list need the backend running, `http://localhost:5173` allowed in its `CORS_ALLOWED_ORIGINS` (the default), and a user with some data. The steps are in [docs/run-with-backend.md](docs/run-with-backend.md).

## Pages

| Route | Page | Data | Source |
|---|---|---|---|
| `/login` | Sign in | **Backend** (`POST /api/auth/login/`) | `src/pages/login/` |
| `/` | Dashboard | **Backend** (summary totals, drafts, latest invoices) | `src/pages/dashboard/` |
| `/ask` | Ask Wethaq (conversational analytics) | Stub that always fails (no backend app yet) | `src/pages/ask-wethaq/` |
| `/sales` | Sales invoices | **Backend** (list, customers, post) | `src/pages/sales/` + shared `src/pages/invoices/` |
| `/purchases` | Purchase invoices | **Backend** (list, suppliers, post) | `src/pages/purchases/` + shared `src/pages/invoices/` |
| `/inventory` | Inventory (balances, stock movements) | Backend | `src/pages/inventory/` |
| `/accounting` | Accounting reports (trial balance, income statement, balance sheet, general ledger) | Backend | `src/pages/accounting/` |

Sales and Purchases are one component (`InvoiceListPage`) driven by a small config; only the words and data differ.

The "Transactions" item scrolls to a Dashboard section. Items without a page (Customers, Suppliers, Settings) are hidden.

## Layout

```text
frontend/
├── index.html
├── vite.config.ts        dev server on port 5173
├── shared/               design tokens and base CSS (used by the React app), logo lockups
├── src/
│   ├── main.tsx, App.tsx routes
│   ├── components/       shared: Sidebar, PageTopbar, Select, TabList, Money, Icon
│   ├── lib/              i18n (dict.ts, i18n.tsx), session, routes, format, types
│   ├── styles/           dashboard.css (app shell and shared layout)
│   └── pages/            one folder per page, each with its own data file
└── docs/                 notes
```

## Conventions

- **Design tokens.** Colours, sizes and fonts live in `shared/css/tokens.css`. Do not put hex values in page CSS; add the token first.
- **Fonts.** IBM Plex Sans and IBM Plex Sans Arabic ship with the app (`@fontsource` packages, OFL), loaded in `shared/css/fonts.css` for weights 400 to 700. Use one of those weights; another one would be synthesised by the browser.
- **Text.** Every user-facing string is in `src/lib/dict.ts` (`DICT.ar` and `DICT.en`, `{var}` interpolation), read with `useI18n()`. English text should come from the English Figma frames. Add a key to both languages.
- **RTL.** Use logical CSS properties (`inline-start`, `padding-inline`, `inset-inline-end`), not left/right.
- **Currency.** Amounts are shown as ر.س in Arabic and SAR in English, through `Money`.
- **Shared page CSS.** `src/pages/invoices/invoices.css` and `src/pages/inventory/inventory.css` hold the KPI strip, tabs, filters, tables and state cards that Sales, Purchases, Inventory and Accounting reuse. Check them before writing new CSS.
- **Accessibility.** Each page has a skip link, one `h1`, a live region that announces results, and a visible focus ring. Tabs use `TabList` (tab pattern with arrow keys); filters use `Select` (listbox with Escape, arrows, type-ahead).
- **TypeScript is strict** (`noUnusedLocals`, `noUnusedParameters`).

## Backend calls

All calls go through `apiRequest` in `src/lib/api.ts`, which adds the bearer token and handles a 401 (clears the session and returns to `/login`). Sales uses it in `src/pages/sales/salesApi.ts`:

| Call | Used for |
|---|---|
| `GET /api/sales/invoices/` | the list (cancelled invoices are left out: the page has Draft and Posted tabs only) |
| `GET /api/partners/partners/customers/` | the customer filter and the names on the rows (one name, shown in both languages) |
| `POST /api/sales/invoices/{id}/post/` | the Post button; a refused post keeps the draft and shows an alert |

Purchases works the same way in `src/pages/purchases/purchasesApi.ts`: `GET /api/purchases/invoices/` (the date field is `invoice_date`), `GET /api/partners/partners/suppliers/` and `POST /api/purchases/invoices/{id}/post/`.

Inventory (`src/pages/inventory/inventoryApi.ts`) loads `GET /api/inventory/stock-balances/`, `products/`, `units/`, `warehouses/` and `stock-transactions/` together. A balance row is one product in one warehouse, valued at the product's average cost; its status is out of stock at zero or less, low at or under the reorder point (the balance's own when above zero, else the product's). Movements are the posted stock transactions; for IN and OUT the warehouse is the transaction's `source_warehouse`, and `destination_warehouse` is only used by transfers. The API has no branch names, so the Branch column and filter show warehouses.

Accounting (`src/pages/accounting/accountingApi.ts`) loads the four reports of the chosen month (`reports/trial-balance|income-statement|balance-sheet|general-ledger/` with `start_date` and `end_date`) together. The Period filter lists the current month and the 11 before it; the balance sheet is as of the month's last day. Account and partner names come from the API (one name, shown in both languages), and the ledger filters are built from the rows returned. Both pages use `useRemote` (`src/lib/useRemote.ts`) for the loading, ready and error states.

To connect another list page, give its `InvoiceKind` a `load` (and `post`) function, as `SalesPage.tsx` does; a page without `load` keeps its sample data. If the backend changes a field the mapping reads (`invoice_number`, `date`, `status`, `total_amount`, `customer`), update `salesApi.ts`.

## Sample data and preview states

No page shows sample data as if it were real. Add a query string to force a state while developing (production builds ignore it):

| Query | Shows |
|---|---|
| `?preview=loading` | loading skeleton |
| `?preview=empty` | empty state |
| `?preview=error` | error state with retry |
| `?preview=unbalanced` | (Accounting only) a trial balance that does not balance |

## Session

Pages read the session that the login page writes to `localStorage["wethaq.auth"]` (or `sessionStorage`), as `{ "access": "...", "user": { ... } }`. Without one, the user is sent to `/login` (`LOGIN_URL` in `src/lib/config.ts`). The sign-in page is `src/pages/login/LoginPage.tsx`, which calls `POST {API_BASE}/auth/login/` (`VITE_API_BASE`; in development it defaults to `http://localhost:9000/api`, a production build must set it and it must be `https://` unless it points at localhost). Sign out is the button in the sidebar's user card; it clears the session and the saved Ask Wethaq conversation. A JWT whose `exp` has passed counts as signed out. For local testing you can create a demo session in the browser console:

```js
localStorage.setItem("wethaq.auth", JSON.stringify({ access: "demo-local-token", user: { email: "demo@example.test", name: "Demo" } }));
```

Language is stored in `localStorage["wethaq.lang"]`.

## Not done yet

- **Dashboard charts.** The page shows only what the API returns. Monthly series, segments, a P&L and top debtors need new reporting endpoints.
- **Period filter on Sales and Purchases.** The lists show every invoice the API returns.
- **Ask Wethaq API.** `src/pages/ask-wethaq/api.ts` is a stub that always fails, because the `analytics_agent` backend app does not exist yet. The page shows its failed state; it never invents numbers. Differences between the page and the agreed contract: [docs/ask-api-contract.md](docs/ask-api-contract.md).
- Live updates (polling).
- **Token refresh.** A 401 signs the user out; the refresh token is stored but not used yet.
- Buttons with no destination yet ("New invoice", the row arrow, "View accounting entry") are hidden until their page exists.
- Pages for Transactions, Customers, Suppliers and Settings.
- **Mobile layouts.**

## Legacy static pages

`pages/dashboard/dashboard_v2.*` and `pages/_template/` are the earlier static HTML version. The React app does not use them, and they still load `shared/js/wethaq.js`, which only they need.
