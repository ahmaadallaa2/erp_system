# Features and engineering tasks

One folder per feature, made by `/feature` in Claude Code from [`_template/`](_template/). How the work goes: [the AI engineering team](../06-dev/ai-engineering-team.md).

## Features

| ID | Feature | Stage | Last gate | Next step |
| --- | --- | --- | --- | --- |
| FEAT-001 | WhatsApp message to the customer after an invoice or a payment | Postponed by the leader on 2026-12-28 until the defence | none | Discovery |

The next number is FEAT-002.

## Engineering tasks

Found while the environment was built (2026-12-29). The order is a proposal; the leader sets the priority.

| ID | Task | Why | State |
| --- | --- | --- | --- |
| ENG-01 | **Lock the invoice and the payment before their status is checked** | Two requests at the same moment post or cancel one document twice. **Reproduced, see below** | Open, `/fix`, first |
| ENG-02 | Update the packages with known faults | `pip-audit` on 2026-12-29 reports six of the pinned packages: Django 6.0.2, Django REST framework 3.16.1, Pillow 12.1.0, PyJWT 2.11.0, sqlparse 0.5.5, python-dotenv 1.2.1. Which of them reach this code was not checked. Afterwards the check in CI may stop a merge | Open, after the evaluation |
| ENG-03 | GitHub Actions starts again | A payment or spending limit of the account. Until then `node scripts/check.mjs` is the check | Waits for the leader |
| ENG-04 | Protection of `main` | A rule that GitHub enforces: pull request, green checks. The repository is public, so it is free | Waits for the leader |
| ENG-05 | Staging | A second stack with its own database, where a client accepts a feature before the release | Open |
| ENG-06 | Backup with a tried restore | The database and the `media` volume. Needed before the first real company | Open |
| ENG-07 | Error monitoring | We know of a fault before the client calls. Adds a package to the backend, so it needs an ADR | Open |
| ENG-08 | Browser tests of the main cycle | From the invoice to the report, by role, in Arabic and English. Adds a package to the frontend, so it needs an ADR | Open |
| ENG-09 | A linter for the frontend | TypeScript is strict already; rules for hooks and accessibility are missing | Open |

### ENG-01: what was tried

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
