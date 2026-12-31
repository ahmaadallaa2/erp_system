# FEAT-004: sales reps, targets and detailed profit

| | |
| --- | --- |
| Stage | Approved by the leader on 2026-12-31, with the scope of phase 1 of his message |
| Decisions | [decisions.md](decisions.md) · [ADR-0024](../../adr/0024-profit-from-the-cost-of-the-sale.md) |

## Requirements

| ID | The system shall | Accepted when |
| --- | --- | --- |
| R01 | keep sales reps: name, phone, optional user, optional branch, active | A rep that is on a document cannot be deleted, only closed |
| R02 | give a customer a default rep, and put a rep on a sales invoice, a quotation, a return and a receipt | A new document that does not send a rep takes the one of the customer. `null` says that it has none. An existing document stays without a rep |
| R03 | keep a target for a rep or a customer in a month: value and number of invoices, with the achieved part | The achieved part is the net sales and the count of the posted invoices of that month |
| R04 | report profit by invoice, product, category, customer, rep, branch and month: net sales without VAT, cost, profit and margin, after returns and without cancelled invoices | The totals agree with the ledger, and the report shows what explains a difference |
| R05 | take the cost from the stock document of the sale, for old invoices too | A later purchase at another price does not change the profit of an old invoice |
| R06 | show lines without a known cost apart | They are not in the cost, the profit or the margin |
| R07 | list the lines sold at or below cost, and those without a cost | |
| R08 | warn on the sales form when a price is at or below cost, without blocking it | Only users who may see cost get the warning |
| R09 | report collections by rep: receipts, refunds and what is left | |
| R10 | guard cost with `inventory.cost.view` and profit with `sales.profit.view` | No reply of the API gives a sales user a cost, except the inventory tool of Ask Wethaq (ENG-11) |

## Access

| Permission | Roles |
| --- | --- |
| `sales.rep.view` | Every role that reads sales invoices |
| `sales.rep.create`, `edit`, `delete` | CompanyAdmin, SalesManager |
| `sales.target.view` | CompanyAdmin, BranchManager, SalesManager, AccountingManager, Auditor |
| `sales.target.create`, `edit`, `delete` | CompanyAdmin, SalesManager |
| `sales.collection.view` | CompanyAdmin, BranchManager, SalesManager, Accountant, AccountingManager, Auditor |
| `inventory.cost.view` | Every role that reads products, except SalesUser. Also Accountant and AccountingManager, who see cost in the profit report |
| `sales.profit.view` | CompanyAdmin, BranchManager, SalesManager, Accountant, AccountingManager, Auditor |

A user of one branch sees the reps of the branch and those who belong to no branch, and the figures of the branch only. They write only reps of their branch, and targets of those reps: a rep of every branch and the target of a customer belong to the whole company.

## Out of scope

Commission of a rep, areas and routes, and limiting a rep to their own customers.
