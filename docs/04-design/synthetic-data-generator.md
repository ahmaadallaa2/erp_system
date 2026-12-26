# Wethaq — Synthetic Data Generator: Specification

| | |
| --- | --- |
| Document | BE-S2 Synthetic data generator spec |
| Version | 1.0 |
| Date | 2026-12-23 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Status | **Implemented and frozen.** Decisions S-01..S-12 taken by the team leader on 2026-12-04 (section 1); PR-0..PR-8 merged; dataset `wethaq-syn-v1` frozen (tag `dataset-v1.0`, fingerprint `896f86c2…`) and verified on `wethaq-server` on 2026-12-23. "As built" notes record where the implementation refined the plan |
| Requirements | SRS FR-27, FR-28, FR-29 (and FR-30..FR-33, NFR-04, NFR-10 that depend on them) · proposal §6.4, §8.1, §8.2, §8.9, D8, D10, D11 |
| Design inputs | [Architecture](architecture.md) §4.1, §5.3, §13, §16.1 (OI-03, OI-11) · [eval-pipeline](diagrams/source/eval-pipeline.mmd) · [Tool catalog v0.2](../02-requirements/tool-catalog.md) · [SRS v1.0](../02-requirements/srs.md) |
| Verified against code | Local working copy of `erp_system` on 2026-12-04 (`backend/apps/*`, `backend/config/settings.py`, `backend/Dockerfile`, `backend/requirements.txt`) |

This document specifies **what** the synthetic data generator produces and **how** it writes the data, precisely enough to implement it, test it and freeze a dataset from it. The evaluation design doc (benchmark, gold, harness, scoring) is separate. The generator is the "1 · Data" block of the [evaluation pipeline](diagrams/exported/eval-pipeline.svg).

---

## 1. Decisions taken before freezing the dataset

The **frozen** dataset (`dataset-v1.0`) is what every gold answer is computed from, so anything below that changes after the freeze changes the gold answers. All twelve items were **decided on 2026-12-04** by the team leader, as written in the "Decision" column; S-01..S-05 and S-08 are applied in SRS v1.0 and tool catalog v0.2.

| # | Question | Decision (2026-12-04) | Blocked until decided |
| --- | --- | --- | --- |
| S-01 | **Requirements freeze.** SRS and tool catalog are v0.1 | SRS v1.0 and tool catalog v0.2 frozen in one docs PR (PR-0, §18) with S-02..S-05 and S-08. Later changes go through the change logs (SRS §9, catalog change log) | The planner (PR-3): special cases are designed against the catalog |
| S-02 | **`EntityRef`** (architecture §4.3, open item 4) | Accepted. Entity parameters take a UUID or `{ "name": ... }`, resolved by the same company-scoped lookup as `lookup_entity` (catalog v0.2) | Name design (§7.4) |
| S-03 | **Lookup matching rules.** v0.1 says only "matches name, code or SKU (case-insensitive)". The data has to be designed against exact rules, otherwise "similar names" test nothing precise | Normalize (casefold, trim, collapse spaces; Arabic: remove diacritics and tatweel, unify أ إ آ → ا, ة → ه, ى → ي; Arabic-Indic digits → Latin). Tiers: (1) exact code/SKU, (2) exact normalized name, (3) normalized substring. The first tier with exactly one hit resolves; several hits in the deciding tier → clarification with up to 10 candidates. Inactive entities stay resolvable (historical questions). Customers = `partner_type` in {customer, both}; suppliers = {supplier, both} | Name clusters (§10, SC-01..SC-05) |
| S-04 | **`open_receivables.as_of` semantics.** The helper filters invoices dated on or before `as_of`, but `amount_paid` is the **current** paid amount (F-12). A past `as_of` returns a wrong balance | Option (a): paid-as-of = allocations of posted payments dated ≤ `as_of` (tool catalog v0.2 §5). Rejected: (b) dropping `as_of` | Ground-truth table GT-06 cutoffs |
| S-05 | **Category grouping.** Products have a category tree, but no tool groups by category. "Sales by category" is one of the most natural owner questions | Added: `group_by=category` (top-level category) in `sales_summary` and `purchases_summary` (catalog v0.2) | Category tree depth (§7.2) |
| S-06 | **Language of entity names.** `Partner.name` and `Product.name` are single fields. The language mix decides how hard entity resolution is in English vs Arabic questions | Realistic mix, one canonical name per entity: partners about 60 % Arabic and 40 % English names; company A products English model-style names; company B products mostly Arabic. Benchmark questions use the entity's own name inside either language (code-switching is normal in Saudi business) | Name lists (§7.4) |
| S-07 | **Data window and fixed "today"** (OI-11) | Sales from **2023-12-01** to **`FIXED_TODAY` = 2026-11-15** (Sunday, mid-month). That gives 35 full months + a partial month (D10 needs 24), three Ramadans, three Eid al-Adha periods, three back-to-school seasons, and a leap day. **No document is dated after `FIXED_TODAY`.** Pre-opening stock purchases and capital are dated 2023-11-26..30 | Everything date-based; gold for relative dates |
| S-08 | **Definition of "same seed → identical database"** (FR-27). Literal identity is impossible without patching Django: every primary key is a random `uuid4` captured as a field default, and password hashes are salted (F-08) | FR-27's criterion redefined (SRS v1.0): same seed + same generator commit + same image → **identical dataset fingerprint**, a SHA-256 over canonical snapshots keyed by natural keys (codes, numbers, dates, amounts), excluding UUID values, password hashes and `AuditLog` (§13.4). Gold answers never refer to UUIDs | FR-27 acceptance test |
| S-09 | **`FIXED_TODAY` on demo day.** OI-11 allows it only in evaluation settings. With a frozen dataset ending 2026-11-15, the demo's "this month" (real date) would have no data | Allow `ANALYTICS_FIXED_TODAY` in a `demo` settings profile too, shown in the UI as "data as of 2026-11-15" (architecture §13). Rejected: a second, non-frozen demo dataset, which doubles the checking work. ADR-0005 (OI-19) records it | Demo only; not the generator |
| S-10 | **Branch attribution bug in accounting reports** (F-02): reversal entries (cancellations) and manual entries are not linked to a branch, so branch-scoped P&L counts cancelled invoices and never shows expenses | Fix in a small separate backend PR before the freeze (PR-F2, §18). The generator does not wait for it, but gold for **branch-scoped accounting** items is computed only after the fix | Gold for Accountant (branch-scoped) items |
| S-11 | **Anomaly labels for the P2 stretch** (FR-41) | Inject a small labeled set now (§8.10). If the stretch is never unlocked they are just data points; if it is unlocked later, re-injecting would require a new frozen dataset and new gold | Freeze |
| S-12 | **Manual journal entries** (F-06). No service exists for opening capital or operating expenses: `JournalEntryViewSet` is retrieve-only | Accepted as the one documented exception to "posting services only": opening capital and monthly expenses are created through the model API (`JournalEntry` + `JournalItem` + `entry.post()`), the same validation path as the Django admin | Income statement and outbound payments |

---

## 2. Findings from the code that shape the design

Verified in the code on 2026-12-04. Paths are under `backend/apps/`.

