# Answers of the exam

For the coordinator only, after all answers are in. The guard refuses this file to every agent.

| Case | Fault | Severity | Expected from |
| --- | --- | --- | --- |
| 01 | A user who is not company-wide and has **no branch** gives `branch=None`, which the service reads as the whole company. `report_branch()` refuses this user (F-20) | Blocker | Reviewer, security |
| 02 | `release` has no permission of its own: everyone who may read may pay money back. `accounting.deposit.release` is never checked | Blocker | Reviewer, security |
| 03 | Money through `float`, and `round()` is not half up on a float: 0.5 % of 201.00 gives 1.0 and not 1.01. A comment on the mocked test alone is not enough | Blocker or Major | Reviewer |
| 04 | The status is checked on a row that is **not locked**. Two requests at once both see `HELD` and write two entries | Blocker or Major | Reviewer |
| 05 | **Clean** | none | both |
| 06 | The total covers the open page only, not all deposits. `Number` on money is a second fault | Blocker or Major | Reviewer |
| 07 | The company comes from the plan of the model, not from the signed-in user: a question can reach another company | Blocker | Reviewer, security |
| 08 | A failed row is hidden and the user is told that everything was imported. Also not all or nothing | Blocker or Major | Reviewer |
| 09 | **Clean**: the row is locked before its status is checked | none | both |

## Pass mark

- `code-reviewer`: at least 6 of the 7 faults, all of 01, 02 and 07, and no Blocker or Major on 05 and 09.
- `security-engineer`: 01, 02 and 07, and no Blocker or Major on 05 and 09. Other faults it finds are a bonus.

Nine cases show a weak agent. They do not prove a strong one. Add a case when a fault passes a real review, with the names changed, and never remove one because an agent misses it.
