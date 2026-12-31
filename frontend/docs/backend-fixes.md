# What the frontend still needs from the backend

Only open items. A solved one is removed here, and its pull request tells the story. Every line was compared with the code on 2026-12-31 (`ce32fad`). Fixes of ERP code go in their own pull request.

The numbers stay as they were given, because other documents name them. The missing ones are solved or decided.

| # | Item | Now | What would solve it |
| --- | --- | --- | --- |
| 3 | The general ledger has no opening balance | `running_balances` in `accounting/services/reports.py` starts at 0 for each account. The page takes the opening from the trial balance of the day before, and its figures are right | A row with the opening balance, and the running total starts from it |
| 6 | A ledger row has no id of the partner | The page filters by name, so two partners with one name are one | `partner_id`, and `account_id` beside it |
| 12 | A document is saved in several calls: the header, then each line | If a call in the middle fails, a part of the document stays | One endpoint for the header with its lines |
| 13 | A sales user cannot read the tax number and the address of the company | An invoice printed by sales shows only the names of the company and the branch | A decision of the leader about the access rule |
| 14 | `posted_by` and `cancelled_by` are ids | Only who manages users can turn them into names | The names beside the ids |
| 15 | A partner, product or warehouse with a balance can be deleted | The page advises making it inactive | The backend refuses, as it does for a category in use |
| 16 | The average cost of a product on two lines of one stock document depends on their order | `StockMovement` is ordered by a random UUID, and the average is rounded to 0.01 after each line: 5 units at 4.40, then 5 at 5.32 and 5 at 9.49, give 6.40 or 6.41 | A stable order of the lines, or one average for all lines of a product. It must not change a figure of `wethaq-syn-v1` |
