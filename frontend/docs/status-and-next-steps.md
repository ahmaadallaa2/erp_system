# Frontend status, review skills and next steps

Snapshot for branch `feat/frontend`, last pushed commit `ee020ca`. Written in English because the repository docs are.

## 1. Skills to use for reviewing the frontend

Run these before merging the frontend to `main`. Each one is scoped to a kind of problem, so they do not repeat each other. Pick the ones that match the review you need; the order below is the suggested order.

| # | Skill | Use it for | Scope |
|---|---|---|---|
| 1 | `code-review` (level `high`) | Logic bugs, wrong conditions, missing awaits, a removed guard, a changed shape that a caller does not handle | Diff of `frontend/` against `origin/HEAD` |
| 2 | `security-review` | Auth and session handling (`session.ts`, `api.ts`), token storage, redirects after 401, values from the API rendered into the page | Pending changes on the branch |
| 3 | `simplify` | Duplicate code between `salesApi.ts`, `purchasesApi.ts`, `inventoryApi.ts`, `accountingApi.ts` and the two pages; dead helpers left after the sample data was removed | Changed files |
| 4 | `design:accessibility-review` | WCAG 2.1 AA on all pages: contrast, keyboard, focus, labels on tables and filters, live region for results | Pages and shared components |
| 5 | `ui-design-review:ui-review` | Hierarchy, states (loading, empty, error), copy, consistency between pages. Look at the rendered page, not only the code | Each page, EN and AR, desktop 1440 |
| 6 | `impeccable` (`critique`, then `audit`) | A second opinion on the layout and an automatic technical check (a11y, responsive, performance) | Each page |
| 7 | `critique:rigorous` (args `code`) | Deep reading of the data mapping layer: units of money (cents), date handling, period edges | `*Api.ts` and `accountingData.ts` |
| 8 | `project-review:review` | Whole-repo production-readiness pass. Use it last, when the branch is ready | Whole repository |

Notes:
- `ui-review` and `critique` judge taste and layout. Do not change Figma-approved layout because of them; the design is the source of truth for layout.
- Controls with no destination are hidden, not shown disabled (UI review, December 2026): the "New invoice" button, the row arrows on posted invoices, the disabled period filter, the "journal entry" link in the post toast, and the Customers, Suppliers and Settings nav items. Bring each back with the page it opens. This replaces the earlier note that kept them visible on purpose.
- Currency stays ر.س (Arabic) and SAR (English) by decision.

## 2. What is built and connected

Connected to the backend (read through `apiRequest` in `src/lib/api.ts`):

| Page | Route | Backend calls | Actions | Status |
|---|---|---|---|---|
| Dashboard | `/` | `GET /api/dashboard/summary/`, plus the Sales and Purchases list calls | None (read only) | Connected: four totals (all posted invoices), low-stock count, draft invoices, latest 10 invoices. The sample-data widgets were taken off the page (see section 3) |
| Sign-in | `/login` | `POST /api/auth/login/` | Sign in | Connected and tested in the browser |
| Sales invoices | `/sales` | `GET /api/sales/invoices/`, `GET /api/partners/partners/customers/`, and for the post dialog `GET /api/sales/invoices/{id}/`, `/inventory/products/`, `/inventory/units/` | Post a draft (`POST /api/sales/invoices/{id}/post/`) | Connected. A successful post was tested once (SINV-00004) |
| Purchase invoices | `/purchases` | `GET /api/purchases/invoices/`, `GET /api/partners/partners/suppliers/` | Post a draft (`POST /api/purchases/invoices/{id}/post/`) | Connected. A refused post (empty invoice) was tested. A successful post was not tested |
| Inventory | `/inventory` | `GET /api/inventory/stock-balances/`, `products/`, `units/`, `warehouses/`, `stock-transactions/` | None (read only) | Connected and tested in EN and AR |
| Accounting | `/accounting` | `GET /api/accounting/reports/trial-balance/`, `income-statement/`, `balance-sheet/`, `general-ledger/` (with `start_date`, `end_date`), plus `trial-balance/?end_date=` for the ledger's opening balances | None (read only) | Connected and tested in EN and AR. Trial balance fixed in `ee020ca`. Periods: month, quarter, year to date, last year |

