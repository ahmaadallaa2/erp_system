# FEAT-008: test plan

| | |
| --- | --- |
| Stage | 7 (the cases were written from requirements.md before the code was read) |
| Written from | requirements.md |

## Cases

| ID | Requirement | Case and data | Expected | Automatic | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| FEAT-008-T01 | R01 | Make QA5-P (parent), QA5-P1 under it, QA5-P11 under P1; Arabic and Latin names | Saved, shown as a tree | by script | PASS | qa5-work/t1.py: 201 for P, P1, P11, Q; tree and levels shown on screen (shots/qa5-rep-dec-ar.png) |
| FEAT-008-T02 | R01 | Edge/refusal: move QA5-P under itself, under P11; duplicate code; empty code or name; parent of another company | 400, nothing changed | by script | PASS | t1.py: 400 under itself/child/grandchild, duplicate, blank, 21 chars; another company's parent 400. Note: 'qa5-p' accepted beside 'QA5-P' |
| FEAT-008-T03 | R01 | Delete an unused center; delete a used one; delete a parent with children | Unused deleted; used and parent refused | by script + UI | PASS | t1.py: unused 204, parent/used 400; UI delete of a used center says to make it inactive |
| FEAT-008-T04 | R01 | Close a used center; choose it on a new document; reopen | Closed is refused and not offered; entries stay | by script | PASS | t4.py: closed refused on new sale, expense, payment (400); a draft written earlier still posts with it; not offered in the journal form |
| FEAT-008-T05 | R02 | Sales invoice 100 with center P1, post (cash and credit) | Every line of the entry has P1 | by script | PASS | t3.py: all 4 lines of the sale carry North shop QA5 (cash sale not run: no such path used) |
| FEAT-008-T06 | R02 | Purchase invoice with center, post | Every line has it | by script | PASS | t3.py: both lines carry Works QA5 |
| FEAT-008-T07 | R02 | Expense 250 with center, post; payment in and out with center | Every line has it | by script + UI | PASS | t3.py: expense and both payments; ui exp-ok |
| FEAT-008-T08 | R02 | Manual entry with a different center on each line and one without | Each line keeps its own | by script + UI | PASS | t3.py: each line kept its own, one without; ui je-ui |
| FEAT-008-T09 | R02 | Returns (sales, purchase) and cancellations (invoice, expense, payment, entry), also after the center was closed | Same center on the reversing lines | by script | PASS | t4.py: sales and purchase returns, cancellations of sale, expense, payments, manual reversal keep the center, also when closed |
| FEAT-008-T10 | R02 | Forgotten: edit a draft and clear or change the center; same post request twice | Last choice used; no second entry | by script | PASS | t4.py: last choice (none) used; second post/cancel 400 |
| FEAT-008-T11 | R02 | Center of another company / not existing id on each document kind | 400, nothing saved | by script | PASS | t4.py: 400 for another company's id and an unknown id on sale, purchase, expense, payment, entry |
| FEAT-008-T12 | R03 | Ask for a center on an expense account and revenue account; post invoice, expense, payment, entry without one | Refused, message names the account, nothing posted | by script + UI | PASS | t5.py, t8.py: refused with account name, nothing posted, stock unchanged; UI in both languages |
| FEAT-008-T13 | R03 | Correct an old cost: debit center, credit same account without center; more than what is without center | First accepted, second refused | by script | PASS | t5.py: 100 without; 40 moved; more than left, reverse direction and another account refused; second draft for the same rest refused |
| FEAT-008-T14 | R03 | Edge: ask with no open center; close or delete last open center while asked; return/cancel of a document from before the setting | Refused; refused; not refused | by script | PASS | t5.py: 'Add a cost center first'; last open center not closed/deleted; cancel and return of older documents accepted |
| FEAT-008-T15 | R04 | Ledger and income statement with center P (with P1, P11), with P11, with none; bad id; other company's id | Only those lines; 400/404 for bad ids | by script | PASS | t7.py: ledger and statement by P, P1, P11, Q, none; bad and foreign ids 400 |
| FEAT-008-T16 | R05 | Report by center for all dates, one month, empty period, by branch; own+none = income statement summed by hand from journal lines | Equal to the cent | by script | PASS | t7.py against hand.py (ORM sums of journal lines): all, December, November, empty month, Jeddah user: no difference |
| FEAT-008-T17 | R05 | Search, Excel export and print of the report, both languages | Same figures as the screen | UI | PASS | search, Excel (values equal), print open. Fault F1: period missing on print and file |
| FEAT-008-T18 | Access | Each user (admin, acctmgr, auditor, noai sales manager, sales user) on page and API: list, create, edit, delete, account flag, report, filters | Per the access table; 403 otherwise; 401 signed out | by script + UI | PASS | t1.py, t13.py and shots qa5-acc-*: 201/200/403/401 per the access table |
| FEAT-008-T19 | Access | Another company (ofoq): read, change, use mizan's centers | 404/400, nothing leaked | by script + UI | PASS | t1.py, t7.py, shot qa5-ofoq-rep: 404/400, own centers only |
| FEAT-008-T20 | Access | Another branch: user of Riyadh asks the report, ledger, income statement of another branch | Refused or limited to own branch | by script | PASS | t7.py: acct.jed gets Jeddah figures, a branch parameter changes nothing; bm.ruh refused on a Jeddah expense |
| FEAT-008-T21 | General | Company with no center: forms, reports, documents | No new field or column, same figures | UI | PASS | ofoq with no center: no field or column on sale, purchase, expense, payment, entry, account dialog (shots qa5-no-*). Sidebar entry is new |
| FEAT-008-T22 | General | Arabic and English, dark and light, 390 px, keyboard only, empty, error and no-access states | Usable, translated, no sideways scroll | UI | PASS | ar/en, dark/light, 390 px, keyboard add and Escape, empty, load error, no access. Faults F2, F3, F4 |

Script names are QA's own, in /home/claude/qa5-work (not in the repository). Database wethaq_qa5.

Automatic: `apps.accounting.tests.test_cost_centers` 20 tests OK.

## Faults

| ID | Severity | Fault |
| --- | --- | --- |
| F1 | Minor | The printed report by center shows today's date only, not the chosen period, and no company total; the Excel file has neither |
| F2 | Minor | The journal form does not offer a closed center, so a cost cannot be moved out of one there (ADR-0027 point 5; the API accepts it) |
| F3 | Minor | When the list of centers fails to load, the expense form shows no center field and no error (unless the chosen account asks), so the document can be saved without one |
| F4 | Minor | A standard account's dialog says "only its name can change" above the "Needs a cost center" box |

## Exploration

- Move an old cost to a center, then cancel its document: the center keeps the cost and "without a center" goes negative (the cancellation follows the document).
- A correction written in Jeddah can take out an amount that is without a center in Riyadh; the rule is company-wide.
- Refused sales invoice: draft kept, stock and entry count unchanged.
- Customer print of an invoice does not show the center.

## Regression

`apps.accounting apps.returns apps.users`: 250 tests OK. Frontend: `npm test` 80 passed, `npm run typecheck` clean.

## Not checked

Whole backend suite; Firefox and Safari; a real phone and screen reader; volume; two-browser concurrency beyond the automatic tests;
payroll, owner and stock documents on an account that asks; closing a year; cash sale and payment made from an invoice page;
order turned into an invoice; activity log entries; the Ask Wethaq tools; concurrency of my own.