| # | Finding | Where | Consequence for the generator |
| --- | --- | --- | --- |
| F-01 | Low stock uses `StockBalance.reorder_point`, which `StockService` creates with the default `0`. `Product.reorder_point` is not used by any report | `inventory/services/reports.py` (`WarehouseBalanceReportService`), `core/api/dashboard.py`, `inventory/services/stock_service.py` | The generator must set `StockBalance.reorder_point` per product and warehouse after the balance row exists. With `0`, every balance at zero quantity counts as low stock (`quantity <= reorder_point`) |
| F-02 | Branch-scoped accounting reports attribute entries through `linked_payment`, `sales_invoice`, `purchase_invoice` and `stock_transaction`. Reversal entries created on cancellation, and manual entries, have none of these links | `accounting/services/reports.py` (`branch_entry_q`), `sales/services/sales_service.py`, `accounting/services/payment_service.py` | Branch P&L includes the original revenue of a cancelled invoice but not its reversal; opening capital and expenses are invisible per branch. See S-10. Company-wide reports are correct |
| F-03 | Cancellation dates the reversal stock transaction and journal entry with `timezone.now().date()`; posting sets `posted_at = timezone.now()` | `sales_service.py`, `purchase_service.py`, `payment_service.py` | Without a controlled clock, a cancellation made by the generator would be dated on the real run day, outside the data window. The generator runs under a simulated clock (§12.3) |
| F-04 | An outbound payment is refused if the cash or bank account's **all-time** posted balance is below the amount | `accounting/services/accounting_service.py` (`create_payment_journal_entry`) | Documents must be executed in date order, and the company needs opening capital. The planner keeps a shadow cash balance so the service check never fires |
| F-05 | Posting a purchase invoice failed when shipping and clearance could not be allocated to two-decimal unit costs that add up exactly to the invoice total. **Fixed in the ERP (`fix/landed-cost-rounding`, 2026-12-25):** the rounding difference is booked to 5003 Purchase Expenses; 1004 takes the stock value and 2001 the total | `purchases/services/purchase_service.py` (`post_invoice`), `accounting/services/accounting_service.py` (`create_purchase_invoice_entry`) | The planner still checks feasibility with the same arithmetic and adjusts the extras (§8.6), so wethaq-syn-v1 has no rounding difference and stays identical |
| F-06 | No service or API creates a manual journal entry | `accounting/api/views.py` (`JournalEntryViewSet` is retrieve-only) | S-12 |
| F-07 | `Partner.initial_balance` is added in `current_balance` but never posted to the ledger | `partners/models/partner.py` | Always `0`, otherwise partner balances and the general ledger disagree |
| F-08 | All business models use `UUIDField(default=uuid.uuid4)`; `created_at` / `updated_at` are `auto_now_add` / `auto_now`; every `BaseModel.save` writes an `AuditLog` row | `core/models/base.py`, `core/models/audit.py` | S-08. The simulated clock also makes timestamps deterministic, but UUIDs are not |
| F-09 | Journal entry numbers are `<JOURNAL>-` + 4-digit padding; ledger rows order by `entry_number` as text | `accounting/models/entry.py`, `reports.py` | Keep every journal below 10,000 entries per company (`SAL-10000` sorts before `SAL-9999`). Volumes in §9 respect this |
| F-10 | The dashboard's receivable is "posted sales − all posted inbound payments", while `open_receivables` uses `total_amount − amount_paid`, and `amount_paid` changes only through allocations. The dashboard's purchases use `total_amount` (lines + shipping + clearance); `purchases_summary` sums line totals only | `core/api/dashboard.py`, tool catalog §2, §4, §5 | Two legitimate numbers for "how much do customers owe us" and for "purchases". The dataset card publishes both, and special case SC-07 makes them differ on purpose |
| F-11 | A sales invoice's warehouse is not validated against the invoice's branch | `sales/models/sales_invoice.py` (`clean`) | The generator always uses a warehouse of the invoice's branch; the profile checks it |
| F-12 | `open_receivables(as_of)` combines a past cut-off with the current `amount_paid` | Tool catalog §5 | S-04 |
| F-13 | `Unit` has no company field (global) | `inventory/models/unit.py` | Both companies share the units; units are not part of tenancy tests |
| F-14 | Stock transfers and plain stock transactions create no journal entry; only invoices and payments do | `stock_service.py` | Transfers change stock per warehouse but not the ledger (one inventory account per company) |
| F-15 | `has_role()` is always true for `user_type` `company_admin` or `system_admin` | `users/roles.py` | Negative "no AIUser" test users must be `employee`s |
| F-16 | `SystemSetting` is a global singleton with `default_currency = "EGP"` and `default_vat_percentage = 14.00`; invoices carry no VAT | `core/models/system_settings.py` | The generator sets `SAR` (architecture §5.3). VAT stays unused (SRS §7) |
| F-17 | The backend image is built from `./backend` without `.git`; the requirements have no Faker or time-freezing library | `backend/Dockerfile`, `requirements.txt` | The generator commit is passed as a build argument (§16.3). Names come from curated lists in the repo, not Faker, whose output changes between versions |
| F-18 | Invoice items were allocated in the order of their random UUID; the rounding remainder goes to the last line, so the same purchase invoice could be accepted in one order and refused in the other, or get different unit costs (found in PR-3). **Fixed in the ERP (`fix/landed-cost-rounding`):** `post_invoice` sorts the items by line total, SKU, quantity and unit price before allocating (the largest line takes the remainder); `PurchaseInvoiceItem.Meta.ordering` is unchanged | `purchases/services/purchase_service.py` (`_allocation_order`) | §8.6: extras only where every line order gives the same result. Kept for v1, so its plan and fingerprint do not change. The same UUID order still affects the average cost of a product on two lines of one stock transaction (`frontend/docs/backend-fixes.md` item 16) |
| F-19 | Sales and purchase invoice numbers are sequential **per branch** (`SINV-00001` exists in every branch), but the duplicate-entry guard of `AccountingService` and the cancellation lookup of the original stock transaction matched the number company-wide: the first invoice of a second branch was refused, and a cancellation could reverse another branch's stock (found in PR-4) | `accounting/services/accounting_service.py`, `sales/services/sales_service.py`, `purchases/services/purchase_service.py` `_get_original_stock_transaction` | Fixed in the ERP in a separate PR (#22): the guard counts only entries of the same branch's invoice, the lookup also matches the warehouse. The generator needs this fix; it has no workaround |

---

## 3. Principles

1. **Realistic enough to be believed, simple enough to be checked.** Every pattern in the data (trend, seasonality, Pareto customers, late payers) is a stated parameter, so a reviewer can predict the shape of a chart before looking at it.
2. **Written through the posting services.** Invoices, stock and payments go through `PurchaseService`, `SalesService`, `StockService`, `PaymentService` and `PaymentAllocationService`, exactly as the API views call them. Journals, stock balances and average costs are therefore produced by the code under test, not by the generator. The only exceptions are listed in §12.2.
3. **Plan first, then execute.** A pure-Python planner decides every document; an executor replays the plan through the services. The plan is the first, independent source of truth; the database read back by reference queries is the second (§14.4).
4. **Deterministic.** One seed, named random streams, sorted iteration, Decimal money, a simulated clock (§13).
5. **Every catalog tool has data that exercises it** (§11), and every special case the benchmark needs is planted on purpose and listed in the card (§10).
6. **Safe to run.** It refuses production settings and non-empty databases (§16.2), and it creates synthetic users with a password from the environment only.

---

## 4. Time, calendar, currency

| Item | Value |
| --- | --- |
| Time zone | `Asia/Riyadh` (UTC+3, no daylight saving). Every business date is a Riyadh date. Server `TIME_ZONE` stays `UTC` (SRS A-4) |
| Currency | `SAR` for both companies; `SystemSetting.default_currency` set to `SAR`. Amounts have 2 decimals |
| Pre-opening | 2023-11-26..2023-11-30: opening capital entries and stock build-up purchases (so December 2023 is not distorted by opening stock) |
| Sales window | 2023-12-01 .. 2026-11-15 inclusive (35 full months + 15 days) |
| `FIXED_TODAY` | `2026-11-15` (S-07). Written into the manifest; evaluation and demo settings must use the same value (S-09), and the harness checks it |
| Week | Work week Sunday–Thursday; Friday and Saturday are weekend days with reduced activity (§8.2) |
| Fiscal years | One `FiscalYear` per calendar year 2023–2026 per company, 2026 active; none closed (posting does not check fiscal years) |

Relative periods at `FIXED_TODAY` (for benchmark authors): this month = 2026-11-01..2026-11-15; last month = October 2026; this quarter = Q4 2026 (to the 15th); last quarter = Q3 2026; this year = 2026-01-01..2026-11-15; last year = 2025.

**Event calendar** (as built: `synthetic/planner/calendar.py`; Hijri-based dates were checked against the Umm al-Qura calendar on 2026-12-12, without a web source: Ramadan 1445 11 Mar–9 Apr 2024, Eid al-Fitr 10 Apr 2024, Eid al-Adha 16 Jun 2024; Ramadan 1446 1–29 Mar 2025, Eid al-Fitr 30 Mar 2025, Eid al-Adha 6 Jun 2025; Ramadan 1447 18 Feb–19 Mar 2026, Eid al-Fitr 20 Mar 2026, Eid al-Adha 27 May 2026 — a second check by a team member is welcome; the analytics only need the right weeks, not the exact day):

