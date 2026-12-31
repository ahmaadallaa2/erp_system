# FEAT-004: verification

## The report beside the ledger

On a copy of the full dataset `wethaq-syn-v1` (20,211 lines, 7,531 invoices of the larger company, December 2023 to November 2026), for each company, each branch and each month: 259 periods, no difference in sales or in cost. One calculation of three years takes about 0.8 to 1.7 seconds on the 2-core machine of the tests.

The fingerprint of the dataset is unchanged, and `verify_tools` finds 138,991 equal figures.

## Review (stage 6)

First verdict: CHANGES NEEDED. Second, after the answers below: PASS.

| ID | Severity | Finding | State |
| --- | --- | --- | --- |
| C1 | Major | The profit of old invoices followed the product type of today | Fixed, tested |
| C2 | Major | A warehouse that moves to another branch broke the cost of its old sales | Fixed, tested |
| C3 | Major | Receipts and refunds were saved without a rep although the customer has one | Fixed, tested |
| C4 | Major | Ask Wethaq gives a sales user the cost | Written down as ENG-11: the tools may not be touched |
| C5 | Minor | An export worked out the report once per 100 rows | Fixed: pages of 5,000 |
| C6 | Minor | A very small target made the list answer 500 | Fixed, tested |
| C7 | Minor | A false ledger alert when an invoice is posted while the report is read | Open: the next reading is right |

## Security (stage 8)

First verdict: CHANGES NEEDED. Second, after the answers below: PASS.

| ID | Severity | Finding | State |
| --- | --- | --- | --- |
| S1 | Major | A user without a branch could write reps and targets | Fixed, tested |
| S2 | Major | A manager of one branch could change what all branches share | Fixed, tested |
| S3 | Major, older | A sales user could work out the purchase price from a supplier's statement | Its own branch: `fix/purchase-figures-of-suppliers` |
| S4 | Minor, older | `?kind=sales` opened purchase returns to a sales user | The same branch |
| S5 | Minor | A rep of another branch could be given to a customer | Fixed, tested |
| S6 | Minor | Deleting a rep or a target left no trace | Fixed, tested. The targets that go with a rep are named too |

## QA (stage 7)

Verdict: PASS. By real requests and in Chrome, on a small dataset with its own documents. Profit was worked out by hand for eight kinds of sale and equals the report, in all seven groups. A company that uses nothing of this feature got the same figures as on `main` in 35 lists and reports.

| ID | Severity | Finding | State |
| --- | --- | --- | --- |
| QA-1 | Minor | The same rep or target twice at one moment answered 500 | Fixed for every record of the API: 409, tested |
| QA-2 | Minor | A rep of another branch was shown as "No sales rep" on the customer | Fixed |
| QA-3 | Minor | The three lists of lines did not show their dates | Fixed |
| QA-4 | Minor | Old totals stayed under new dates when a load failed | Fixed |
| QA-5 to QA-9 | Note | Texts of an empty list, a search and a hint; dates and % on paper; the access table | Fixed. The printed list has no totals |

An invoice that came back whole still counts as one in a target.

## Not checked

The migrations on a large live database, and the report with several users at once.
