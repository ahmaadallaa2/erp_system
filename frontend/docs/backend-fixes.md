# Backend fixes needed by the frontend

Found while connecting the frontend and in a read-only review of the data layer (2026-12-12). The frontend cannot fix these. Per `CLAUDE.md`, fixes to existing ERP code go in **separate PRs** from analytics-agent work. Items marked "reviewed" come from reading both sides, not from running a failing case; reproduce before fixing.

Order is by impact.

**Status on 2026-12-24** (checked against `main` at `575fd8c`; "reproduced" means run on `wethaq-syn-v1`):

| # | Status |
|---|---|
| 1 | **Mostly fixed by #22**: a second branch can post its `SINV-00001`, and a cancel finds the right stock transaction. A refused post answers 400 instead of 500 since #33 |
| 2 | **Fixed by #25**: `JournalEntry.branch`; reversals keep it. Entries without a branch are company-level by decision |
| 3 | Open in the API. The page works around it with the trial balance of the day before the period, and the figures are right |
| 4 | **Closed by decision (2026-12-24)**: a branch user reads the names of all warehouses (transfers need them) and the company-wide balance of a partner (credit decisions need it). Units stay shared by all companies |
| 5 | **Fixed**: the API sends `company_wide` (#35) and the page uses it |
| 6 | Open |
| 7 | **Fixed**: #34 prefetches the lines, #42 answers in pages with search, ordering and a summary, and the pages use them. The ledger still returns every row of the month |
| 8 | **Fixed**: the API sends `permissions` (#35) and the page hides what they do not allow |
| 9 | Open. Reproduced: a running balance of 10,000,000,000.00 raises `InvalidOperation` |

F-20 (two inventory reports returned the whole company to a user without a branch) is fixed by #32.

**Found while building the document pages (FE-S2, 2026-12-24)**. 10, 11 and 15 were reproduced on a copy of `wethaq-syn-v1`; the others come from reading the API:

| # | Request |
|---|---|
| 10 | **Fixed by `fix/landed-cost-rounding` (leader's decision, 2026-12-25).** Unit costs stay at two decimals; 1004 is debited with the stock value the movements record, 2001 is credited with the invoice total, and the rounding difference (a few cents) goes to 5003 Purchase Expenses, debit or credit. 10 SAR of shipping over 10 and 3 units now posts. The new refusals are translated: see §10 |
| 11 | **Fixed (2026-12-26, ADR-0007)**: a posted stock transaction can be cancelled, and a company can turn on journal entries for its stock documents. Off by default, so for `wethaq-syn-v1` stock value and account 1004 still differ |
| 12 | A document is saved in several calls (header, then each line). One endpoint that takes the header with its lines would make it one step that either works or does not |
| 13 | Company details (tax number, commercial record, address) are readable by CompanyAdmin and Auditor only, so an invoice printed by sales shows the company and branch names without them. Needs a decision on the access rule |
| 14 | `posted_by` and `cancelled_by` are ids; only user administrators can turn them into names |
| 15 | A partner, product or warehouse that has a balance can be deleted (`204`). The page advises making it inactive instead |
| 16 | **Open (found 2026-12-25, not fixed).** `StockMovement.Meta.ordering = ['id']`, so `StockService.post_transaction` applies the lines of a transaction in random UUID order, and `_update_average_cost_on_in` rounds the average cost to 0.01 after each line. A product that appears on two lines of one document can end with an average cost that depends on that order: 5 units at 4.40 in stock, then 5 at 5.32 and 5 at 9.49, gives 6.40 one way and 6.41 the other. Fix: apply the lines in a stable order, or merge the lines of one product before updating the average |

## 1. Invoice numbers repeat across branches (reviewed)

- `sales/models/sales_invoice.py` (sequence key `sinv_branch_<branch>`, constraint `unique_sales_invoice_number_per_branch`) and `purchases/models/purchase_invoice.py` (same pattern). Every branch starts at `SINV-00001` / `PINV-00001`.
- `AccountingService.create_sales_invoice_entry` and the purchase twin (`accounting_service.py`) refuse a second entry with the same company + reference + journal and raise Django `ValidationError`. The post views (`sales/api/views/invoices.py`, `purchases/api/views/invoices.py`) catch only `ValueError`, so a second branch posting its `SINV-00001` gets a **500**.
- `_get_original_stock_transaction` (`sales_service.py`) matches `reference=invoice_number` company-wide, so a cancel can reverse another branch's stock.
- Fix: make the number unique per company (company-scoped sequence), or add the branch to the journal-entry and stock-reference lookups. Catch `django.core.exceptions.ValidationError` in the post and cancel actions and return 400.
- Frontend side is already fixed (rows are keyed by `id`).

## 2. Branch reports leave out reversal and manual entries (reviewed)

- `accounting/services/reports.py` `branch_entry_q` attributes an entry to a branch only through `linked_payment`, `sales_invoice`, `purchase_invoice` or `stock_transaction`. Cancellation reversals (`REV-...`, `sales_service.py`) and manual journal entries are linked to none of these.
- Effect: a branch-limited user's revenue, receivables, ledger and balance sheet still include cancelled invoices, manual entries never show, and the "balanced" badge can be wrong. A company-wide user sees different numbers for the same branch.
- Fix: give `JournalEntry` a branch (or link reversals to their invoice) and filter on it.

## 3. General ledger has no opening balance (reviewed)

- `reports.py` `running_balances` starts at 0 for each account over only the rows between `start_date` and `end_date`.
- Effect: for balance-sheet accounts the November ledger starts again from 0 and disagrees with the balance sheet "as of 30 Nov". Only the first month looks right. The balance is signed by the account's normal side, with no Dr/Cr marker.
- Fix: return an opening-balance row (sum before `start_date`) and seed the running total; return the side (Dr/Cr).

## 4. Data exposed to branch-limited users through the API (reviewed)

- `inventory/api/views/master_data.py` `WarehouseViewSet.get_queryset` filters by company only: a branch user gets every branch's warehouses.
- `UnitViewSet` has no company filter and `Unit` has no company field: every tenant sees every unit.
- `partners/api/views.py`: partners are company-scoped only, and `PartnerSerializer.current_balance` sums posted items across all branches, so a branch user can read company-wide customer and supplier balances. (The frontend does not show it.) It also runs one aggregate query per partner.
- Fix: scope warehouses with the branch helper (keep destination warehouses of visible transfers readable); decide whether units are global or per company; hide or scope `current_balance`.

## 5. The API does not say whether the user sees the whole company (reviewed)

- `users/roles.py` `has_company_wide_access`: superuser, `system_admin` / `company_admin` user type, or the roles CompanyAdmin, AccountingManager and Auditor, **even when the user has a branch**. A non-wide user without a branch gets empty lists, and `accounting/api/report_views.py` `report_branch` answers 403 "A branch must be assigned".
- The frontend guesses with `!branch_id`, so an Auditor with a branch is labelled branch-limited, and a branch-less SalesUser sees empty lists labelled "whole company".
- Fix: send an explicit flag (for example `company_wide: true`) in the login response and the profile endpoint, computed with `has_company_wide_access`.

## 6. Ledger rows have no partner id (reviewed)

- `GeneralLedgerRowSerializer` returns only the partner name. The frontend's partner filter keys on the name, so two partners with the same name merge.
- Fix: return `partner_id` (and ideally `account_id`).

## 7. Invoice and movement lists are unbounded (reviewed)

- `/sales/invoices/`, `/purchases/invoices/` and `/inventory/stock-transactions/` return every row ever, with nested items, and have no `select_related` / `prefetch_related`. `date_from` and `date_to` exist on the invoice views.
- The ledger returns every row of the month with no limit.
- Fix: pagination, and prefetch of items and parties. A real period filter on Sales and Purchases (decision 6 in `status-and-next-steps.md`) can already use `date_from` and `date_to`.

## 8. Posting permissions are invisible to the UI (reviewed)

- `roles.py` `ROLE_ACTIONS` allows posting only for CompanyAdmin and the sales or purchase manager roles. A BranchManager or SalesUser gets 403 on post. The login response has no list of permissions, so the UI shows the Post button to everyone.
- Fix: return the user's allowed actions (or roles) with the login and profile responses.

## 9. Smaller items (reviewed)

- `GeneralLedgerRowSerializer` declares `debit`, `credit` and `running_balance` with `max_digits=12` while report amounts use 20. A balance with 12 or more integer digits raises `InvalidOperation` (500). Set `max_digits=20`.
- Stock and balance rows keep pointing at soft-deleted products and warehouses (`StockBalance` is not filtered by `is_deleted`), while the product and warehouse lists hide them. Serve the referenced deleted records, or filter the balances.
- Partners and products with `is_active=False` are still listed (no `is_active` filter), so retired customers stay in filter lists.
- Cancelling an invoice creates a posted IN stock transaction with `reference=REV-<invoice>`. It shows in the Movements tab as a receipt; a clear type or label would help.
- Cancelled invoices are hidden by the frontend on purpose; decision 7 in `status-and-next-steps.md`.

## 10. Landed-cost rounding (fixed)

`PurchaseService.post_invoice` no longer refuses an invoice because two-decimal unit costs do not add up to its total. The items are allocated in a stable order (line total, SKU, quantity, unit price; the largest line takes the remainder), and the difference is booked to 5003 with the description `فرق تقريب تكلفة الشحن والتخليص - فاتورة مشتريات <number>`. An invoice without a difference keeps its two lines (1004 and 2001).

- The message `Purchase landed costs cannot be allocated exactly with two-decimal unit costs.` is gone, and so are `srv.landedCost` (`src/lib/dict.ts`) and its pattern in `src/lib/serverText.ts`.
- New messages from `POST /api/purchases/invoices/{id}/post/` (400), translated as `srv.landed.*`:
  - `Shipping and clearance cannot be negative in total.`
  - `Shipping and clearance cannot be allocated: the invoice lines have no value.` (free goods with shipping or clearance)
  - `Landed-cost rounding difference <amount> exceeds the limit <amount>.` (an internal check; should never be seen)
  - `Account 5003 (Purchase Expenses) is missing or not postable; it receives landed-cost rounding differences.`
