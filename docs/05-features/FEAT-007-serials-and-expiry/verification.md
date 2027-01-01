# FEAT-007: verification

## The frozen dataset

A copy of the full dataset `wethaq-syn-v1`, migrated with this code: the fingerprint matches the manifest, and `verify_tools` finds 138,991 equal figures.

## Review and security (stages 6 and 8)

Both passed on their second round, and the Minors of that round are fixed too. One is written down and not fixed: a piece that comes back while its product is not tracked keeps no number ([ADR-0026](../../adr/0026-serial-numbers-and-batches.md)).

## QA (stage 7)

Three rounds by somebody else than the author, in Chrome and through the API. The last verdict is **PASS**, with nothing open.

| ID | Severity | Finding | State |
| --- | --- | --- | --- |
| B1 | Blocker | The typed numbers of a saved line could not be changed (500) | Fixed, tested, tried again by QA |
| M1 | Major | `manage.py daily_checks` always stopped with an error | Fixed, tested, tried again by QA |
| M2 | Major | Enter on the numbers button added a line | Fixed, tried again by QA |
| M3 | Major | Dates were scrambled in Arabic, also on the printed invoice | Fixed, tested, tried again by QA |
| N1 | Major, from the fix of M3 | A number that was copied from a document had hidden marks and was not found | Fixed, tested, tried again by QA |
| m1 to m12, N2 to N5 | Minor | The size of the box, texts, expiry in the return, the activity log, the comma in English, numbers of another warehouse, and others | Fixed, tried again by QA |

For the leader to decide: on a transfer, "Choose what expires first" takes batches that have expired already, because they may be moved.

## Not checked

A real scanner and phone, browsers other than Chrome, e-invoices of tracked goods with ZATCA, a history of more than 200 documents, and the migrations on a large live database. The limits of 2,000 numbers on a line and 5,000 on a document are tested, and 2,000 numbers post in about a second on the test machine.
