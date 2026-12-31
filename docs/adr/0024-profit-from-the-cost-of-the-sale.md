# 0024. The profit of a sale uses the cost that the sale had

Date: 2026-12-31
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [FEAT-004](../05-features/FEAT-004-sales-reps-and-profit/requirements.md) · [ADR-0009](0009-returns.md) · `backend/apps/sales/services/profit.py`

## Context

- An invoice line stores no cost. `Product.average_cost` is the average of today, so a profit worked out from it changes whenever goods are bought at another price.
- Posting an invoice already writes the cost: the stock document of the sale has it in `StockMovement.unit_cost`, and the entry has its sum on the account of the cost of goods sold. The stock document is linked to the invoice by its number and warehouse only, not by a foreign key.
- A sales user could read `cost_price` and `average_cost` of a product, and the value of the stock on the dashboard.

## Decision

1. **The cost of a line is `unit_cost` of the stock document of its invoice**, for old invoices too. The document is found by the invoice number, the warehouse, the day and the note that the posting writes. When more than one fits (a warehouse moved to another branch, whose numbers repeat, or a person copied the note), the one that was posted with the invoice is taken. What moved stock is goods, whatever the product has become since.
2. **The report is worked out when it is read.** Nothing new is stored on an invoice, so invoices posted before this change have a profit, and there is no second copy of a figure that could differ from the books.
3. **Returned goods take their cost off** at the cost they came back with. Goods that did not come back into the stock keep it: the company has lost them.
4. **A line without a known cost stands apart.** A service, or goods that left at a cost of zero, counts as a sale and stays out of the cost, the profit and the margin. Otherwise it would look like a profit of 100%.
5. **Costs are rounded per document**, as its entry is, and the largest line takes what rounding leaves. So the lines add up to the ledger to the cent.
6. **The report compares itself with the ledger** and shows what stands between them: returns and cancellations, which the ledger counts on their own day (ADR-0009), and entries written by hand on the same accounts. What is left has to be zero, and the page warns when it is not.
7. **Two permissions.** `inventory.cost.view` is for what goods cost, `sales.profit.view` for the report. A user without the first gets `null` in place of a cost in the replies of products, balances, movements and dashboards, and a sales user has neither. **One exception is left:** the inventory tool of Ask Wethaq gives the value of the stock to whoever reads balances, so a sales user who is also an AI user can work out the average cost of a product. The tools were not a part of this work; the leader decides about it (ENG-11).

## Consequences

- The report reads every line of the period. On the frozen dataset the time is written in the [verification](../05-features/FEAT-004-sales-reps-and-profit/verification.md) of the feature. A company with many more invoices would need totals by day.
- A sale with a cost that is wrong in the stock document has a wrong profit, and so has the ledger. The list "Goods without a cost" shows the ones at zero.
- Price levels, units and offers (FEAT-005, FEAT-010) must keep `unit_cost` per base unit, or this report is wrong.
- A sales user no longer sees the value of the stock on the dashboard and in the balances.

## Alternatives considered

- **A cost column on the invoice line.** Simple to read, but old invoices would have none, and it would be a second truth beside the ledger.
- **A foreign key from the stock document to the invoice.** Cleaner than finding it by number, but old rows would have to be filled in by the same search.
- **Profit from the average cost of today.** One query less, and a figure that changes by itself.
