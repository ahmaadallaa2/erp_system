# Review of PR #26 (frontend) before merge

2026-12-24. Reviewed `f245e77`, updated with `main` at `7821259`. Every page was run in a browser against a copy of the
frozen dataset `wethaq-syn-v1` (fingerprint `896f86c2…` verified), not only read.

**Verdict:** ready to merge once CI is green. The four blocking items below are fixed on the branch. Most of what remains
is backend work, in separate PRs.

## Fixed: these blocked the merge

| # | Problem | Evidence on the dataset | Fix |
|---|---|---|---|
| B1 | The balance sheet tab said "No posted entries up to this date" for a month without entries, the opening state in December 2026 | Shown under total assets of 11,265,895.79 SAR | The balance sheet has its own empty check |
| B2 | Low stock: the dashboard and the list it opens disagreed | 18 on the dashboard, 7 in the list (branch 2: 6 and 2). The page left out items at zero | One rule, the API's: quantity at or under the reorder point |
| B3 | "Items" counted rows, one per product and warehouse | 796 shown, 160 products | Counts products; the pager says "balances" |
| B4 | The dev server ran on port 5180, which no default configuration accepts (backend settings, `.env.example`, the shared server), so sign-in failed | CORS list is `http://localhost:5173` | Port 5173, with `strictPort` |

CI now has a frontend job: `npm ci`, typecheck, build.

## What was run

| User | Scope | Languages | Result |
|---|---|---|---|
| `owner` (A) | Company | ar, en | All pages load. Dashboard totals equal the ground truth (GT-10) |
| `auditor` (A) | Company | en | As the owner |
| `bm.jed` (A) | Branch 2, no accounting role | ar, en | Branch figures only; Accounting shows the "no permission" message |
| `acct.jed` (A) | Branch 2, accountant | ar, en | Branch figures and reports; balance sheet balanced |
| `noai.ruh` (A) | Branch 1 | en | Branch figures only |
| `nobranch` (A) | None | en | Zeros everywhere, labelled "All branches" (see L1) |

- Accounting: November 2026, 2026 to date and 2025, all four reports. Debit equals credit in each; the 2025 movement of every account equals GT-09.
- Posting: a sales invoice (`salesmgr.jed`) and two purchase invoices (`purchmgr.ruh`, `owner`) were posted, and totals, draft counts and focus were right. This closes "a successful purchase post was not tested". `bm.jed` gets a clear refusal and the draft stays.
- No page errors in the console, and no horizontal scrolling at 1440 px in either direction.

Not checked: screen readers, phone and tablet widths, browsers other than Chrome, and the server itself (the run used a local backend with the same data).

## Can wait: frontend

| # | Item |
|---|---|
| L1 | The scope label is guessed from `branch_id`. A user with no branch and no company-wide role sees "All branches" with zeros. Needs the flag of `backend-fixes.md` item 5 |
| L2 | General ledger for a year: 17,496 rows, about 250,000 page elements, 4 s to draw. Show one account at a time or add pages |
| L3 | Dashboard in Arabic: the counts of the follow-up list sit at the far left, away from their labels (`.num` sets the direction of a block element) |
| L4 | Accounting opens on the current month. On the dataset (data up to 2026-11-15) that is empty. Matters for the demo |
| L5 | A production build needs an absolute `VITE_API_BASE`; `/api` is rejected. OI-16 plans nginx on one origin, so this must change with the Compose service |
| L6 | An income statement for a branch leaves out company-level expenses (F-02 decision) and does not say so |
| L7 | Unused code: 12 dashboard components with sample figures, `pages/`, `shared/js/wethaq.js`. The sample invoices are also still the initial state of the live Sales and Purchases lists (hidden while loading). Delete in one PR. **Done:** the sample invoices went with #43; the 12 components, `dashboard/lib/`, `pages/`, `shared/js/wethaq.js` and the CSS rules and dict keys only they used are deleted |
| L8 | No tests. Start with the pure functions: periods, ledger balances, `safeInternalPath` |
| L9 | Units, accounts and products have one name in the API, so "Piece" and "Accounts Receivable" appear in Arabic pages |

## Can wait: backend, separate PRs

| Item | Evidence |
|---|---|
| **F-20** (security) | `nobranch` still gets all 796 rows from the warehouse balance report. The UI does not call these endpoints |
| Invoice and movement lists: one query per row | Sales list for the owner: 7,593 queries, 7.0 s, 11.7 MB. With `prefetch_related("items")`: 3 queries, 2.1 s. Same for movements (6.2 s to 2.4 s) and purchases (1.4 s to 0.8 s). The dashboard waits for the sales list, so it takes about 9 s. **First thing to fix after the merge** |
| The rest | `backend-fixes.md`, status table |

## Status of `review-findings.md`

| Status | Items |
|---|---|
| Fixed | A1 to A10, A15, U1; S1, S2, S3, S5, S6, S9; S11 (this review) |
| No longer applies | U3 (no sample dates left on the pages); A11 for the dashboard charts, which were removed |
| Open, before a deployment | S4 (refresh token kept in web storage), S7 (CSP and headers), S8 (user and scope are a copy from sign-in) |
| Open, minor | A12, A13 (skip link missing on Dashboard, Ask and Login), A14, S10, S12 (sign-in has no timeout), U2 |
| Open, refactoring | R1 to R6, D1 to D8, P1 to P6, E1 to E10, except where the code they describe was removed. None blocks |
