# Frontend review findings (to implement later)

Review only. Nothing here has been applied, except where a row says **Done**. Scope: `frontend/src`, desktop 1440, Arabic RTL and English LTR.
Contrast ratios below were computed by hand from the tokens in `shared/css/tokens.css`; confirm with a tool before relying on them.

**Update (2026-12-24):** the dashboard's sample-data components were deleted as dead code (no route rendered them): `Chat`, `Kpis`, `Filters`, `Customers`, `Inventory`, `Mix`, `Pnl`, `SalesChart`, `TrendChart`, `Transactions`, `Topbar`, `FollowUp` and all of `dashboard/lib/`, together with the CSS rules and dict keys only they used. Findings that point only at those files (A3, A4, A5, E6, E7, E8) no longer apply. In A10, A11, D3, D7, E2, E3, E9, U2 and U3, only the parts in other files remain.

## 1. Accessibility review (WCAG 2.1 AA)

### Already good (keep)
- Global `:focus-visible` ring (`shared/css/base.css:30`), reduced-motion rule, `lang`/`dir` set on `<html>` (`lib/i18n.tsx:30`).
- Login: real `<label>` for both fields, `aria-invalid` + `aria-describedby`, focus moves to the first invalid field, `autocomplete` values set.
- `PostDialog` uses native `<dialog>` with focus on the safe action (Back).
- Tables use `scope`, `caption`/`aria-label`, and `aria-sort` where sortable.
- Main text, danger and success pairs pass 4.5:1 (muted text on page 5.4:1, danger on soft red 5.7:1, green on soft green 5.9:1).

### Findings

