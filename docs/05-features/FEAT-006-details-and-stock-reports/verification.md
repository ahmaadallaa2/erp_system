# FEAT-006: verification

Commit `0a6260f`, 2027-01-01.

## The frozen dataset

A copy of the full dataset `wethaq-syn-v1`, migrated with this code: the fingerprint matches the manifest, and `verify_tools` finds 138,991 equal figures.

## Review and security (stages 6 and 8)

Every finding is fixed. None of them stays open.

| Found by | Finding | State |
| --- | --- | --- |
| Review | Cancelled documents and returns counted as receipts in the age of the stock | Fixed, tested |
| Review | The age of the stock read every movement of a product one by one | Fixed: one query reads them, tested |
| Review | Goods moved between two warehouses of a branch became new again | Fixed, tested |
| Review | A detail could be deleted while a product was given it | Fixed: the detail is locked while it is written |
| Security | Who supplies a product could be read without the cost permission, also from a change of many prices | Fixed: it needs `inventory.cost.view`, tested |
| Security | A detail with the name of a field could hide a change in the activity log | Fixed: details have a prefix of their own, tested |
| Security | A deleted customer could be sold to, though their sales were stopped | Fixed, tested |
| Security | Deletions left no trace in the activity log | Fixed, tested |

## QA (stage 7)

Verdict: CHANGES NEEDED, with two Majors and seven Minors. The main ones were goods sent back to a supplier in the age of the stock, and barcodes on narrow labels that a scanner could not read. Long names on labels and the searches by barcode were among the Minors. All are fixed but one Minor. **The fixes were tested by whoever wrote them, and not by QA again.**

Open, Minor: whoever types a reference that begins with `REV-` on a manual stock document has it taken for a reversal in the age of the stock. Nothing else reads it.

## Not checked

Printing on paper and reading a label with a real scanner, label printers, browsers other than Chrome, and the migrations on a large live database.
