# Wethaq frontend

React 19 + TypeScript + Vite UI for Wethaq (وثاق), built page by page from the Figma file `o2P1bSSbdb1hIpVMisG4Ew`. Arabic (RTL) is the default; English (LTR) is a toggle in the top bar.

**Status:** sign-in and the Sales invoice list talk to the backend. Every other page still runs on sample data (see [Pages](#pages) for which is which).

## Run

From `frontend/`:

```bash
npm install
npm run dev        # http://localhost:5180
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build into dist/
```

Pages are designed for desktop (1440 px wide). Mobile layouts are not built.

## Run with the backend

The frontend is a separate app: `docker compose` starts the backend and the database, not this UI. To see the connected pages (sign-in, Sales) you need three things.

1. **Start the backend** (from the repository root, see the root `README` and `docs/06-dev/dev-environment.md`):

   ```bash
   cp .env.example .env     # set DB_PASSWORD and SECRET_KEY
   docker compose up -d --build
   curl http://localhost:9000/health/
   ```

2. **Allow this app's origin (CORS).** The backend only accepts browser calls from the origins it lists, and its default is the old `http://localhost:5173`. Add this app's address to `CORS_ALLOWED_ORIGINS`: in the root `.env` for Docker, or in `backend/.env` when you run `python manage.py runserver 9000` yourself. Then restart the backend.

   ```text
   CORS_ALLOWED_ORIGINS=http://localhost:5180
   ```

3. **Create a user and some data.** There is no seed user. The login needs a user with a company, and the Sales list shows what is in your own database (an empty database shows the empty state). Create a company, a user (`user_type` `company_admin` and that company) and a few customers and sales invoices in the Django shell or the admin at `/admin/`, or generate synthetic data (see `docs/04-design/synthetic-data-generator.md`). Users created for local testing live only in your own database. Never commit passwords.

Then run the UI:

```bash
cd frontend
cp .env.example .env     # optional in development: VITE_API_BASE defaults to http://localhost:9000/api
npm install
npm run dev              # http://localhost:5180, sign in at /login
```

If the page shows its error state, check that the backend is up and that `CORS_ALLOWED_ORIGINS` contains `http://localhost:5180` (the browser console shows a CORS error when it does not). A 401 from the API signs you out and returns you to `/login`.

## Pages

| Route | Page | Data | Source |
|---|---|---|---|
| `/login` | Sign in | **Backend** (`POST /api/auth/login/`) | `src/pages/login/` |
| `/` | Dashboard | Sample | `src/pages/dashboard/` |
| `/ask` | Ask Wethaq (conversational analytics) | Stub that always fails (no backend app yet) | `src/pages/ask-wethaq/` |
| `/sales` | Sales invoices | **Backend** (list, customers, post) | `src/pages/sales/` + shared `src/pages/invoices/` |
| `/purchases` | Purchase invoices | Sample | `src/pages/purchases/` + shared `src/pages/invoices/` |
| `/inventory` | Inventory (balances, stock movements) | Sample | `src/pages/inventory/` |
| `/accounting` | Accounting reports (trial balance, income statement, balance sheet, general ledger) | Sample | `src/pages/accounting/` |

Sales and Purchases are one component (`InvoiceListPage`) driven by a small config; only the words and data differ.

Sidebar items without a page ("Transactions", "Customers") still scroll to a Dashboard section; "Suppliers" and "Settings" are marked "Coming soon". The sign-in page is at `/login`.

## Layout

```text
frontend/
├── index.html
├── vite.config.ts        dev server on port 5180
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

To connect another list page, give its `InvoiceKind` a `load` (and `post`) function, as `SalesPage.tsx` does; a page without `load` keeps its sample data and shows the "Sample data" pill. If the backend changes a field the mapping reads (`invoice_number`, `date`, `status`, `total_amount`, `customer`), update `salesApi.ts`.

## Sample data and preview states

Pages that are not connected load their sample data through `useSampleData` (Inventory, Accounting) or `useInvoices` without a `load` (Purchases), so the real API can replace it later without changing the page. Add a query string to force a state while developing (it also works on the connected Sales page):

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

- **Backend wiring.** Dashboard, Purchases, Inventory and Accounting use sample data. The accounting endpoints exist in the backend (`reports/trial-balance|income-statement|balance-sheet|general-ledger/`).
- **Sales details.** The Period filter is still a fixed "October 2026" label (the list shows every invoice the API returns), and a successful post has not been tested against a database with items, a warehouse and accounting accounts.
- **Ask Wethaq API.** `src/pages/ask-wethaq/api.ts` is a stub that always fails, because the `analytics_agent` backend app does not exist yet. The page shows its failed state; it never invents numbers.
- **Dashboard** live updates (polling), loading and error states.
- **Token refresh.** A 401 signs the user out; the refresh token is stored but not used yet.
- **Buttons with no destination in the design:** "New invoice", the row arrow, and the "View accounting entry" link in the post toast stay disabled.
- Pages for Transactions, Customers, Suppliers and Settings.
- **Mobile layouts.**
- **Fonts are not bundled.** Install IBM Plex Sans and IBM Plex Sans Arabic, or the UI falls back to Noto Sans Arabic or system fonts.

## Legacy static pages

`pages/dashboard/dashboard_v2.*` and `pages/_template/` are the earlier static HTML version. The React app does not use them, and they still load `shared/js/wethaq.js`, which only they need.
