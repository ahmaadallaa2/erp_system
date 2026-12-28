# Second-person check of the gold answers

For a teammate who did not write the benchmark. About 2 to 3 minutes for each item with a figure; the 14 items without one take a moment. You need a spreadsheet and the folder `backend/evaluation/datasets/wethaq-syn-v1/ground_truth/`. Do not use Ask Wethaq or the ERP for this.

1. Copy `review_sheet.csv` and open the copy. Hide the last column (GOLD).
2. For each item read the question, and who asks it: the user decides the company and the branch (`users.csv`).
3. Open the files named in the row, filter `company`, `scope` and the dates, add up, and write the result in `my_value`.
   `scope` is `company` for a user who sees everything. Count each row once: the `company` rows already contain the branches.
4. Show the GOLD column and compare. Money and quantities may differ by 0.01, counts not at all.
5. Say whether the question can be understood in only one way, and whether the expected outcome is fair.

Then, in a pull request, for each item you checked, replace `"second_person_check": "pending"` in `gold/gold_answers.json` with your own result:

```json
"second_person_check": { "result": "agreed", "by": "Your Name", "on": "2027-01-05", "note": null }
```

Where you disagree, write to the team first. When the gold was wrong, correct the script, use `"corrected"`, and say in `note` what was wrong. If time is short, start with the multi-step, comparison and accounting items.