| # | Sev | WCAG | Where | Problem | Change |
|---|-----|------|-------|---------|--------|
| A1 | Major | 2.4.7, 1.4.11 | `src/styles/dashboard.css:180` | `.field__opt:focus-visible` only changes the background to `--color-mint-bg` (#eef8f3 on white, about 1.1:1) and removes the outline, so keyboard focus in every Select list is almost invisible. A focused selected option looks the same as an unfocused selected one. | Replace with `outline: 2px solid var(--color-green); outline-offset: -2px;` for `:focus-visible` (keep the mint background for hover only). |
| A2 | Major | 4.1.2 | `src/pages/login/LoginPage.tsx:156-160` | Show-password button sets `aria-pressed` and also changes its label (Show/Hide). Screen readers say "Hide password, pressed", which is a double state. | Keep one static label (`login.show`) with `aria-pressed`, or keep the changing label and drop `aria-pressed`. |
| A3 | Major | 3.1.2, 1.3.1 | `src/pages/dashboard/components/Filters.tsx:20`, `Kpis.tsx:73` | `aria-label="Filters"` and `aria-label="KPIs"` are hard-coded English, read with the wrong voice on the Arabic page. | Add `filters.aria` / `kpis.aria` keys to `lib/dict.ts` (ar + en) and use `t()`. |
| A4 | Major | 4.1.2, 4.1.3 | `src/pages/dashboard/components/Chat.tsx:134` | Typing indicator is a `div` with `aria-label` but no role, so the label is ignored and "typing" is never announced. | Give it `role="status"` plus an `sr-only` text, or put the text in the existing live region. |
| A5 | Major | 4.1.2 | `src/pages/dashboard/components/Chat.tsx:163-170` | Chat button keeps `aria-label="open chat"` while it is open, and has no `aria-controls`. | Label from state (`chat.close` when open) and add `aria-controls="chat"`. |
| A6 | Major | 1.3.1, 4.1.2 | `src/components/Sidebar.tsx:76` | The "coming soon" state of disabled items is only a `title`, which keyboard and touch users never get. | Add `<span className="sr-only"> ({t("nav.soon")})</span>` inside the item, as the New invoice button already does. |
| A7 | Minor | 2.4.6, 1.3.1 | `src/pages/login/LoginPage.tsx:69` vs `:97` | The brand panel `<h2>` comes before the page `<h1>` in the DOM. | Make the brand title a `<p>` (or move the `<h1>` first). |
| A8 | Minor | 3.3.2 | `LoginPage.tsx:112, 139` | Required fields are not marked for assistive tech (the form uses `noValidate`). | Add `aria-required="true"` to both inputs. |
| A9 | Minor | 4.1.3 | `LoginPage.tsx:185-186` | Submit is `disabled` while loading, so focus is lost, and the "Signing in..." text is not announced. | Use `aria-disabled` and ignore clicks while loading; add a `role="status"` region for the loading text. |
| A10 | Minor | 2.5.3 | `LoginPage.tsx:87-91`, `dashboard/components/Topbar.tsx:59` | The language button shows "EN"/"AR" but its accessible name is "Switch language", so the visible text is not part of the name. | Start the name with the visible text, e.g. `aria-label="EN, ..."`, or show the full language name. |
| A11 | Minor | 1.4.13, 1.1.1 | `src/styles/dashboard.css:411-434`, `SalesChart.tsx:46-49`, `ask-wethaq/components/BarChart.tsx:30` | Chart tooltips show on hover/focus and cannot be dismissed with Escape; the bar label omits the difference and partial-period note; Ask bar slots only have a `title`. | Dismiss on Escape, add the difference and partial note to the `aria-label`, and keep the table view as the text alternative (confirm it is always reachable). |
| A12 | Minor | 1.4.3 | `shared/css/tokens.css:52,55` | `--color-slate` (#64748b) is about 4.8:1 on white but about 4.4:1 on `--color-surface-muted`; `--color-green-mid` is about 3.3:1. Fine for graphics, not for text. | Grep for text that uses them; switch text to `--color-text-muted`. |
| A13 | Minor | 2.4.1 | `DashboardPage.tsx` | Skip link exists on Sales, Purchases, Inventory and Accounting but was not found on Dashboard, Ask Wethaq or Login. | Verify; add the same skip link and `id="main-content"` where missing. |
| A14 | Minor | 4.1.2 | `src/pages/accounting/AccountingPage.tsx:279` | `role="tabpanel"` on a `display: contents` wrapper may lose its role in Safari. | Test with VoiceOver; if lost, use a real block element. |
| A15 | Minor | 2.1.1 | `Sidebar.tsx:70-83` | Items are `<a href="#id">` with `preventDefault`, so open-in-new-tab and copy-link do not work. | Use router `<Link to="/sales">` for pages that have a route. |

### Priority order
1. A1 (invisible focus in every dropdown), then A2 and A6.
2. A3, A4, A5 (labels and announcements).
3. The minor items.

## 2. Security and hardening review

Trust boundaries crossed by the frontend: user input (login form), the backend API, **agent/LLM output** (Ask Wethaq answers, links, sources) and browser storage. Review was by reading the code; nothing was run against a live backend.

### Already good (keep)
- No `eval`, no `innerHTML`; all three `dangerouslySetInnerHTML` uses take static strings today (`components/Icon.tsx:31,51`, `components/Sidebar.tsx:93`).
- Login errors are generic (`credentials`, `throttled`, `network`), the password is cleared after a failure, and there is no return-URL redirect (no open redirect).
- No secrets in the repo: only `frontend/.env.example`; the root `.gitignore` ignores `.env`.
- Scope (company/branch) is not sent by the client; the UI only hides a branch menu.

### Findings

| # | Sev | Where | Problem | Change |
|---|-----|-------|---------|--------|
| S1 | Medium | `src/pages/ask-wethaq/components/SourcesPanel.tsx:38`, `OutcomeCards.tsx:94` | `href={s.link.href}` / `href={action.href}` come from the agent response. Agent output is untrusted input; a `javascript:` or external URL would run or navigate on click. Safe today only because the data is fixtures. | Add a `safeInternalPath(href)` helper: accept only strings that start with a single `/` (not `//`) and match a route allowlist; render with router `<Link>`; drop the link otherwise. Add a test for `javascript:`, `//evil.com`, `https://...`. |
| S2 | Medium | `src/lib/session.ts:30`, `src/components/Sidebar.tsx:102` | There is no sign-out. `clearSession()` is defined but never called, so a token in `localStorage` stays until it is removed by hand. | Add a "Sign out" button to the user card: `clearSession()` then `navigate("/login")`. Also call it on any 401 from the API. |
| S3 | Medium | `src/App.tsx:14-17`, `src/lib/session.ts:21-27` | `Protected` only checks that `session.access` exists. A token past its 60-minute life (or a hand-written value) still counts as signed in, and the app shows protected pages until an API call fails. | Decode `exp` from the JWT (no verification, just for UX) and treat an expired token as signed out; handle 401 centrally by clearing the session and redirecting. Validate the shape in `getSession()` (`typeof access === "string"`). |
| S4 | Medium | `src/lib/session.ts:15-16`, `src/lib/auth.ts:30` | The refresh token is stored in web storage and never used. "Remember me" puts both tokens in `localStorage`, readable by any script on the origin. | Store only `access` until a refresh flow exists. For persistent sign-in, ask the backend for an httpOnly, SameSite refresh cookie instead of storing the refresh token in JS. Decide and record it as an ADR. |
| S5 | Medium | `src/lib/session.ts`, `src/pages/ask-wethaq/AskWethaqPage.tsx:33,97` | Ask Wethaq conversations (answers with company figures) are kept in `sessionStorage` under `wethaq.ask.turns:<email>` and are not removed on sign-out (there is none). | In `clearSession()`, also remove every key that starts with `wethaq.ask.turns:`. |
| S6 | Medium | `src/lib/config.ts:5` | `API_BASE` falls back to `http://localhost:9000/api`. A production build without `VITE_API_BASE` would send passwords to a cleartext localhost URL. | In production (`import.meta.env.PROD`) throw at startup if `VITE_API_BASE` is unset or not `https://`; allow `http://` only for `localhost` in dev. |
| S7 | Medium | `frontend/index.html`, hosting config | No Content-Security-Policy or other security headers. Tokens live in web storage, so any injected script can read them. | Serve these from the web server or CDN (not a `<meta>`, because `frame-ancestors` is ignored there): `Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self' <API origin>; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`, plus `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. React `style={...}` needs `style-src-attr 'unsafe-inline'`; check fonts are self-hosted. |
| S8 | Medium | `src/pages/accounting/...`, `Sidebar.tsx:80,102` | The UI reads authority (`session.user.branch_id`, `role`) from a copy stored at login. After a role or branch change on the server the old copy keeps showing the old menu until the next login. | Treat the stored `user` as a cache: on app load call `GET /api/auth/me/` (or `/auth/context/`) and use that result; keep scope decisions on the server. |
| S9 | Low | `frontend/.gitignore` | Only `node_modules/` and `dist/` are listed. `frontend/.env.local` or `.env.production` would not be matched by the root `.env` pattern. | Add `.env`, `.env.*` and `!.env.example`. Add a comment in `.env.example` that every `VITE_*` value is public in the bundle. |
| S10 | Low | `src/components/Icon.tsx:51` | `Glyph` takes any `markup` string into `dangerouslySetInnerHTML`. Safe while callers pass constants, but one data-driven call would be an XSS. | Type `markup` as a union of the exported constants, or build the SVG with JSX; add the `react/no-danger` lint rule with an explicit allow on these three lines. |
| S11 | Low | repo CI | No frontend job found under `frontend/`. | Add a CI job: `npm ci`, `npm run typecheck`, `npm run build`, `npm audit --audit-level=high` (advisory first), secret scan; pin actions by SHA. Check the repo-root `.github/workflows` first. |
| S12 | Low | `src/lib/auth.ts:17` | `fetch` for login has no timeout, so a hung server leaves the button on "Signing in..." forever. | Use an `AbortController` with a 15 s timeout and map it to the `network` failure. |

### Priority order
1. S1 and S2 before the Ask API or any real login is wired.
2. S3, S4, S6, S7 before the first deployment.
3. S5, S8, S9, then the Low items.

## 3. Simplify review (reuse, simplification, efficiency, altitude)

Four read-only agents reviewed `frontend/src`. Their line numbers come from greps and partial reads, so open the file and check before editing. Findings that several agents reported are merged. Nothing was changed.

### Structure (highest value)

| # | Change | Where | What to do |
|---|--------|-------|------------|
| R1 | One page shell | `AccountingPage.tsx:121-124,238-262`, `InventoryPage.tsx:103-106,166-195`, `InvoiceListPage.tsx:145-148,167-205`, `DashboardPage.tsx:73-90`, `AskWethaqPage.tsx:243-251` | Each page repeats the skip link, `skipToMain`, `<Sidebar>` with the same `onNavigate`, `<PageTopbar>`, `<main id="main-content">`, the `document.title` effect and the "sample data" intro pill. Create `<AppShell session active title icon>` plus `useSidebarNav(active)`, `usePageTitle(key)` and an `<IntroNote>` for the pill. About 40 lines leave each page, and `skipToMain` stops existing three times. Let the dashboard reuse `PageTopbar` (a slot for its filters) instead of its own `Topbar.tsx`. |
| R2 | Shared async-state kit | `AccountingPage.tsx:79-92,126-133,307-332`, `InventoryPage.tsx:48-61,125-132,261-289`, `InvoiceListPage.tsx:42-61,115-124` | The `afterRetry` ref plus focus effect, the `unavailable` dash, the `figure()` ternary and the loading/error blocks are copied three times. Add `useRetryFocus(status, target)`, `<Unavailable/>` / `<Figure>`, `<LoadingNote>`, and give `ErrorCard` `titleKey`/`bodyKey`/`onRetry` so Inventory and Accounting reuse it. Use refs (or `forwardRef` + `focusActive()` on `TabList` and `Select`) instead of `document.querySelector(".sales-loading")` and `.sales-tab[aria-selected]`. |
| R3 | Move shared pieces out of `pages/invoices/` | `InventoryPage.tsx:13-20`, `AccountingPage.tsx:12-16,32` | Inventory and Accounting import `Pager`, `StateCard`, `FilterChip`, icons, `useSampleData` and `invoices.css` from the invoices folder. Move them to `src/components/` and `shared/css/`, and rename the `.sales-*` classes and `sales.unavailable` / `sales.loading` / `sales.dlg.final` keys to neutral names (`list.*`, `state.*`). |
| R4 | A real data layer | `src/pages/invoices/lib/useInvoices.ts:4-45` | `IS_SAMPLE_DATA = true` is a literal and `useSampleData` fakes loading with a 500 ms timer. Create `src/lib/data/` with `useResource(key, fetcher)` and a `source` (sample or API) chosen by config; derive `IS_SAMPLE_DATA` from it; show the notice once in the shell. Invoice posting becomes a mutation. Do this when wiring the API, not before. |
| R5 | One dev-preview mechanism | `useInvoices.ts:9-14`, `accountingData.ts:140-152`, `AskWethaqPage.tsx:22-51,150-208` | Three separate `?preview=` readers; the Ask page guards about eight handlers with `if (previewTurns) return`. Create one dev-only `devPreview` module, or feed fixtures in as a data source so pages do not know about previews. |
| R6 | Typed i18n keys | `InvoiceListPage.tsx:45,183`, `PostDialog.tsx:50,54`, `AccountingPage.tsx:117-119`, `lib/dict.ts` (341 lines) | Keys are built at runtime (`${ns}page.title`, `"acc.tab." + tab`), so unused or missing keys cannot be found or type-checked. Type `t()` from the dictionary, move per-kind labels into the `InvoiceKind` object, use one plural helper instead of `acc.count` / `acc.count.one`, and split `dict.ts` per page. |

### Reuse and duplicates

| # | Change | Where | What to do |
|---|--------|-------|------------|
| D1 | Currency label twice | `ask-wethaq/format.ts:20-25` vs `lib/format.ts:17-22` | Delete `currencyUnit`; give `currencyLabel(t, code?)` a code argument. Update imports in `AskWethaqPage.tsx:9`, `AnswerCard.tsx:4`, `AnswerMeta.tsx:3`, `FollowUps.tsx:4`. |
| D2 | Number formatting split | `ask-wethaq/format.ts:6-34` vs `lib/format.ts:5-30` | `formatNumber` and `formatCompact` repeat `moneyText`, `intText`, `pctText` and `compactText` (K/M/B twice, different rounding). Make `lib/format.ts` the only home. Replace `toFixed(1)+"%"` in `Customers.tsx:16,28,46`, `Mix.tsx:70,88`, `lib/answer.ts:23,31,52` with `pctText`, and `toLocaleString("en-US")` in `InventoryTables.tsx:54` with `intText`. |
| D3 | Two date formatters | `dashboard/lib/data.ts:247-249` (`fmtDate`, magic `month + 7`) vs `invoices/lib/data.ts:66-73` (`dateText`, year 2026 hard-coded) | One `formatDate(date, lang)` in `lib/format.ts`, with the year and month constants in one place. |
| D4 | Icons defined in several places | `components/Icon.tsx`, `invoices/components/icons.tsx`, `inventory/components/icons.tsx`, `Select.tsx:142`, `LoginPage.tsx:88`, `<img>` chevrons in `PageTopbar.tsx`, `FollowUps.tsx`, `AnswerMeta.tsx` | `XIcon` and `CloseIcon` draw the same X, `WarnIcon` and `AlertIcon` overlap, and the chevron is drawn four ways. Merge into `src/components/icons.tsx` with one shared `base` and one `ChevronDown`. |
| D5 | Duplicate CSS | `ask-wethaq.css:468` and `invoices.css:211` (`.skel`); `base.css:35` and `invoices.css:373` (`.sr-only`) | Keep one `.skel` set (with a `.skel--block` modifier for Ask) in `shared/css`, and delete the second `.sr-only`. |
| D6 | Raw colours instead of tokens | `inventory.css:45-47`, `invoices.css:211,367` | `#fdecea` / `#b42318` should be `var(--color-danger-soft-bg)` / `var(--color-danger)`. Add `--color-skeleton-hi` and `--color-warning-text` for `#f1f3ef` and `#9a5b00`. |
| D7 | Inline style objects | `AccountingPage.tsx:39-65` (`BANNER`, `BANNER_ACTION`), `:149,270,279`; `ReportTables.tsx:30,211-218`; `Customers.tsx:37`, `Inventory.tsx:21,49`, `Kpis.tsx:40`, `FollowUp.tsx:47` | Move to classes (`.alert-banner`, `.alert-banner__action`, `col` rules). Dynamic bar widths may stay inline. |
| D8 | Focus-after-change timers | `InvoiceListPage.tsx:112,136-141`, `InventoryPage.tsx:117`, `AccountingPage.tsx:350`, `AskWethaqPage.tsx:156,185,207,219` | A `focusSoon(el \| () => el)` helper in `src/lib/focus.ts`. `PageTopbar.tsx:32-65` and `Select.tsx:42-96` are two hand-built listboxes; reuse `Select` or share a `useMenuKeys` hook. |

### Simplification inside pages

| # | Change | Where | What to do |
|---|--------|-------|------------|
| P1 | Page reset on every filter change | `InventoryPage.tsx:146-160,235-241`, `InvoiceListPage.tsx:237,267-312` | About 12 hand-written `setX(v); setPage(1)` pairs. Use one `onFilter(set)` wrapper or key the page to the filters. Extract the shared `<SearchBox>` (search + clear button). |
| P2 | Filter chip labels built twice | `InventoryPage.tsx:296-318`, `InvoiceListPage.tsx:325-349` | `FilterChip` should take `label` and `onRemove` and build the `sales.chip.remove` text itself (about 20 lines saved). |
| P3 | KPI markup written four times | `AccountingPage.tsx:151-200` (two status items bypass `stat()`), `InventoryPage.tsx:198-210`, `InvoiceListPage.tsx:208-250` | Shared `<Kpi label value note>`; one `<Dash srText>` for `noData` and `unavailable`. |
| P4 | Casts and derived state | `InventoryPage.tsx:94-99,330` (`as Balance[]`), `:63-70` (`totals` memo adds nothing), `InvoiceListPage.tsx:95-98,157-161` (`tabCounts` + `tabs`) | Paginate inside each tab branch to drop the casts; build tabs from one `["all","draft","posted"].map`. |
| P5 | `AskWethaqPage.tsx` clean-up | `:156-159` and `:207-210` (same focus+select, second one mis-indented), `:54-55` (two stacked comments), `:213` (`onShowExamples: reset`), `:62-82` (announcement building) | Extract `focusQuestion()`, delete line 54, pass `reset` directly, move the status-string logic to a pure `announcement(result, t)` function. |
| P6 | Dead code | `frontend/pages/dashboard/dashboard_v2.*`, `frontend/pages/_template/`, `frontend/shared/js/wethaq.js`, the comment in `vite.config.ts:4`; dict key `sales.k.count` (`dict.ts:19,188`) | **Done** (`pages/`, `shared/js/`, the README section and the dict key are deleted). Agents' greps found no imports (the files only reference each other). Delete them and the "Legacy static pages" part of `frontend/README.md`. Check that `src` does not import `shared/css` or `shared/assets` before touching those. |

### Efficiency

| # | Change | Where | What to do |
|---|--------|-------|------------|
| E1 | Route-level code splitting | `src/App.tsx:5-11`, `main.tsx:5` | All seven pages, their sample data and CSS ship in one 470 kB chunk, so the login page pays for everything. Use `React.lazy` + `<Suspense>` per page, and import `dashboard.css` from `DashboardPage`. |
| E2 | Sample data built at import | `salesData.ts:33`, `purchasesData.ts:33`, `inventoryData.ts:115,165`, `dashboard/lib/data.ts:74-77,122`, `accountingData.ts:102,152` | Builders run at startup on every route. Lazy plus memoized getters (or E1) fix it; drop them from production once the API exists. |
| E3 | Listener re-added every render | `AskWethaqPage.tsx:170-177` | The Escape `useEffect` has no dependency array. Keep `stop` in a ref and depend on `[busy]` only (same pattern as `Chat.tsx:72-76`). |
| E4 | Typing re-renders the whole transcript | `AskWethaqPage.tsx:42,55-56` | `question` lives in the page, so each keystroke recomputes `earlier` and re-renders `TurnView`. Move the draft into `QuestionBox` or memoize `earlier` and `TurnView`. |
| E5 | Option arrays rebuilt each render | `AccountingPage.tsx:202-212,276`, `InventoryPage.tsx:135-139`, `InvoiceListPage.tsx:154,257` | `useMemo` the options and tabs (this also lets `React.memo` work on `Select` and `TabList`). |
| E6 | Hot-path DOM reads | `TrendChart.tsx:72` | `querySelector("svg")` and layout read on every pointer move. Cache the rect on enter/resize and call `setState` only when the hovered index changes. |
| E7 | Hidden chat still works | `Chat.tsx:82-85,106` | The scroll effect forces layout even when the chat is closed. Skip when `!open`; consider mounting the chat on first open. |
| E8 | Dashboard recomputation | `FollowUp.tsx:16`, `Customers.tsx:9`, `Kpis.tsx:90` | Sort, max and `rows.map` run on every dashboard render (chat open/close, nav). Move them into `computeMetrics` (already memoized) and `React.memo` the cards. |
| E9 | Small leaks | `Select.tsx:69`, `Transactions.tsx:34` | Clear the 700 ms type-ahead timer on unmount; replace `useEffect(() => setAllTx(false), [branch])` with a `key={branch}` reset. |
| E10 | Skeleton shimmer | `invoices.css:211` | `background-position` animates forever per cell. Prefer a `transform` on a pseudo-element, or fewer cells. |

Fine as they are: fixtures for Ask are tree-shaken in production, and timer and listener cleanup in `Chat`, `PostToast` and `DashboardPage` is correct.

### Suggested order
1. R1 + R2 + R3 together (one refactor PR; most of the other items get smaller afterwards).
2. D1-D3 (formatting) and D4-D6 (icons and CSS).
3. E1 + E2 (lazy routes), E3.
4. P5, P6 (dead code), then the rest.
5. R4 and R5 only when the API is wired.

## 4. UI design review (Purchases, Inventory, Dashboard)

Method: rendered at 1440x1136 in the browser pane, English and Arabic, with the demo session on localhost. Looked at: Purchases (list, loading, empty, error; Arabic list), Inventory (balances, movements in Arabic, empty, error; Arabic balances), Dashboard (English top, Arabic scrolled). Not checked: Dashboard in Arabic at the very top, Inventory loading, keyboard order beyond the Select lists, 200% zoom. Mobile is out of scope by decision.

What works (keep): the three states (skeleton, empty, error) look the same on both list pages and use the same wording style; the dashes in the KPI cards on error and zeros on empty are consistent; Arabic mirrors correctly (table columns, pager, sidebar on the right, numbers at the end); disabled "New invoice" and row arrows are clear and match the decision; the "Sample data" pill is visible on every page.

### Must fix
| # | Where | Problem | Change |
|---|-------|---------|--------|
| U1 | `src/styles/dashboard.css:180` (all Select lists: Purchases supplier, Sales customer, Inventory branch/status, Accounting filters) | Confirmed on screen: opened the Supplier list from the keyboard and moved down; the focused option shows only a very faint mint tint, almost the same as the white list. A keyboard user cannot see where they are. Same as A1. | `.field__opt:focus-visible { outline: 2px solid var(--color-green); outline-offset: -2px; }`; keep the tint for hover only. |

### Should fix
| # | Where | Problem | Change |
|---|-------|---------|--------|
| U2 | `src/components/PageTopbar.tsx`, `dashboard/components/Topbar.tsx` | The round avatar at the top right is an empty grey circle on every page. It looks unfinished and does nothing. | Show the user's initials from `session.user.name`; make it the account menu with the sign-out action (also fixes S2). Give it an accessible name. |
| U3 | `dashboard/lib/data.ts`, `invoices/lib/data.ts`, `inventoryData.ts` | Sample time lines disagree: the Dashboard header says 14 December 2025 and shows July to December data, while Sales, Purchases, Inventory and Accounting show October 2026. Moving between pages feels like two different companies. | Pick one sample "today" and period constant (for example December 2026) and derive all sample dates from it. |
| U4 | console | The console still lists old errors ("useI18n must be used inside LangProvider" from `InvoiceListPage`, a missing-key warning in `AccountingPage`). They are marked as from earlier page loads and the pages render correctly now, so they look stale. | Do one hard reload with a clean console on each page to confirm there are no live errors. |

### Nice to have
| # | Where | Change |
|---|-------|--------|
| U5 | Loading state of the list pages | The only text is a small "Loading invoices..." under the skeleton; fine for screen readers (it has `role="status"`), but a short visible line near the table header would help sighted users on slow connections. |
| U6 | Dashboard top | Two rows of filters plus the "Showing: ..." chips take the first screen before any figure. If the Figma allows, collapse the chips into the filter row. |

## Overall priority (all four reviews)
1. U1 / A1 (invisible focus in every dropdown), A2, A6.
2. S1, S2 (link validation, sign-out) before the API is wired; S3, S4, S6, S7 before the first deployment.
3. R1-R3 refactor, E1/E2 lazy loading, D1-D6.
4. The remaining Minor and nit items; the three nits left from the code review (candidate id on retry, stale slow flag, tabpanel role).

## Status log

- **Done (focus + a11y batch):** A1/U1 (option focus ring, `dashboard.css`), A2 (password toggle keeps one label + `aria-pressed`), A3 (translated `aria-label` for Filters and Key figures, new keys `a11y.filters` / `a11y.kpis`), A4 (typing indicator hidden from AT, separate `role="status"` text), A5 (chat button label follows state, `aria-controls`), A6 (sidebar "Coming soon" as screen-reader text), A7 (login brand title is a `<p>`, so the page has one `<h1>` and no `<h2>`), A8 (`aria-required` on both login fields), A9 (submit uses `aria-disabled` + a status region instead of `disabled`), A10 (language buttons start with the visible "EN"/"AR").
- **Not done yet (still open):** A11 (chart tooltips and labels), A12 (check muted-colour text usage), A13 (skip links on Dashboard, Ask, Login), A14 (tabpanel `display: contents`, needs VoiceOver), A15 (router links in the sidebar), plus sections 2 to 4.

- **Done (security batch):** S1 (`safeInternalPath` in `src/lib/routes.ts`; agent links in `SourcesPanel.tsx` and `OutcomeCards.tsx` render only for app paths, through router `<Link>`; fixtures now use `/sales`), S2 (Sign out button in the sidebar user card), S3 (an expired JWT counts as signed out and the session is cleared; `getSession()` also checks the shape), S5 (`clearSession()` removes the saved Ask Wethaq conversations), S6 (production build needs `VITE_API_BASE`, `https://` unless localhost, no silent localhost default), S9 (`frontend/.gitignore` ignores `.env*` except `.env.example`; comment in `.env.example`).
- **Not done (security):** S4 (drop or move the refresh token; needs a decision), S7 (CSP and headers; set at the web server or CDN), S8 (read user and scope from `/auth/me/`; needs the API), S10 (`Glyph` markup type), S11 (frontend CI job), S12 (login request timeout). Also: a central 401 handler is still needed once the first real API call exists.

## Backend connection check (local)

- Local backend on `127.0.0.1:9000` is healthy. `POST /api/auth/login/` returns 200 with `access`, `refresh`, `user`; a wrong password returns 401.
- The frontend login works end to end: the browser POST returns 200, the session is saved in `sessionStorage` (Remember me off), and the app opens the dashboard with the user's name in the sidebar.
- Gaps found:
  - `user.role` is missing. The backend returns `user_type` (`company_admin`, `branch_manager`, ...), not `role`, so the sidebar role line stays empty. Fix on the frontend: read `user_type`, or add a `role` field in the backend `MeSerializer`.
  - The sidebar name uses `full_name`, which the backend does return.
- Still on sample data: every list and report page. Ask Wethaq still fails by design.
- Test account: `admin@wethaq.test` (company `Wethaq Local Test Co`) exists in the local dev database only.
- **Fixed:** the sidebar role line now reads `user_type` (the API's field). `SessionUser.role` was removed. Verified in the browser: it shows `company_admin`. A translated label (for example مدير شركة) is still open.

## Sales invoices connected to the backend (local check)

- **Done:** `/sales` reads `GET /api/sales/invoices/` and the customers from `GET /api/partners/partners/customers/` (`src/pages/sales/salesApi.ts`, shared client `src/lib/api.ts`). Posting a draft calls `POST /api/sales/invoices/{id}/post/`; a refused post keeps the draft and shows an alert. A 401 clears the session and goes to `/login` (this closes the "central 401 handler" item for the calls made through `apiRequest`).
- **Model change:** `Invoice.day` became `Invoice.date` (YYYY-MM-DD, as the API sends it) plus an optional `id`. Sample data for Sales and Purchases was converted; Purchases, Inventory and Accounting still use sample data.
- **Checked against the local backend:** list and totals match the database (4 invoices, posted 10,014.55, 2 drafts 2,277.00, oldest draft Oct 20, 2026), the customer filter, Arabic and English, the broken-token redirect, and the refused post (the test invoice has no items, so the server answers 400 "Cannot post an empty sales invoice").
- **Not verified:** a successful post. It needs an invoice with items, a product, a warehouse and accounting accounts in the local database.
- **Decisions still open:**
  - Cancelled invoices are left out of the list (the page has Draft and Posted tabs only).
  - The Period filter is still the fixed "October 2026" label; the list shows every invoice the API returns, whatever its date. Wire `date_from` / `date_to` when the period picker is designed.
  - The API has one customer name, so it is shown in both languages.
  - The row arrow for posted invoices stays disabled (no invoice screen yet).

## Purchase invoices connected to the backend (local check)

- **Done:** `/purchases` reads `GET /api/purchases/invoices/` (date field `invoice_date`) and the suppliers from `GET /api/partners/partners/suppliers/`; Post calls `POST /api/purchases/invoices/{id}/post/` (`src/pages/purchases/purchasesApi.ts`). Same page component, same behaviour as Sales.
- **Checked locally:** 3 invoices shown (the cancelled one is left out), posted total 12,832.07, 1 draft of 5,230.00, oldest draft Oct 27, 2026, "Sample data" pill gone; the refused post (empty invoice) keeps the draft and shows the alert.
- **Not verified:** a successful post (needs items, stock and accounting accounts). Same open decisions as Sales: cancelled invoices hidden, Period filter still a fixed label.

## Inventory and Accounting connected to the backend

- **Done:** `/inventory` loads balances, products, units, warehouses and stock transactions (`src/pages/inventory/inventoryApi.ts`); `/accounting` loads the trial balance, income statement, balance sheet and general ledger of the chosen month (`src/pages/accounting/accountingApi.ts`). Both use the new `useRemote` hook (`src/lib/useRemote.ts`: loading, ready, error, newest request wins, `?preview=` frames kept).
- **Model changes:** ledger and movement rows carry an ISO date and their own names instead of day numbers and hard-coded maps (`ACCOUNTS`, `PARTNERS`, `BRANCHES`, `UNITS` lookups are gone from the live path); the "Sample data" pill was removed from both pages.
- **Backend facts that shaped it:** for IN and OUT stock transactions the warehouse is `source_warehouse` (the model rejects a destination unless the type is TRANSFER); a partner is only allowed on reconcilable accounts; the API has no branch names, so the Inventory "Branch" column and filter are now "Warehouse" (EN and AR text changed).
- **Checked:** `npx tsc --noEmit` and the production build pass. Local test data was created in the dev database (3 products in 2 warehouses, 4 posted stock transactions, 4 posted journal entries in Nov and Dec 2026).
- **Checked in the browser (EN, local data):** Inventory totals, values (quantity x average cost), Low and Out of stock statuses, warehouse names and the five movement rows; Accounting trial balance (balanced), income statement (net 7,700.00), balance sheet (balanced) and the ledger (6 lines, partner names). Fixed on the way: a balance reorder point of 0 hid the product's own, so a low item showed as In stock. Not checked: Arabic view, loading and error frames, and a trial balance line with a negative natural balance (shown on its own side with a minus sign).
- **Dashboard and Ask Wethaq:** not connected. The dashboard needs data no endpoint returns (see README, Not done yet); Ask Wethaq has no backend API.

## Review round: code, security and accessibility (three reviewers, read-only)

**Fixed after the round (verified in the browser, AR):**
- Sales and Purchases: the period control said "October 2026" while the totals covered every invoice. It now reads "All periods" (still disabled; a real period filter is an open decision).
- Posting: a draft whose post request is running ignores further clicks (`aria-disabled`, `aria-busy`), so one invoice is never posted twice. Checked with a delayed request: one POST, no second dialog.
- Posting: the row takes the date and total that the server answered; number and party stay as listed.
- Post dialog: focus goes to "Back" (the safe choice) after the dialog opens, in Arabic too. `autoFocus` ran before `showModal()` and did nothing.
- Accounting ledger: with a partner filter the running balance column shows "—" (unavailable), because the API's running balance is per account across all partners and does not add up from filtered rows.
- Accounting: the filter bar is no longer `inert` while a report loads, so focus stays on the period button after choosing a period.

**Not fixed, still open:**
- Trial balance: an account type the page does not know is dropped silently, so totals could be short. Should fail loudly or show an "other" group.
- Invoices of a deleted customer or supplier show no name (the partner lists skip deleted partners, and the invoice list returns only an id).
- Inventory: a balance whose product is missing from the products list shows the product id as its name.
- Accessibility: zero amounts in the report tables are read as empty cells; the clear button sits inside a `<label>`; `aria-controls` on the invoice and inventory tabs points to panels that do not exist; "Forgot password" is a span, not a link; loading notices may not be announced on first load; invoice numbers inside Arabic sentences have no bidi isolation; several controls have no explicit `:focus-visible` rule; Pager and filter-chip buttons lose focus when they disappear or become disabled.
- Security: tokens (and the refresh token, which the client never uses) are kept in `localStorage` with "Remember me"; sign-out does not call the backend, so tokens stay valid until they expire; no Content Security Policy; the 401 handler can fire several times; the old static pages (`pages/`, `shared/js/`) use the same storage key and `innerHTML` and should be deleted if they are not deployed.
- Checked and safe: no value from the API reaches HTML, no open redirect, `?preview` is gated by `import.meta.env.DEV`, the production API base check, the agent links filter, secrets in tracked files.

## Review round 2: data layer and simplification (frontend-only fixes)

The backend findings (repeated invoice numbers, branch reports, opening balance, scoping, company-wide flag, and others) are in `docs/backend-fixes.md`.

**Fixed in the frontend (checked in the browser with intercepted API responses):**
- Rows are identified by the API `id`, not the invoice number (numbers repeat across branches). Two drafts both numbered SINV-00001 post the right id.
- A 403 now says so: "no permission to post" on Sales and Purchases, "no permission to view the reports" on Accounting (`useRemote` returns `forbidden`).
- A missing customer or supplier shows "Deleted party"; a balance whose product is missing shows "Deleted product" instead of a raw id; a missing warehouse shows a dash.
- Stock valuation uses integer arithmetic (quantity in hundredths x cost in ten-thousandths).
- The trial balance tab says its figures are the period's movement, not closing balances.
- Removed about 150 lines of dead inventory sample data, `useSampleData`, `IS_SAMPLE_DATA`, the duplicated `previewState`/`LoadStatus`, and three unused exports.

**Not done on purpose:** per-tab loading of the four reports (one failing report still fails the page); hiding the Post button by role (the API sends no permissions); merging `useInvoices` into `useRemote` and the sales/purchases loaders into one factory (judgment calls, medium risk).