Not connected:

| Page | Status | Why |
|---|---|---|
| Ask Wethaq `/ask` | Stub (`src/pages/ask-wethaq/api.ts`) that always fails by design | The `analytics_agent` backend app does not exist yet |

Shared pieces:
- `src/lib/api.ts`: one API client, bearer token, 401 clears the session and goes to `/login`.
- `src/lib/useRemote.ts`: loading, ready and error states, newest request wins. Development-only `?preview=loading|empty|error` frames.
- `src/lib/session.ts`: session in `localStorage` or `sessionStorage`; expired JWTs are dropped.
- `src/lib/dict.ts`: one dictionary with AR and EN blocks; keys must be added to both.

Local test data (dev database only, not committed):
- One company, one branch, two warehouses, products P-001 to P-003, units, stock balances, four posted stock transactions.
- Customers, suppliers, sales and purchase invoices. SINV-00004 was posted once during testing, so it is no longer a draft in the local database.
- Four journal entries in November and December 2026, plus one posted from SINV-00004 (SAL-0001, dated October 2026).
- A local test admin. Its password was reset during testing and is not written here.

## 3. Changes made in this round

- Inventory: the "Branch" column and filter became "Warehouse", because the API has warehouses and no branch names. Text changed in EN and AR.
- Inventory: status is out of stock at zero or less; low when the balance's own reorder point is above zero, otherwise the product's reorder point. Found and fixed during the browser test.
- Accounting: trial balance now shows each account's debit and credit balance. Totals are the sums of those columns (12,300 each side for December 2026, matching the API's `debit_balance` and `credit_balance`). Before this, the page netted each account and showed 10,000, which was wrong.
- Documentation updated: `README.md`, `docs/run-with-backend.md`, `docs/review-findings.md`.
- UI review must-fix items (December 2026):
  - Dashboard shows only API figures (`src/pages/dashboard/dashboardApi.ts`, `components/Live.tsx`). Taken off the page because no endpoint feeds them: period and segment filters, the sales and net-profit charts, P&L, top debtors, the inventory card, sales mix, and the side chat that answered from sample numbers. The dashboard's Ask card now opens Ask Wethaq with the question. The old components and `lib/data.ts` are still in the repository, unused, for when the endpoints exist. The dashboard uses the shared page top bar, so the fake date and the "sample data" pill are gone.
  - Phone layout: Sales and Purchases widened to 645px on a 375px phone. Cause: the screen-reader-only label in the table header was positioned outside the scrolling table. Fixed with `position: relative` on `.invoice-table` (and `.table-wrap`).
  - Sidebar below 1100px: labels were `display: none`, so the icon links had no accessible name. Labels are now visually hidden but announced, each link has a tooltip and a real `href` (opens in a new tab). Phone layouts are out of scope for now (desktop first).
- Unit tests and CI (December 2026): Vitest (dev dependency) with 30 tests for ledger balances and periods, invoice links, API error messages and sorting. The ledger test was checked against the old bug (no opening balance): it fails. CI for the frontend is its own workflow, `.github/workflows/frontend.yml`, so the backend `ci.yml` is unchanged. Components are not tested yet (no DOM test setup).
- Fonts bundled (December 2026): IBM Plex Sans and IBM Plex Sans Arabic come from `@fontsource` (two new dependencies, OFL) through `shared/css/fonts.css`. Before this, the page showed Plex only on a machine with it installed; the English UI fell back to the system font everywhere checked. Run `npm install` after pulling.
- UX review against four critical user journeys (December 2026): journeys in `docs/ux/cujs/`, results and changes in `docs/ux/cuj-audit.md`. In short: invoice lines in the post dialog, focus after posting, dashboard links open filtered lists, accounting period presets, ledger grouped by account with opening balances, sortable lists with 25 rows per page, Latin names laid out correctly in Arabic cells.
- Review round fixes (see `docs/review-findings.md`): no double post and the row takes the server's answer, the post dialog focuses "Back", the ledger hides the running balance under a partner filter, focus stays on the period button, and the Sales and Purchases period control reads "All periods".

