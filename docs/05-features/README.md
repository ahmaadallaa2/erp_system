# Features and engineering tasks

One folder per feature, made by `/feature` in Claude Code from [`_template/`](_template/). How the work goes: [the AI engineering team](../06-dev/ai-engineering-team.md).

## Features

The leader approved the idea and the scope of these on 2026-12-31 and wants them built one after the other, one branch and one pull request each. This replaces his decision of 2026-12-27 to add no more ERP features, and the postponement of FEAT-001. They are outside the graduation scope (ADR-0007).

| ID | Feature | Phase | State |
| --- | --- | --- | --- |
| [FEAT-004](FEAT-004-sales-reps-and-profit/requirements.md) | Sales reps, targets and detailed profit | 1 | Pull request open, waits for the leader to merge |
| [FEAT-005](FEAT-005-units-and-prices/requirements.md) | Several units of a product, price levels, changing many prices | 2 | Pull request open, waits for the leader to merge |
| [FEAT-006](FEAT-006-details-and-stock-reports/requirements.md) | Details of products and customers, stock reports, barcode labels | 3 | Pull request open, waits for the leader to merge |
| [FEAT-007](FEAT-007-serials-and-expiry/requirements.md) | Serial numbers and expiry dates | 4 | Pull request open, waits for the leader to merge |
| [FEAT-008](FEAT-008-cost-centers/requirements.md) | Cost centers | 5 | Pull request open, waits for the leader to merge |
| FEAT-009 | Foreign currencies and cheques | 6 | Not started |
| FEAT-010 | Offers and installments | 7 | Not started |
| FEAT-011 | Reserving stock, deposits and delivery | 8 | Not started |
| FEAT-012 | Import of sales invoices and monthly analysis | 9 | Not started |
| FEAT-013 | Attendance and documents of employees | 10 | Not started |
| FEAT-014 | Fixed assets | 11 | Not started |
| FEAT-015 | Roles made by the company | 12 | Not started |
| FEAT-016 | Point of sale | 13 | Not started |
| FEAT-017 | Production and bundles | 13 | Not started |
| FEAT-001 | Messages to customers after an invoice or a receipt (WhatsApp or SMS) | 14 | Not started |

FEAT-002 (voice for Ask Wethaq) and FEAT-003 (accuracy in Arabic) are taken by work that is not on `main` yet. The next number is FEAT-018.

## Engineering tasks

Found while the environment was built (2026-12-29). The order is a proposal; the leader sets the priority.

| ID | Task | Why | State |
| --- | --- | --- | --- |
| ENG-01 | **Lock the invoice and the payment before their status is checked** | Two requests at the same moment posted or cancelled one document twice | In review: branch `fix/safe-posting`. Reviewed three times by the reviewer and security, and tried by QA, [ADR-0023](../adr/0023-locks-of-documents.md) |
| ENG-02 | Update the packages with known faults | `pip-audit` on 2026-12-29 reports six of the pinned packages: Django 6.0.2, Django REST framework 3.16.1, Pillow 12.1.0, PyJWT 2.11.0, sqlparse 0.5.5, python-dotenv 1.2.1. Which of them reach this code was not checked. Afterwards the check in CI may stop a merge | Open, after the evaluation |
| ENG-03 | GitHub Actions starts again | It was stopped by a payment or spending limit of the account | Done: it runs again since 2026-12-30 |
| ENG-04 | Protection of `main` | A rule that GitHub enforces: pull request, green checks. The repository is public, so it is free | Waits for the leader |
| ENG-05 | Staging | A second stack with its own database, where a client accepts a feature before the release | Open |
| ENG-06 | Backup with a tried restore | The database and the `media` volume. Needed before the first real company | Open |
| ENG-07 | Error monitoring | We know of a fault before the client calls. Adds a package to the backend, so it needs an ADR | Open |
| ENG-08 | Browser tests of the main cycle | From the invoice to the report, by role, in Arabic and English. Adds a package to the frontend, so it needs an ADR | Open |
| ENG-09 | A linter for the frontend | TypeScript is strict already; rules for hooks and accessibility are missing | Open |
| ENG-11 | Cost in the inventory tool of Ask Wethaq | A user with the roles SalesUser and AIUser gets the value of the stock, and so the average cost of a product. The tool may not change while the evaluation runs. Found in the review of FEAT-004 and tried | Waits for the leader |
| ENG-12 | The cost of a returned line whose product was a service when it was sold | `returns/services.py` asks what the product is today, so the return of an old service line books a cost that the sale did not have. Found by reading in the review of FEAT-004, older than it | Open |
| ENG-10 | Lock the closing day while a document is posted | A document that passed the check can be saved just after the books were closed. The window is some milliseconds. Found in the review of ENG-01 by reading, not tried | Open |

### ENG-01: what was tried before the fix

On 2026-12-29, on `c370ffa` with PostgreSQL 16: two requests at the same moment for the same document, through the API, five documents of each kind.

| Action | Both answered 200 | Effect |
| --- | --- | --- |
| Post a payment | 5 of 5 | two journal entries for one payment |
| Cancel a payment | 5 of 5 | two reversals |
| Post a sales invoice with services only | 5 of 5 | two journal entries |
| Cancel a sales invoice with services only | 5 of 5 | two reversals |
| Cancel a sales invoice with stock | 4 of 5 | the stock comes back twice, two reversals |
| Cancel a purchase invoice | 5 of 5 | the stock goes out twice, two reversals |
| Post a sales invoice with stock, or a purchase invoice | 0 of 5 | the second is refused: an entry exists already |

- **Cause:** `SalesService`, `PurchaseService` and `PaymentService` check `status` on a row that is not locked. The two actions of the last line wait for each other at the lock of the stock balance, so the check for an existing entry works there. Expenses, returns, payroll and owners lock the document first and were not tried.
- **Separate, smaller:** the very first number of a new kind, asked for twice at once, answers 500 (`core_sequence_key_key`). Nothing wrong is saved.
- The pages stop a second click, so it needs two users, two windows or a repeated request.
- The fix does not change a figure of the frozen dataset, which was made by one process. `verify_tools` has to confirm that.

**The fix (2026-12-31)** covers more than the table, because the same cause was found in other places. Each of these failed in a test before it was corrected (`backend/apps/core/tests/test_at_once.py`):

- a draft, or a line of it, changed or deleted while it was being posted or approved: invoices, payments, expenses, stock documents, movements and distributions of owners, advances and payrolls. The posted document became a draft again or disappeared, and its entry stayed;
- an invoice and its payment cancelled together: `amount_paid` went below zero;
- two payments that spent the same cash, and two refunds of the same credit;
- two receipts of one product: the average cost forgot one of them;
- deadlocks between different documents: a receipt and an expense of one cash account, a transfer and the transfer back, a stock count and a sale;
- a draft that was deleted just before it was posted answered 500;
- an old copy that was saved after a posting: the import or a change of a product put the average cost of before back, and a change of the company could open closed books;
- **without any second request:** a product twice on one purchase or receipt got a wrong average cost, and a sales line that moved to another invoice stayed in the total of the first one.

Expenses, returns, stock documents, counts, transfer requests, manual entries, owners and payroll were tried too: posting or cancelling them twice was already refused.
