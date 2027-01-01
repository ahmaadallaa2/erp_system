# FEAT-005: verification

## The frozen dataset

A copy of the full dataset `wethaq-syn-v1`, migrated with this code: the fingerprint matches the manifest, and `verify_tools` finds 138,991 equal figures.

## Review and security (stages 6 and 8)

First verdicts: CHANGES NEEDED. Code review: PASS on the second round, with four Minors that are fixed since. Security: the two Blockers of its second round are fixed, and the code reviewer ran the same attacks on the fix and found them refused.

| Severity | Finding | State |
| --- | --- | --- |
| Blocker | A seller went around locked prices and the lowest price: a discount on a new invoice, another customer or product on a line, a quotation for a friend, an old factor | Fixed. The rules look at the goods and the customer again. Each way has a test |
| Blocker | A tiny quantity, or one cent more at a time, hid a price under the lowest one | Fixed. Prices are compared without rounding. Tested |
| Major | A typed price stayed when the unit of the line changed, and a late suggestion replaced a typed price | Fixed, tested in the form |
| Major | A draft quotation that is saved again took the factor of today | Fixed, tested |
| Major | A change of many prices could be lost when a unit was saved at the same moment | Fixed, tested with two requests at once |
| Minor | History without the name of a deleted unit, prices that round to zero, deletions without a trace, large drafts, and others | Fixed |

## QA (stage 7)

Verdict: CHANGES NEEDED, with two Majors. All money, stock, VAT and profit figures that were worked out by hand are equal to the system. A company that does not use the feature got the same figures as before in 785 replies for 8 users.

| ID | Severity | Finding | State |
| --- | --- | --- | --- |
| M1 | Major, older | Two products can have the same barcode | A new barcode that another product has is refused. Products that share one from before can still be saved |
| M2 | Major | A scanned carton on a transfer request moved one piece | It is written as its pieces, tested |
| m1 | Minor | A scanned carton in "Add a price" chose the piece | Fixed |
| m2, m3 | Minor | The message of a refused price was under the quantity, and an agreed price got a warning | Fixed |
| m4 | Minor | A lowest price over the sale price stopped all sales | Refused on the product, and the preview of many prices warns of it. Tested |
| m5 | Minor | A typed price drifted when the unit changed and changed back | Fixed, tested |
| m6 | Minor | The open tab was off the screen of a phone | Fixed |

The fixes of the QA findings were tested by whoever wrote them, and not by QA again.

## Not checked

Real ZATCA linking and sending with cartons, a real scanner, paper, browsers other than Chrome, more than about 180 prices in one change (the limit is 5,000), and the migrations on a large live database.
