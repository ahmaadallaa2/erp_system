# Wethaq frontend

React 19 + TypeScript + Vite UI for Wethaq (وثاق), built page by page from the Figma file `o2P1bSSbdb1hIpVMisG4Ew`. Arabic (RTL) is the default; English (LTR) is a toggle in the top bar.

**Status:** all pages run on sample data. Nothing here calls the backend yet, except that the session is read from `localStorage` (see [Session](#session)).

## Run

From `frontend/`:

```bash
npm install
npm run dev        # http://localhost:5180
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build into dist/
```

Pages are designed for desktop (1440 px wide). Mobile layouts are not built.

## Pages

| Route | Page | Source |
|---|---|---|
| `/` | Dashboard | `src/pages/dashboard/` |
| `/ask` | Ask Wethaq (conversational analytics) | `src/pages/ask-wethaq/` |
| `/sales` | Sales invoices | `src/pages/sales/` + shared `src/pages/invoices/` |
| `/purchases` | Purchase invoices | `src/pages/purchases/` + shared `src/pages/invoices/` |
| `/inventory` | Inventory (balances, stock movements) | `src/pages/inventory/` |
| `/accounting` | Accounting reports (trial balance, income statement, balance sheet, general ledger) | `src/pages/accounting/` |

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

## Sample data and preview states

Each list page loads its data through `useSampleData`, so the real API can replace it later without changing the page. Add a query string to force a state while developing:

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

- **Backend wiring.** Dashboard, Sales, Purchases, Inventory and Accounting use sample data. The accounting endpoints exist in the backend (`reports/trial-balance|income-statement|balance-sheet|general-ledger/`).
- **Ask Wethaq API.** `src/pages/ask-wethaq/api.ts` is a stub that always fails, because the `analytics_agent` backend app does not exist yet. The page shows its failed state; it never invents numbers.
- **Dashboard** live updates (polling), loading and error states.
- **Token refresh** on a 401 response.
- **Buttons with no destination in the design:** "New invoice", the row arrow, and the "View accounting entry" link in the post toast stay disabled.
- Pages for Transactions, Customers, Suppliers and Settings.
- Sign-out: nothing clears the session yet.
- **Mobile layouts.**
- **Fonts are not bundled.** Install IBM Plex Sans and IBM Plex Sans Arabic, or the UI falls back to Noto Sans Arabic or system fonts.

## Legacy static pages

`pages/dashboard/dashboard_v2.*` and `pages/_template/` are the earlier static HTML version. The React app does not use them, and they still load `shared/js/wethaq.js`, which only they need.