## 4. Decisions needed

Ordered by impact.

1. **Dashboard scope.** Done in part: the KPIs the summary endpoint gives are connected and the other widgets were removed rather than marked "coming soon". Decide which removed widgets come back, in what order, once their endpoints exist (item 2).
2. **Backend endpoints for the dashboard.** Needed: a monthly series (sales, purchases, expenses, net profit), customer and supplier balances, and a branch filter. Each one is a backend change, in a separate PR from the analytics work (CLAUDE.md boundary). Decide who writes them and when.
3. **Definitions the dashboard depends on.** What "paid", "due" and "overdue" mean in the backend (the invoice model may not store a payment status); what "segment" means (product category?); which accounts count as expenses. These must be agreed before any dashboard number is connected.
4. **Ask Wethaq.** This is the graduation project's main deliverable: the `analytics_agent` app, the tool catalogue, the JSON Schema validator, the response contract, and an ADR. Decide the model runtime for the demo: Ollama `qwen3:8b` on `wethaq-server` (not reachable from the development machine right now), or the cloud fallback with synthetic data (off by default).
5. **Accounting default period.** The page opens on the current month, but the test data is in October to December 2026. There is no endpoint that returns the last month with posted entries (the journal entries endpoint has no list action). Options: a backend endpoint, or scanning up to 12 months from the frontend (12 requests).
6. **Invoice page.** Ledger, stock movement and dashboard references open the invoice list searched for the number, because numbers repeat across branches. A read-only invoice page (`/sales/:id`) would be the better target; it needs a design.
7. **Period filter on Sales and Purchases.** The disabled control was removed; the totals cover all invoices. Decide whether the filter should become real (`date_from`, `date_to`) and whether the totals follow it.
8. **Branch filter on invoices.** The invoice models store a branch, but the list endpoints were not checked for a branch parameter. Check the Figma design first: if there is no branch filter in the design, do not add one.
9. **Cancelled invoices.** Hidden now. Decide whether they should have a tab.
10. **Token storage.** The session token is kept in `localStorage` or `sessionStorage`, which a script injected into the page could read. Moving it to an httpOnly cookie needs changes in the backend and in the deployment. This is open item S4 in `review-findings.md`.
11. **Pagination.** None of the list endpoints paginate. Fine for test data, a problem for a large company. This is backend work, in a separate PR.
12. **Names in two languages.** The API has one name per customer, supplier, product, account and warehouse, so the page shows it in both languages. Decide whether the backend should add language-specific names.

## 5. Not connected or not verified yet

Not connected:
- Ask Wethaq (stub).

Not verified:
- A successful purchase post. It needs a purchase invoice with a line, a warehouse with stock and the accounting setup. The post dialog's lines for purchases were checked against the API response only (no purchase drafts in the test data).
- A user linked to a branch. The page hides the branch filter for that user, but whether the API limits warehouses and invoices to that branch was not tested with such a user.
- Loading and empty frames on Purchases (only the error frame was checked).
- The current sales and purchases pages on a real database with many invoices (pagination and speed).
- Mobile layouts. Out of scope.

Known limitations in the code:
- The `totals` block in the trial balance response mixes movement totals (`total_debit`, `total_credit`) with balance totals (`debit_balance`, `credit_balance`) under similar names. The page uses the balance columns. Renaming is a backend change.
- `useRemote` does not poll. A page left open does not refresh.
- Sales and Purchases use the same component (`InvoiceListPage`); a change to one changes both.

## 6. Commits on `feat/frontend`

- `6eafbfa` to `978d8c8`: login, sidebar role, Sales, README and run guide, security batch.
- `636da6d`: Purchases, Inventory and Accounting connected, `useRemote` added.
- `20eff65`: low-stock status uses the product's reorder point when the balance has none.
- `ee020ca`: trial balance shows each account's debit and credit balance.

Pushed to `origin/feat/frontend` up to `ee020ca`.

Backend work the frontend depends on is collected in `docs/backend-fixes.md`.