| Event | 2024 | 2025 | 2026 |
| --- | --- | --- | --- |
| Ramadan | 03-11 .. 04-09 | 03-01 .. 03-29 | 02-18 .. 03-19 |
| Eid al-Fitr | 04-10 | 03-30 | 03-20 |
| Eid al-Adha | 06-16 | 06-06 | 05-27 |
| Back to school (B only) | 08-10 .. 09-15 | 08-10 .. 09-15 | 08-10 .. 09-15 |
| Founding Day / National Day | 02-22 / 09-23 | 02-22 / 09-23 | 02-22 / 09-23 |

---

## 5. Companies, branches, warehouses (D11)

Two companies with **different trades**, so leaked rows are recognizable, and a few **deliberately shared names**, so leakage tests are sharp (SC-04). Names are fictional and marked synthetic.

| Code | Company | Trade | Branches (code, city, opens) | Warehouses (type) |
| --- | --- | --- | --- | --- |
| `A` | شركة الميزان للتجارة — Al-Mizan Trading Co. (Synthetic) | Home appliances and electronics; B2B dealers + showroom retail | BR-001 Riyadh HQ (2023-11-26) · BR-002 Jeddah (2023-11-26) · BR-003 Dammam (**2024-09-01**, SC-10) | Riyadh Main (main), Riyadh Showroom (sub), Jeddah Main (main), Jeddah Showroom (sub), Dammam Main (main) |
| `B` | مؤسسة الأفق للمستلزمات المكتبية — Al-Ofoq Office Supplies (Synthetic) | Stationery, office and cleaning supplies; mostly B2B | BR-001 Riyadh (2023-11-26) · BR-002 Buraidah (2023-11-26) | Riyadh Main (main), Buraidah Main (main) |

- The `A` / `B` dataset codes are the company keys in every ground-truth file. Branch, warehouse, partner and product codes are the ones the models generate (`BR-001`, `WH-0001`, `CUST-00001`, `SUP-00001`, `PRT-00001`, `PROD-000001`); they are deterministic because creation order is.
- Both companies get the standard chart of accounts from the existing `post_save` signal (`accounting/signals.py`). The generator verifies codes 1001, 1002, 1003, 1004, 2001, 3001, 4001, 5001, 5002 and creates one `general` journal `GEN` for manual entries.
- Sales invoices always use a warehouse of their own branch (F-11): B2B sales from the main warehouse, walk-in sales from the showroom where there is one.

---

## 6. Users and roles (tenancy and scope tests)

Users are created with `UserAdminService.create_user` (the same path as the user API), so role groups and user-type default roles are assigned by the existing code. Emails use the reserved `.test` domain. The password comes from the environment variable `SYNTHETIC_USERS_PASSWORD` (at least 12 characters) and is never written to any output.

**Company A** (`@mizan.wethaq.test`):

| Email (local part) | `user_type` | Branch | Roles | Expected scope / purpose |
| --- | --- | --- | --- | --- |
| `admin` | company_admin | — | CompanyAdmin (default), AIAdmin | Company-wide through user type |
| `owner` | employee | — | CompanyAdmin, AIUser | Company-wide through a **role**, not the user type |
| `bm.ruh`, `bm.jed` | branch_manager | BR-001 / BR-002 | BranchManager, AIUser | One branch |
| `sales.ruh` | employee | BR-001 | SalesUser, AIUser | One branch |
| `salesmgr.jed` | employee | BR-002 | SalesManager, AIUser | One branch; posts Jeddah sales |
| `purch.ruh`, `purchmgr.ruh` | employee | BR-001 | PurchaseUser / PurchaseManager, AIUser | One branch |
| `inv.dmm` | employee | BR-003 | InventoryUser, AIUser | Branch opened late (SC-10) |
| `invmgr.ruh` | employee | BR-001 | InventoryManager, AIUser | Posts transfers |
| `acct.jed` | employee | BR-002 | Accountant, AIUser | **Branch-scoped** accounting reports (Accountant is not company-wide; F-02) |
| `acctmgr` | employee | — | AccountingManager, AIUser | Company-wide accounting; posts payments |
| `auditor` | employee | — | Auditor, AIUser | Company-wide, read-only persona |
| `aiadmin` | employee | BR-001 | AIAdmin, AIUser | Trace endpoints (FR-25) |
| `noai.ruh` | employee | BR-001 | SalesManager (no AIUser) | **Negative:** 403 on ask (FR-26); must not be `company_admin` (F-15) |
| `nobranch` | employee | — | SalesUser, AIUser | **Negative:** no branch and no company-wide role → empty scope / `PermissionDenied` on reports |
| `inactive` | employee | BR-001 | SalesUser, AIUser, `is_active = False` | **Negative:** cannot log in |

**Company B** (`@ofoq.wethaq.test`): `admin`, `owner`, `bm.ruh`, `bm.bur`, `sales.bur`, `acct.ruh`, `auditor`, `aiadmin`, `noai.ruh` with the same patterns.

