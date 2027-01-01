# FEAT-008: cost centers

| | |
| --- | --- |
| Stage | Approved by the leader on 2026-12-31, with the scope of phase 5 of his message |
| Decisions | [decisions.md](decisions.md) · [ADR-0027](../../adr/0027-cost-centers.md) |
| Verification | [verification.md](verification.md) |

A company without cost centers sees no new field on its forms, and its entries and reports are the same.

## Requirements

| ID | The system shall | Accepted when |
| --- | --- | --- |
| R01 | keep a tree of cost centers with a code, a name and a state | A center is not under itself, a used one is closed and not deleted |
| R02 | let sales and purchase invoices, expenses and payments name one, and each line of a manual entry | The whole entry of the document has it, and so has what takes it back: a return, a cancellation |
| R03 | let the company ask for a center on chosen accounts | Posting without one is refused with the name of the account |
| R04 | filter the ledger and the income statement by a center, with those under it, or by "without a center" | |
| R05 | show what each center earned and cost | The centers and what has none add up to the income statement of the same days and the same branch |

## Access

| Action | Permission |
| --- | --- |
| Choosing a center | Whoever writes invoices, payments, expenses or entries |
| Adding, changing, closing, and asking for one on an account | `accounting.cost_center.edit`, `accounting.account.edit`: CompanyAdmin, AccountingManager |
| The report and the filters | `accounting.reports.view`, in the branch of the user |

## Out of scope

- A center on each line of an invoice, and splitting one cost over several centers. A manual entry does both.
- A center on payrolls, stock documents and distributions to owners: their lines count as without a center, and a manual entry moves them.
- Budgets by center.
