# CUJ audit: desktop, December 2026

The four critical user journeys in `cujs/` were walked in the running app (Vite dev server against the local
Docker backend with synthetic data), at 1440 × 900, as a company admin. Desktop only: phone layouts are out of scope
for now. This file records what was found and what was changed in the same round.

## Results by journey

| Journey | Before | After |
|---|---|---|
| 01 Review and post drafts | Fails: the dialog showed customer, date and total only. Lines were never visible before an action that cannot be undone. After posting, focus fell to the top of the page. A refused post closed the dialog and showed "API 400" reasons nowhere. | Passes: the dialog loads the lines; Post is offered only once they are on screen. The dialog stays open while posting, and a refusal shows the server's reason inside it. Focus moves to the next draft's Post button. |
| 02 Dashboard follow-up | Partial: "Review" opened the whole Sales list (not the drafts), purchase drafts had no way in, and draft rows and invoice numbers were not links. | Passes: low stock opens `/inventory?status=low`; sales and purchase drafts each open their drafts tab; each draft and invoice number opens its list, filtered to that number. |
| 03 Month-end reports | Fails: periods were single months only. The ledger mixed accounts under one "running balance", and that balance started from zero on the first day of the period (no opening balance). References were plain text. | Passes: year to date, the last four quarters, last year and the last 12 months. The ledger is grouped by account with opening and closing balances; December closing balances match the cumulative trial balance for every account. Invoice references open the invoice's list. |
| 04 Ask Wethaq | Partial: the sidebar said "مساعد وثاق" and the page "اسأل وثاق"; one suggested question contained a placeholder ("[اسم الصنف]"); with no backend the page said "try again in a moment". | Passes for what can be tested without the backend: one name ("اسأل وثاق"), no placeholder questions, and a plain "not available yet" message that keeps the question. |

## Changes (all frontend)

- `pages/invoices/components/PostDialog.tsx`, `lib/lines.ts`: lines in the post dialog (product, quantity and unit,
  unit price, line total). Product names come from `/inventory/products/` and `/inventory/units/`, read once per
  sign-in; if that read fails, the lines still show. If the lines themselves fail, Post stays unavailable and there is a
  retry.
- `lib/api.ts`: `ApiError.detail` keeps the server's message (DRF `detail` or the first validation message).
- `pages/invoices/InvoiceListPage.tsx`: posting with the dialog open, focus after posting, tab and search in the address
  (`?tab=draft&q=…`), sortable columns, 25 rows per page.
- `components/SortHeader.tsx`: sortable column header with `aria-sort`. Used on Sales, Purchases and both Inventory tabs.
- `pages/inventory/*`: `?status=` and `?tab=` in the address, sortable columns, stock movement references as links.
- `pages/accounting/*`: period presets, ledger grouped by account with opening balances (from the trial balance up to the
  day before the period, `balance` is signed by each account's normal balance, so contra accounts add up too).
- `lib/routes.ts`: `invoiceListHref` and `draftsHref`.
- Latin names in Arabic cells (`.cell-bidi`, `dir="auto"`): "Al Baraka Trading Est." no longer reads ".Al Baraka…",
  and long names are cut at their own end.
- Pager buttons hidden when there is one page. Sidebar role shown in words ("مدير الشركة"). Top bar: the avatar and
  the chevron on the branch label were removed, because neither opens anything.

## Not done, and why

- **Bulk posting.** Left out on purpose: it would post invoices whose lines were not looked at, which is what journey 01
  exists to prevent. Reconsider only with a review step per invoice.
- **A custom date range in Accounting.** The presets cover month, quarter, year to date and last year. A free range needs
  a date-range control the design system does not have yet.
- **A real invoice page (`/sales/:id`).** References open the list searched for the number, since numbers repeat across
  branches. An invoice page is the better target once it is designed.
- **Fiscal years.** Years are calendar years: the backend has a `FiscalYear` model but no endpoint for it.
- **"فواتير البيع الآجل" subtitle on Sales.** It suggests credit sales only. Needs a team decision, not a code change.

## Not verified

- Posting a purchase invoice: the test data has no purchase drafts. The purchase detail endpoint was checked to return
  lines in the same shape as sales.
- A refused post from the real backend: tested by making one post request fail in the browser with a server message.
- Screen readers (NVDA) and the English (LTR) layout.