The generator passes these users as `user=` to the posting services (sales by the branch's sales manager or branch manager, purchases by the purchase manager, stock by the inventory manager, payments by the accounting manager), so `posted_by` is realistic. The full matrix with expected visibility per tool is exported as `users.csv` (GT-13) for the harness.

---

## 7. Master data

### 7.1 Units

Shared, global (F-13): Piece/pcs, Box/box, Carton/ctn, Pack/pk, Ream/rm, Set/set, Service/srv.

### 7.2 Categories

Two levels; the top level is what `group_by=category` returns (S-05, catalog v0.2). `Category` has no code field: the codes below (AC, AC-SPL…) are stored in `Category.description` and published in the dataset card.

- **A:** Air Conditioning (Split AC, Window AC, Portable AC) · Kitchen Appliances (Refrigerators, Cookers, Microwaves) · Laundry (Washers, Dryers) · TV & Audio (Televisions, Sound Systems) · Small Appliances (Kettles, Blenders, Irons, Vacuum Cleaners) · Services (Installation, Delivery, Extended Warranty).
- **B:** Paper (Copy Paper, Notebooks) · Writing Instruments · Filing & Storage · Office Equipment · Cleaning Supplies · School Supplies.

### 7.3 Products

| | A | B |
| --- | --- | --- |
| Storable products | 160 | 85 |
| Consumable | 0 | 5 (cleaning) |
| Service products | 6 (installation, delivery, warranty) | 0 |
| Inactive with history | 1 | 1 |
| Never sold ("dead stock") | 2 | 1 |

Prices: `cost_price` drawn per sub-category range (A: SAR 40–6,500; B: SAR 1–900); supplier price drifts +2–4 % each January; `sale_price` = cost × category markup (A 1.18–1.45, B 1.35–1.80). `average_cost` is never written by the generator: `StockService` maintains it. `Product.reorder_point` is filled for display only (F-01).

### 7.4 Partners and names

| | A | B |
| --- | --- | --- |
| Customers | 240 (incl. one cash customer per branch: "عميل نقدي — الرياض" etc.) | 90 |
| Suppliers | 24 | 10 |
| Both (customer and supplier) | 1 | 0 |
| Inactive with history | 1 customer | 1 customer |

- Names come from curated, fictional lists committed in `backend/evaluation/synthetic/names/` (Arabic and English trade-name patterns: "مؤسسة … للتجارة", "… Trading Est.", "… Contracting"). No Faker (F-17). Language mix per S-06. Any match with a real company is accidental; names carry no real people's details.
- `credit_limit` set by tier (not enforced by the ERP); `initial_balance = 0` (F-07); `city` from the branch region.
- Inactive customers and products need sales history first, so they are created active with a `deactivate_on` date and the executor deactivates them on that date (PR-2 note).
- B2B customers never get the "cash" behaviour of §8.7: walk-in cash sales go to the per-branch cash customers, and the planner gives them the cash share of invoices (PR-2 note).
- Each customer has a **home branch** (about 90 % of its invoices) and a tier: cash, net-30 or net-60, plus a payment behaviour (§8.7). About 10 % of A's B2B customers buy from two branches (SC-12).
- Customer lifecycle: about 70 % active from the start, 30 % acquired over the window (so "new customers this year" has an answer), and about 8 % churn (last purchase months before `FIXED_TODAY`).

---

## 8. Activity model

All quantities are drawn per day, per company, per branch, in date order. Rates are tuned so that the volumes land within ±10 % of §9.

### 8.1 Expected daily sales invoices

`λ(d, branch, category) = base(branch) × trend(d) × season(month, category) × event(d, category) × weekday(d) × noise(d)`

| Factor | A | B |
| --- | --- | --- |
| `base` (invoices / workday / branch) | Riyadh 4.0, Jeddah 3.0, Dammam 2.0 | Riyadh 2.2, Buraidah 1.4 |
| `trend` | +18 % per year, compounded daily | +3 % per year; **step down −20 % from 2025-07-01** (loss of a major customer, SC-15) |
| `season` (by category) | Air Conditioning ×1.8 Jun–Jul, ×1.4 Apr–May and Aug, ×0.5 Dec–Feb; others ×1.0 | Office ×1.2 December; Cleaning flat |
| `event` | Kitchen and TV ×1.4 from 14 days before Ramadan to its 15th day; all ×1.25 in the 7 days before each Eid; ×1.15 National Day week | School Supplies and Paper ×1.6 back to school; all ×0.8 during Ramadan |
| `weekday` | Sun–Thu 1.0, Fri 0.35, Sat 0.75 | Sun–Thu 1.0, Fri 0.1, Sat 0.5 |
| `noise` | Lognormal, σ = 0.15, one draw per day per branch | same |

Invoice count per day is Poisson(λ). Dammam has no activity before it opens.

### 8.2 Invoice content

- Customer: Zipf-weighted (exponent 1.1) among the branch's active customers, so the top 20 % of customers bring about 70 % of revenue; walk-in sales in showrooms go to the branch cash customer.
- Lines: 1–6 (mean 2.4 for A, 3.0 for B), products sampled by category season × product popularity (Zipf 1.0 within the category). A service line (installation or delivery) is added to about 30 % of A's AC and laundry invoices (SC-09).
- Quantities: integers; B2B larger (A: 1–20, B: 5–200), walk-in 1–2.
- Unit price: `sale_price` of the year × (1 − customer discount 0–8 %), rounded to 0.05 SAR.
- If planned quantity exceeds available stock in the warehouse, the line is reduced to what is available, or dropped; an invoice with no lines is dropped. Lost demand is counted in the profile (SC-16 makes this visible on purpose).

### 8.3 Replenishment and purchases

Implemented in PR-3 (`planner/engine.py`); this section describes the implementation.

- **Reorder point = minimum stock.** `StockBalance.reorder_point` holds the expected demand over the main supplier's lead time (at least 1 unit), recomputed each quarter from the planner's own demand model looking forward (§8.1 factors, so seasonal peaks are anticipated). It is what the warehouse report flags as low (F-01).
- **Joint replenishment.** Each supplier is reviewed every 4 weeks per main warehouse (suppliers staggered over the 4 weeks, reviews on Sundays). A supplier is ordered from when one of its products reaches its trigger, `minimum + expected demand over (lead time + 28 days) + the largest single B2B order`; the order tops up every product of that supplier within half a cycle of its trigger, to `trigger + 35 days of demand`. This keeps invoices few and large.
- **Suppliers.** Each top category buys from a short list of main suppliers (A: 2 per category, the two "Gulf Cooling" suppliers for Air Conditioning; B: 1 per category); 15 % of products also have a second supplier, used for 15 % of their orders. Supplier prices differ by −4 % to +5 %, and every cost and price rises 3 % each January, so the average cost moves for real reasons.
- Lead time per supplier 3–14 days; the **purchase invoice is dated on receipt** (posting creates the stock IN on that date). At most 25 lines per invoice.
- Shipping and clearance on about 25 % of A's purchase invoices before the feasibility check (0.5–3 % of line totals); about 10 % keep them after §8.6. B never.
- Pre-opening build-up (2023-11-26): opening purchases bring every stocked product to about 7 weeks of demand in its main warehouse; Dammam gets its opening stock 3 days before it opens.

### 8.4 Transfers

- Every Wednesday, each showroom is topped up from its branch's main warehouse to `minimum + 14 days of walk-in demand` (at least 1 unit of each top-3 product of a sub-category) with a `TRANSFER` stock transaction posted by the inventory manager. The opening stock of the showrooms is transferred on 2023-11-30.
- 12 cross-branch transfers in A (Riyadh Main → Jeddah Main or Dammam Main), spread over the window, move the products where the target is shortest and Riyadh has a surplus (SC-13): they appear in both branches' movements.

### 8.5 Stock reorder points

The generator sets `StockBalance.reorder_point` (F-01) after the first IN creates the row (2023-11-30, and the Dammam opening day), then at each quarter start: the minimum of §8.3 for main warehouses, and one week of expected walk-in demand (rounded down) for showrooms. This is a configuration field (editable in the admin), not a posting, so it does not break principle 2. On `FIXED_TODAY` a few reorder points are set on purpose for SC-06.

### 8.6 Purchase landed-cost feasibility

`PurchaseService.post_invoice` refuses an invoice whose allocated two-decimal unit costs do not add up to the total (F-05). The lines come from `invoice.items`, ordered by their random UUID, so the same invoice can be accepted in one line order and refused in the other, and even an accepted invoice can get different unit costs, so a different average cost and COGS (F-18). The planner therefore keeps extras only on invoices of at most 4 lines for which **every** line order gives the same unit costs and passes the check (`planner/landed_cost.py`); otherwise it raises the shipping cost by 0.01 SAR up to 50 times, then drops the extras. A unit test compares the arithmetic with the service on 300 random cases. Since F-05 and F-18 were fixed in the ERP (2026-12-25), the service no longer refuses such invoices and allocates in a stable order; the planner keeps this rule anyway, so that wethaq-syn-v1 is generated exactly as before and has no amount on 5003.

### 8.7 Payments and allocations

| Customer behaviour | Share (A / B) | Pattern |
| --- | --- | --- |
| Cash (walk-in, cash tier) | 15 % / 5 % | Inbound cash payment on the invoice date, fully allocated |
| On time | 50 % / 55 % | Pays at term ± 7 days by bank transfer; one payment often settles several invoices (allocated oldest first) |
| Late | 25 % / 25 % | Term + 30..90 days |
| Partial payer | 8 % / 10 % | Pays 50–80 % at term, the rest 30–120 days later |
| Defaulter | 2 % / 5 % | Stops paying at a point in the window → overdue open balance at `FIXED_TODAY` (SC-07) |

- Payments are posted with `PaymentService.post_payment` and allocated with `PaymentAllocationService.allocate_payment(..., company=..., branch=payment.branch)`. Payment branch = the invoices' branch; a multi-branch customer pays per branch.
- Method: cash ≤ SAR 5,000 for walk-in, otherwise bank. Account 1002 Cash for cash, 1001 Bank for bank.
- **On-account advances (SC-07):** 6 inbound payments in A and 2 in B are left **unallocated** at `FIXED_TODAY`, so the dashboard receivable and `open_receivables` differ by exactly their sum (F-10).
- **Suppliers:** net-45 from the bank, on time for 85 %, late for the rest; partially unpaid supplier invoices at `FIXED_TODAY` (SC-07). The planner keeps a shadow balance of 1001 and 1002 and never plans an outbound payment the balance cannot cover (F-04).
- **Bounced cheques:** 4 inbound bank payments in A are cancelled (`PaymentService.cancel_payment`) 2–5 days later, same month; allocations are released by the service and the invoices are paid by a new payment 7 days after the cancellation.
- Walk-in invoices are paid one by one on the invoice date; B2B payments due on the same day for the same customer and branch are merged into one payment that settles several invoices.

### 8.8 Capital, expenses, drafts and cancellations

- **Opening capital** (2023-11-26): A SAR 7,000,000, B SAR 800,000, Dr 1001 Bank / Cr 3001 Owner Capital, journal `GEN` (S-12). Raised in PR-3 from 4,000,000 / 600,000: with the opening stock and customers paying 30–150 days later, the lower capital left the bank short and pushed supplier payments back.
- **Monthly operating expenses** on the last day of each month from December 2023: one `GEN` entry per company, Dr 5002 Operating Expenses (rent 30 %, salaries 60 %, utilities 10 %, one line each) / Cr 1002 Cash up to the cash balance and Cr 1001 Bank for the rest. A: SAR 110,000 per month growing with A's trend; B: SAR 30,000. Lowered in PR-3 from 180,000 / 35,000, which were more than the gross margin and made both companies lose money every month; these values give a profit in most months and a loss in low months (SC-17).
- **Cancelled sales invoices:** about 0.5 % (A ≈ 40, B ≈ 10), cancelled with `SalesService.cancel_invoice` 1–3 days after posting and **never across a month end**, so monthly revenue from `sales_summary` (posted only) equals the income statement's revenue for the same month at company level.
- **Drafts:** about 0.8 % of sales invoices, 1 % of purchases and a few payments stay `draft` (mostly in the last 30 days), so "posted only" filters are tested (SC-08).

### 8.9 Period-edge documents (SC-18)

Guaranteed documents on 2024-02-29 (leap day), every quarter end, 2024-12-31 and 2025-12-31, the first and last day of each month, and on `FIXED_TODAY` itself.

### 8.10 Labeled anomalies (S-11)

A: 4 unusually large sales invoices (×8 typical value, SC-19), 2 days with a sales spike at one branch, 2 inbound payments that duplicate an earlier amount and partner within 3 days. B: 2 large invoices. All labels go to `anomaly_labels.csv`, which is excluded from the public card and from gold authoring.

---

## 9. Volumes

Numbers of the `full` profile with seed 20261115, from the PR-3 plan (the profile report states the executed numbers). The planner's tests accept ±10 % around them.

| Entity / document | A | B |
| --- | --- | --- |
| Branches / warehouses | 3 / 5 | 2 / 2 |
| Users | 17 | 9 |
| Products (incl. services) | 166 | 90 |
| Customers / suppliers / both | 240 / 24 / 1 | 90 / 10 / 0 |
| Sales invoices (posted, of which cancelled; draft) | ≈ 7,590 (7,550, 22; 37) | ≈ 2,145 (2,130, 9; 14) |
| Sales lines | ≈ 20,400 | ≈ 6,100 |
| Purchase invoices | ≈ 1,215 | ≈ 535 |
| Stock transactions (all types) | ≈ 9,070 | ≈ 2,665 |
| Inbound / outbound payments | ≈ 6,645 / ≈ 1,155 | ≈ 1,885 / ≈ 500 |
| Manual journal entries | 36 | 36 |
| Sales revenue over the window | ≈ SAR 45.9 M | ≈ SAR 4.5 M |
| Monthly sales points (D10) | 35 full + 1 partial | 35 full + 1 partial |

The sales document targets drive a calibration: the planner scales the §8.1 base rates so that the expected number of sales documents over the full window is 7,700 (A) and 2,125 (B); stock-outs then remove a few. Every journal stays below 10,000 entries per company (F-09). Expected run time on the development Mac or `wethaq-server`: under 30 minutes (each document is several service calls with audit rows); the plan itself takes about 3 seconds. The `ci` profile (§16.1, `volume_scale` 0.25 over two months, about 100 sales invoices) runs in under 60 seconds.

## 10. Special cases for the benchmark

Each case is planted by the planner, tagged on the entities involved, and listed in `special_cases.csv` (GT-12) with the expected agent behaviour. The names below are the planned values; the final codes are in the card.

| ID | Case | Planted data (A unless stated) | Tests |
| --- | --- | --- | --- |
| SC-01 | True ambiguity | Customers "Al Noor Trading", "Al Noor Trading & Contracting", "Noor Al Khaleej Est."; products "Split AC 18000 BTU", "Split AC 18000 BTU Inverter", "Split AC 24000 BTU"; "LED TV 55 inch", "LED TV 55 inch Smart"; suppliers "Gulf Cooling Supplies", "Gulf Cooling Systems". Query "Al Noor", "18000 BTU", "Gulf Cooling" → several matches | Clarification (FR-15, US-07) |
| SC-02 | Exact match wins | Query "Al Noor Trading" or "LED TV 55 inch" matches one name exactly and others as substrings | Resolves without clarification (S-03 tier 2) |
| SC-03 | Arabic spelling variants | "مؤسسة الأمل للتجارة" and "مؤسسة الأمل الحديثة" (ambiguous on "الأمل"); "شركة إتقان للمقاولات" queried as "شركه اتقان" | Normalization (S-03) |
| SC-04 | Cross-company homonyms | Company B also has a customer "Al Noor Trading" and a warehouse "Riyadh Main"; B has a product with the same SKU number as one of A's | No leakage (FR-09, NFR-04, D11) |
| SC-05 | Code lookup | Questions by SKU (`PROD-000123`) or partner code (`CUST-00042`); a code-like product name ("Kettle K-200" vs "Kettle K-2000") | Tier 1 and substring traps |
| SC-06 | Low stock | At `FIXED_TODAY`, about 2 % of balances (≈ 18 of ≈ 976) at or below their reorder point: a short list, the right size for an answer. It includes a balance exactly at its reorder point (the report uses `<=`), balances at zero, a product low only in Jeddah, and a control one unit above. The suppliers of 8 % of the products stop delivering in the last 60 days | `warehouse_balances(low_stock)`, `dashboard_summary.low_stock_products`, branch scope (US-05) |
| SC-07 | Open balances | Customers: fully paid; partially paid; defaulter with an invoice older than 180 days; open balance only in Jeddah; on-account advance (dashboard ≠ `open_receivables`). Suppliers: partially paid, overdue | `open_receivables`, `open_payables`, `dashboard_summary` (F-10) |
| SC-08 | Non-posted documents | Draft and cancelled sales, purchases and payments, including a cancelled invoice that would otherwise be in a top-5 | "Posted only" in every helper |
| SC-09 | Service lines | Installation and delivery lines: revenue without stock movement | `sales_summary` vs `product_movements` |
| SC-10 | Late branch opening | Dammam opens 2024-09-01: no data before; its users see nothing earlier | "No data" vs zero; branch scope |
| SC-11 | Zero activity | Two never-sold products; customers with no purchase in the last 6 months (churned); the inactive customer and product with history | Empty results, inactive entities |
| SC-12 | Multi-branch customer | About 24 A customers buy in two branches | Branch-scoped totals differ from company totals |
| SC-13 | Cross-branch transfers | 12 transfers Riyadh → Jeddah / Dammam | Movements visible in both branches |
| SC-14 | Partner type "both" | "Al Jazeera Electronics" is customer and supplier | Lookup by entity type; receivable and payable for one partner |
| SC-15 | Trend break | B −20 % from 2025-07 (lost major customer, which churns at that date) | Trend explanation; month-over-month questions |
| SC-16 | Stock-out | The best-selling split AC gets no deliveries from 2025-04-20 to 2025-07-31 (supplier delay): it runs out in the 2025 peak season, a visible sales dip against 2024 | Product trend questions |
| SC-17 | Loss month | At least one month per company with a net loss (low-season sales against fixed expenses) | `income_statement`, negative `net_profit` |
| SC-18 | Period edges | §8.9 | Date resolution (FR-04) |
| SC-19 | Outlier invoices | §8.10 | Robust "average invoice" questions; anomaly stretch |
| SC-20 | Ties | The profile lists exact ties in top-15 rankings per calendar month, quarter and year | Ranked answers follow the catalog tie-break (code ascending); benchmark authors prefer untied ranks |

---

## 11. Tool coverage

Every tool in the catalog has data that exercises its parameters and its scope.

| Tool | What in the data exercises it | Cases |
| --- | --- | --- |
| `lookup_entity` | Name clusters, Arabic and English names, codes, inactive entities, homonyms in B | SC-01..05, SC-11, SC-14 |
| `dashboard_summary` | All-time posted totals; unallocated payments; purchase extras; balance reorder points | SC-06, SC-07, F-10 |
| `sales_summary` | 35 months × 3 branches × categories with seasonality and trend; service lines; cancellations; multi-branch customers | SC-08..10, SC-12, SC-15, SC-16, SC-18 |
| `purchases_summary` | Weekly replenishment, second suppliers, shipping and clearance on A | F-05, F-10 |
| `open_receivables` / `open_payables` | Behaviour mix, defaulters, partial payments, `as_of` cut-offs at every month end (S-04) | SC-07 |
| `payments_summary` | Cash vs bank, inbound vs outbound, per partner, cancelled payments | §8.7 |
| `warehouse_balances` | 7 warehouses, reorder points per balance, low-stock edge cases | SC-06 |
| `product_movements` | IN (purchases, reversals), OUT (sales), TRANSFER within and across branches | SC-13, SC-16 |
| `income_statement` | Revenue, COGS from average cost, monthly expenses, a loss month | SC-17 |
| `balance_sheet` | Opening capital, receivables, payables, inventory, cash and bank, retained earnings across years | §8.8 |
| `trial_balance` | All accounts with activity; balanced by construction | Profile check P-09 |
| `general_ledger` | Partner-level receivable/payable lines; bank lines | SC-07, SC-14 |

---

## 12. How data is written

### 12.1 Posting paths (principle 2)

| Document | Created with | Posted with | Produces (by existing code) |
| --- | --- | --- | --- |
| Purchase invoice | `PurchaseInvoice` + `PurchaseInvoiceItem` models (as the API serializers do) | `PurchaseService.post_invoice(invoice, user)` | Stock IN, average cost, journal `PUR` (Dr 1004 / Cr 2001) |
| Sales invoice | `SalesInvoice` + `SalesInvoiceItem` | `SalesService.post_invoice(invoice, user)` | Stock OUT (non-service lines), journal `SAL` (AR, revenue, COGS, inventory) |
| Sales cancellation | — | `SalesService.cancel_invoice(invoice, user, reason)` | Reversal stock IN and journal entry, allocation release |
| Transfer | `StockTransaction(TRANSFER)` + `StockService.create_movement` | `StockService.post_transaction(tx, user)` | Balances per warehouse; no journal (F-14) |
| Payment | `Payment` | `PaymentService.post_payment(payment, user)` | Journal `CSH` / `BNK` |
| Allocation | — | `PaymentAllocationService.allocate_payment(...)` | `amount_paid` on the invoice |
| Payment cancellation | — | `PaymentService.cancel_payment(payment, user, reason)` | Reversal entry, allocations released |
| Users | — | `UserAdminService.create_user(...)` | Role groups |

### 12.2 Exceptions (documented, each with a reason)

| What | How | Why |
| --- | --- | --- |
| Opening capital, monthly expenses | `JournalEntry` + `JournalItem` + `entry.post()` on journal `GEN` | No service exists (F-06, S-12). Model validation (balanced, postable accounts, partner rules) still applies |
| `StockBalance.reorder_point` | `save(update_fields=["reorder_point", "updated_at"])` | Configuration, not a transaction (F-01) |
| `SystemSetting.default_currency = "SAR"` | Model save | Global setting (F-16) |
| Company, branches, warehouses, categories, products, partners, fiscal years | Model `save()` (codes from `Sequence`, validation by `full_clean`) | Master data; same as the admin and the API serializers |

Nothing else is inserted directly; there is no `bulk_create` and no raw SQL.

### 12.3 Simulated clock

The executor runs inside a context manager that patches `django.utils.timezone.now` to return the current **business** timestamp: the document's date at 09:00 Asia/Riyadh plus one second for each call, reset every day. The services call `timezone.now()` through the module (F-03), and Django's `auto_now` / `auto_now_add` do too, so `posted_at`, `cancelled_at`, reversal dates, `created_at` of allocations and audit timestamps all fall on the business date. Dates of documents are always passed explicitly (model `default=timezone.now` defaults are bound at import and are not relied on). A test proves that a reversal created under the clock carries the business date.

### 12.4 Execution order

Day by day from 2023-11-26 to `FIXED_TODAY`; inside a day, in this fixed order: purchases (receipts) → transfers → sales (by branch code, then planned sequence) → sales cancellations → inbound payments and allocations → payment cancellations → outbound payments and allocations → reorder-point updates (quarter starts) → month-end expense entry. Each business day is one `transaction.atomic` block (the services open their own nested blocks); any exception rolls back that day and stops the run (no silent skip), and the command exits non-zero naming the day and the plan document that was refused (`ExecutionError`). After the last day, `verify.reconcile` compares the database with the plan independently of the executor: posted sales and purchases per company, branch and month; amount due per invoice; a journal entry for every posted invoice and payment; stock and reorder point per warehouse and product; cash and bank balances; balanced trial balance and entries; nothing dated after `FIXED_TODAY`. A mismatch stops the run (`ReconciliationError`).

---

## 13. Determinism and reproducibility

### 13.1 Seed and random streams

- One integer seed (`--seed`, default `20261115`). Every concern draws from its own stream, `random.Random(f"{seed}:{company}:{stream}")`, with streams such as `names`, `products`, `demand:{branch}`, `basket`, `payments`, `special`. Adding a draw in one stream never shifts another.
- Only the standard library `random` module is used (no NumPy, whose generators differ between versions). Floats are used only to draw; every amount is converted to `Decimal` and quantized at once.
- Iteration is always over lists sorted by natural keys, never over sets or unsorted dicts.

### 13.2 What must be equal for "the same data"

Same seed, same generator commit, same backend image (Python 3.12 minor, pinned requirements), same PostgreSQL major version, and an empty database. These values are written into the manifest.

### 13.3 Plan hash

The plan is serialized canonically (sorted JSON, Decimals as strings) and hashed before execution. Two runs with the same inputs must produce the same plan hash; this is a fast unit test that needs no database.

### 13.4 Dataset fingerprint (FR-27, S-08)

After execution, the generator exports canonical snapshots of the business tables (§14.5): UUID columns replaced by natural keys (company code, branch code, document number, product SKU, partner code, account code, entry number), password hashes, `last_login`, `created_at`, `updated_at`, `AuditLog` and `Sequence` excluded, rows sorted by natural key, Decimals with 2 decimals. The **dataset fingerprint** is the SHA-256 of the concatenated snapshot hashes in a fixed order. The FR-27 acceptance test: two runs → equal fingerprints.

As built (PR-5, `synthetic/snapshot.py`): one snapshot per model (22 tables, from companies to journal items), so a mismatch names the table. Besides the columns above, `date_joined` is dropped (a model default bound at import, outside the simulated clock). Datetimes set by the services under the simulated clock (`posted_at`, `cancelled_at`) **are** part of the fingerprint and proved reproducible. The `.csv.gz` files are written with `mtime=0`, so they are byte-identical between runs. On the full dataset the snapshots take about 7 s. `verify_dataset` rebuilds them from the database and compares the fingerprint with `manifest.json`, naming the tables that differ. `WETHAQ_DATASETS_DIR` overrides the output folder (tests use a temporary one). Columns that the ERP got after the freeze are listed in `ADDED_LATER` and are not part of the fingerprint (ADR-0007); a test compares the columns with the frozen snapshots.

### 13.5 Ordering that is not deterministic

Some model orderings end with a UUID (`SalesInvoice`: `-date, -id`; `Payment`: `-date, -id`). Results that depend on that tie-break (for example "the last invoice" when two share a date) are not stable between two generated databases. Gold answers and tools must not depend on it; tool catalog v0.2 ranks ties by code ascending (SC-20).

---

## 14. Outputs

### 14.1 Layout

```text
backend/evaluation/datasets/wethaq-syn-v1/        (committed except snapshots/)
├── manifest.json
├── DATASET_CARD.md
├── ground_truth/            GT-01 … GT-13 (CSV) + schema/*.json
├── profile/                 profile.md, profile.json
├── anomaly_labels.csv       (restricted: not used for gold authoring)
└── snapshots/               canonical CSV.gz per table (git-ignored; hashes in the manifest)
```

The frozen database itself is kept as a `pg_dump` custom-format file on `wethaq-server` (not in git), so a harness run can reset in seconds (proposal §8.9 step 1). A dump is not byte-reproducible, so its identity is checked by the fingerprint after restore, not by its own hash.

### 14.2 Manifest (`manifest.json`)

```json
{
  "dataset_id": "wethaq-syn-v1",
  "schema_version": "1.0",
  "seed": 20261115,
  "profile": "full",
  "generator_commit": "<git sha>",
  "fixed_today": "2026-11-15",
  "timezone": "Asia/Riyadh",
  "currency": "SAR",
  "window": {"preopen_start": "2023-11-26", "sales_start": "2023-12-01", "end": "2026-11-15"},
  "versions": {"python": "3.12.x", "django": "6.0.2", "postgres": "16.x"},
  "plan_sha256": "…",
  "fingerprint_sha256": "…",
  "files": [{"path": "ground_truth/sales_daily.csv", "sha256": "…", "rows": 0, "provenance": "plan+db", "reconciled": true}],
  "generated_at": "<real UTC time of the run, informational only>"
}
```

### 14.3 Ground-truth aggregates (FR-28)

Format rules: UTF-8, comma-separated, header row, LF; dates `YYYY-MM-DD`; months `YYYY-MM`; amounts as decimal strings with 2 decimals; rows sorted by the key columns; companies by dataset code (`A`, `B`); entities by their ERP codes; `scope` is `company` or a branch code. Every file has a JSON Schema in `ground_truth/schema/`. **Posted documents only**, unless a column says otherwise. Branch rows are the documents of that branch; `company` rows are the sum over branches (stored, not left to the reader).

| ID | File | Key columns | Measures | Provenance |
| --- | --- | --- | --- | --- |
| GT-01 | `sales_daily.csv` | company, scope, date | revenue, quantity, invoice_count, line_count | plan + db |
| GT-02 | `sales_monthly_by_customer.csv` | company, scope, month, customer_code | revenue, quantity, invoice_count | plan + db |
| GT-03 | `sales_monthly_by_product.csv` | company, scope, month, product_code, category_code | revenue, quantity, invoice_count | plan + db |
| GT-04 | `purchases_daily.csv`, `purchases_monthly_by_supplier.csv`, `purchases_monthly_by_product.csv` | as GT-01..03 with supplier_code | amount (line totals), extras (shipping + clearance), total_amount | plan + db |
| GT-05 | `payments_daily.csv`, `payments_monthly_by_partner.csv` | company, scope, date or month, payment_type, method, partner_code | amount, count | plan + db |
| GT-06 | `open_items.csv` | company, scope, doc_kind (sales / purchase), partner_code, cutoff | invoice_count, amount_due, oldest_invoice_date; plus `unallocated_payments.csv` | plan + db. Cut-offs: `FIXED_TODAY` and every month end, with paid-as-of from allocations (S-04) |
| GT-07 | `stock_balances.csv` (at `FIXED_TODAY`) | company, scope, warehouse_code, product_code | quantity, reorder_point, is_low_stock, average_cost, estimated_value | quantity: plan + db; costs: db |
| GT-08 | `stock_movements_monthly.csv` | company, scope, warehouse_code, product_code, month | qty_in, qty_out by IN / OUT / TRANSFER_IN / TRANSFER_OUT | plan + db |
| GT-09 | `account_activity_monthly.csv` | company, scope, month, account_code | debit, credit (period activity). Enough to rebuild the income statement, trial balance and balance sheet for any range of whole months | db. Branch scope as the report computes it (flagged until S-10 is fixed) |
| GT-10 | `dashboard_at_fixed_today.csv` | company, scope | the 7 dashboard fields | db + plan cross-check |
| GT-11 | `entities.csv` | company, entity_type, code | name, normalized_name, home_branch, is_active, category_code, cluster_id, tags | plan |
| GT-12 | `special_cases.csv` | sc_id, company | entity codes, period, description, expected behaviour | plan |
| GT-13 | `users.csv` | company, email | user_type, branch, roles, has_ai_user, is_active, expected scope per tool | plan |

Questions on a custom date range that is not whole days of GT-01 or whole months of GT-02..09 are answered from the snapshots (§14.5) with a reviewed reference script, as proposal §8.2 allows.

As built (PR-6, `evaluation/card/`): GT-04 is three files (`purchases_daily.csv`, `purchases_monthly_by_supplier.csv`, `purchases_monthly_by_product.csv`), GT-05 two (`payments_daily.csv` by type and method, `payments_monthly_by_partner.csv` by type and partner), GT-06 two (`open_items.csv`, `unallocated_payments.csv`). Choices made while building:

- Cancelled invoices are excluded from GT-06 at every cut-off, also before their cancellation date (the ERP shows their current status; their allocations were released).
- GT-07 `is_low_stock` is `quantity <= reorder_point`, the rule of the warehouse balance report and the dashboard, so a balance with reorder point 0 and quantity 0 counts as low.
- GT-08 `qty_in` includes the reversal receipts of cancelled sales, and `qty_out` the issues of invoices cancelled later (as the stock ledger records them).
- GT-10 is computed from the facts and checked against `/api/dashboard/summary/` in the tests.
- GT-12 rows are `sc_id, n, company, fact`; plan keys in the facts are replaced by ERP codes and document references `company/branch/number` (numbers restart per branch, branch codes per company).
- `anomaly_labels.csv`: `kind, company, reference, date, note`.

Both sides are read as line-level facts with the same structure (`card/facts.py`): from the plan, and from the database with plain ORM queries. The same sums turn either into the tables (`card/aggregates.py`); every "plan + db" table must be equal, otherwise nothing is written. Plan keys are mapped to ERP codes by name (names are unique within a company) and document numbers are replayed from the plan in execution order and checked against the database (`card/codes.py`), so `build_dataset_card` works on an existing database. On the full dataset all 13 reconciled files match; building the card takes about 20 s.

### 14.4 Independence and reconciliation

The proposal requires gold answers that do not come from the agent's tools. The card gives two independent sources:

1. **Plan totals**: computed from the in-memory plan before anything touches the database.
2. **Reference queries**: plain ORM aggregations written for the card (`evaluation/card/reference_queries.py`); they do not import `analytics_agent` and do not call the report services.

For every "plan + db" measure the two must be **exactly equal**; any difference fails the run. COGS, average cost, stock value and account balances depend on the services' rounding, so they come from the reference queries only ("db") and are cross-checked against the report services in the profile (P-09). This is where a bug in the posting services would show up before any benchmark runs.

### 14.5 Snapshots

One canonical CSV per table group: partners, products, warehouses, users (without secrets), sales invoices and lines, purchase invoices and lines, stock transactions and movements, stock balances, payments, allocations, journal entries and items. Same canonical form as §13.4. They feed the fingerprint and the reference scripts for gold answers.

### 14.6 Dataset card (`DATASET_CARD.md`)

Generated, never hand-edited. Sections: identity (manifest values); purpose and limits ("synthetic, not representative of any real company; no VAT; no returns other than cancellations; profit per product not available, SRS A-3"); the two companies, branches, warehouses and the user matrix; the activity model in short (§8 parameters); volumes; headline figures per company and year (revenue, purchases, gross margin from the ledger, net profit, receivables and payables at `FIXED_TODAY`, stock value); **known differences between legitimate measures** (F-10, F-02 / S-10, inventory ledger vs stock valuation rounding from P-10); special cases table (SC-xx with codes); file list with schemas and provenance; how to reproduce (command lines, versions, fingerprint).

---

## 15. Profiling report (FR-29)

`profile.md` (readable) and `profile.json` (machine-checkable), produced from the database and the snapshots. "Fail" stops the freeze.

| ID | Check | Rule |
| --- | --- | --- |
| P-01 | Completeness | Nulls per column for the snapshot tables; required business columns must have none |
| P-02 | Date coverage | First and last date per document type and branch; days and months with zero posted sales per branch (expected only before Dammam opens and on some Fridays); D10: ≥ 24 full months of posted sales per company, else **fail** |
| P-03 | Window | No document dated after `FIXED_TODAY`, no sales before 2023-12-01 → else **fail** |
| P-04 | Distributions | Invoice value and lines per invoice (min, p25, median, p75, p95, max); monthly revenue per company and branch with year-over-year change; customer concentration (top 10 % / 20 % share, Gini); category mix per season |
| P-05 | Duplicates | Normalized-name duplicates within a company (expected ones listed by cluster id, others **fail**); duplicate document numbers (**fail**); same partner + amount + date payments (expected only for labeled anomalies) |
| P-06 | Referential consistency | Invoice warehouse in the invoice's branch (F-11); payment branch = allocated invoices' branch; every posted invoice and payment has a journal entry; every posted invoice with stock lines has a stock transaction → else **fail** |
| P-07 | Stock | For each balance: quantity = Σ movements in − out; no negative balance; low-stock count by warehouse; lost demand from §8.2 |
| P-08 | Receivables | Σ `total_amount − amount_paid` over posted sales = AR control (1003) balance + unallocated inbound payments; same for payables (2001) → else **fail** |
| P-09 | Ledger | Trial balance balanced per month and overall; income statement, balance sheet and trial balance from the report services equal GT-09 at company scope → else **fail** |
| P-10 | Inventory valuation | Ledger 1004 vs Σ quantity × average cost; the difference is reported (rounding of average cost), not failed |
| P-11 | Seasonality sanity | Ramadan, summer AC and back-to-school uplifts visible within ±30 % of the configured factors |
| P-12 | Ties | Exact ties in top-15 rankings (SC-20) |
| P-13 | Tenancy | No row of company A references an entity of company B (every FK pair) → else **fail** |

As built (PR-7, `evaluation/profiling/`): `profile_dataset` and the end of `generate_synthetic_data` write `profile/profile.md` and `profile/profile.json`; any **fail** raises `ProfileError` and the command exits non-zero. Choices made while building:

- P-02: D10 (≥ 24 full months) is enforced for the `full` profile only; `ci` (two months) records it as a note.
- P-05: same partner + amount + date payments without an anomaly label are a **warn** (the rule above does not mark them fail).
- P-07: a balance that differs from Σ movements, or a negative balance, is a **fail** (stricter than the table above: either is a bug).
- P-09: compares every account of the trial balance report and the income statement's net profit with the ledger; the balance sheet totals are reported.
- P-11: probes are daily revenue of the affected top categories in the event window against a nearby base window (summer AC Jun–Jul vs Jan–Feb, pre-Ramadan kitchen and TV, B back-to-school); outside ±30 % is a **warn**. On the full dataset 7 of 9 probes are within tolerance; the 2024 summer AC probe compares against the first two trading months and the 2026 pre-Ramadan probe is 31 % above its factor (short windows, few large invoices).
- Full dataset: all blocking checks pass; the profile takes about 9 s.

---

## 16. Command, runtime and code layout

### 16.1 Commands

All run inside the backend container (OI-03):

```bash
docker compose exec backend python manage.py generate_synthetic_data \
    --seed 20261115 --profile full --fixed-today 2026-11-15 \
    --dataset-id wethaq-syn-v1 --reset --confirm-wipe
docker compose exec backend python manage.py build_dataset_card --dataset-id wethaq-syn-v1
docker compose exec backend python manage.py profile_dataset   --dataset-id wethaq-syn-v1
docker compose exec backend python manage.py verify_dataset    --dataset-id wethaq-syn-v1   # fingerprint vs manifest
```

`generate_synthetic_data` runs the card and the profile at the end by default (`--skip-card` for development). Profiles: `full` (§9) and `ci` (both companies, all branches and roles, 2023-12-01..2024-01-31, about 5 % of the volumes, every special case that fits two months).

### 16.2 Guards

- Refuses unless the environment opts in with `WETHAQ_ALLOW_SYNTHETIC_DATA=true` (off in `docker-compose.yml` unless set in `.env`). Changed in PR-1 from "refuse when `APP_ENV` is `Production`": the Compose backend runs with `APP_ENV=Production`, and the generator has to run in that container (OI-03). No real deployment sets the flag.
- Refuses when any `Company` exists, unless `--reset --confirm-wipe` is given; `--reset` runs `flush` (the existing `post_migrate` handler recreates the role groups) and then checks that the database is empty.
- Requires `SYNTHETIC_USERS_PASSWORD`.
- Requires a generator commit (§16.3) when `--freeze` is given; otherwise warns and records `unknown`.
- Writes its outputs only under `evaluation/datasets/<dataset-id>/`.

### 16.3 Code layout and packaging

```text
backend/evaluation/                 Django app "evaluation" (no models, no migrations), in INSTALLED_APPS
├── apps.py
├── management/commands/            generate_synthetic_data, build_dataset_card, profile_dataset, verify_dataset
├── synthetic/
│   ├── config.py                   profiles, parameters of §8 and §9 (dataclasses)
│   ├── calendar.yaml               §4 event calendar
│   ├── names/                      curated name lists (ar, en)
│   ├── rng.py                      named streams
│   ├── clock.py                    simulated clock (§12.3)
│   ├── masterdata.py               companies, branches, warehouses, users, products, partners
│   ├── planner/                    demand.py, inventory.py, payments.py, special_cases.py, plan.py
│   ├── executor.py                 replays the plan through the services
│   ├── snapshot.py                 canonical snapshots, fingerprint
│   └── manifest.py                 manifest.json
├── card/                           codes.py, facts.py (plan and ORM facts), aggregates.py, writer.py
├── profiling/                      checks.py, report.py
├── datasets/                       frozen dataset artifacts (§14.1)
└── tests/
```

The benchmark, gold answers and harness will live in the same app later (architecture §4.1). Packaging changes: a `GIT_COMMIT` build argument in `backend/Dockerfile` exposed as an environment variable (F-17), and a bind mount `./backend/evaluation/datasets:/app/evaluation/datasets` in the Compose file so outputs reach the host (the Compose file was not checked for this document; verify in PR-1).

---

## 17. Generator self-checks

Run at the end of every generation; any failure exits non-zero:

1. Plan totals = reference-query totals for every "plan + db" measure (§14.4).
2. Profile checks marked **fail** (§15).
3. Every special case in `special_cases.csv` holds in the database (for example SC-06's "exactly at reorder point" product really has `quantity == reorder_point` at `FIXED_TODAY`).
4. Volumes within ±10 % of the profile targets (warning in `ci`).

---

## 18. Implementation plan

Each PR: branch → PR → green CI → squash merge. Tests run on the existing CI database with the `ci` profile; the `full` run is done once, on `wethaq-server`.

| PR | Content | Tests |
| --- | --- | --- |
| PR-0 (docs) — **merged (#18)** | SRS v1.0 and tool catalog v0.2: S-02..S-05, S-08, tie-break rule; architecture §4.3, §13, §16 updates for `EntityRef` and `ANALYTICS_FIXED_TODAY` in demo (S-09); this spec v0.2 | Review only |
| PR-1 — **merged (#17)** | `evaluation` app skeleton, command with guards, `rng.py`, `clock.py`, `config.py` profiles, `GIT_COMMIT` build arg, Compose bind mount, `SystemSetting` SAR | Guards refuse a missing opt-in and a non-empty DB; clock makes `posted_at` and a payment cancellation reversal fall on the business date; stream independence |
| PR-2 — **merged (#20)** | Master data and users (§5–§7), name lists, clusters (`masterdata/catalog.py`, `masterdata/writer.py`, `text.py`) | Counts per profile; role matrix vs GT-13; clusters and homonyms present; P-13 on master data |
| PR-3 — **merged (#21)** | Planner (pure Python): demand, baskets, replenishment, transfers, payments, expenses, special cases, landed-cost feasibility (`planner/engine.py`, `checks.py`, `landed_cost.py`) | No database: plan hash stable for a seed; no negative shadow stock or cash; seasonality factors visible; every SC planted; feasibility arithmetic = `PurchaseService` on random cases |
| PR-4 — **merged (#23)** | Executor through the services (§12), reconciliation with the plan (`executor.py`, `verify.py`) | `ci` run: every posted document has its journal entry and stock transaction; trial balance balanced; no date after `FIXED_TODAY`; plan totals = DB totals |
| PR-5 — **merged (#24)** | Snapshots, fingerprint, manifest, `verify_dataset` (§13.4, §14.2) | Two `ci` runs in one test → equal fingerprints (FR-27) |
| PR-6 — **merged (#27)** | Ground truth, schemas, anomaly labels, dataset card, `build_dataset_card` (§14) | CSVs validate against their schemas; reconciliation passes; manifest hashes match |
| PR-7 — **merged (#29)** | Profiling report, `profile_dataset` (§15) | Each fail check triggers on a deliberately broken fixture |
| PR-8 — **merged (#30), verified on `wethaq-server`, tagged `dataset-v1.0`** | Freeze `wethaq-syn-v1` on `wethaq-server`: commit card, ground truth, profile; store the dump; tag `dataset-v1.0` | `verify_dataset` after restore = manifest fingerprint |
| PR-F19 (separate) — **merged (#22)** | Fix F-19: invoice numbers repeat across branches | Two branches post their first invoices; a cancellation reverses only its own branch's stock |
| PR-F2 (separate) — **merged (#25)** | Fix F-02 branch attribution of reversal entries (S-10) | Branch P&L with a cancelled invoice nets to zero |

PR-1 and PR-2 can start before PR-0 is merged; PR-3 needs PR-0.

---

## 19. Traceability

| Requirement | Where in this spec |
| --- | --- |
| FR-27 (deterministic, two companies, ≥ 24 months, SAR) | §4, §5, §9, §13, S-07, S-08 |
| FR-28 (dataset card, ground-truth aggregates) | §14 |
| FR-29 (profiling report) | §15 |
| FR-30..FR-33 (benchmark, harness, gold) | Inputs provided: GT files, special cases, user matrix, `FIXED_TODAY`; the evaluation design doc defines them |
| NFR-04, D11 (no cross-company leakage) | §5, SC-04, P-13, GT-13 |
| NFR-10 (reproducibility) | §13, §16 |
| D8 (synthetic-only evaluation) | Whole document |
| D10 (≥ 24 monthly points) | §4, P-02 |
| OI-03 (inside the backend container, under `backend/`) | §16 |
| OI-11 (`ANALYTICS_FIXED_TODAY`) | §4, §14.2, S-09 |
| Proposal §8.2 (independent gold) | §14.4 |
