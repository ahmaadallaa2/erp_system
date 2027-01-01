# FEAT-008: verification

## The frozen dataset

A copy of the full dataset `wethaq-syn-v1`, migrated with this code: the fingerprint matches the manifest, and `verify_tools` finds 138,991 equal figures.

## Review and security (stages 6 and 8)

First round: CHANGES NEEDED, with three Majors: a cost without a center could not be moved to one, two changes of the tree at once could write old values back or make a circle, and an account could ask for a center when there was none to choose. All are fixed and tested. Second round: **PASS** for the code and for security, with five Minors. Those are fixed and tested by whoever wrote them.

## QA (stage 7)

By somebody else than the author, in Chrome and through the API: **PASS**, with four Minors. Every figure of the report was compared with sums of the journal lines that QA made itself. The cases are in [test-plan.md](test-plan.md).

| ID | Finding | State |
| --- | --- | --- |
| F1 | The printed report did not say its period or the total of the company | Fixed |
| F2 | A closed center could not be chosen on a correcting entry | Fixed: closed ones are at the end of the list, and say so |
| F3 | When the list of centers could not be read, the field was missing without a word | Fixed: a message says so |
| F4 | The dialog of a standard account said that only its name can change | Fixed, the text says what stays |

QA did not try these four again.

For the leader to know: an expense that was moved to a center with an entry, and is cancelled after that, leaves the entry there. Whoever cancels it takes the entry back too.

## Not checked

Browsers other than Chrome, a phone, a screen reader, many thousands of centers, and the migrations on a large live database.
