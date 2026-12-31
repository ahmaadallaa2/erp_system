# 0025. A line keeps the unit it was written in, and counts in the unit of the product

Date: 2026-12-31
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [FEAT-005](../05-features/FEAT-005-units-and-prices/requirements.md) · `backend/apps/core/models/units.py` · `backend/apps/sales/services/prices.py`

## Context

- `quantity` of a line is read by stock, costs, returns, quotations, dashboards, Ask Wethaq (`LINE_QUANTITY`), purchase decisions and the e-invoice. All of them add quantities up.
- A company sells by the carton and counts by the piece. A carton of 12 at 100.00 has no price in cents for one piece.
- The price of a sale came from the product and was changed by whoever wrote the invoice.

## Decision

1. **`quantity` stays in the unit of the product, always.** A line in another unit has four more fields: `unit`, `unit_factor`, `entered_quantity` and `entered_price`. They are empty on every other line, so nothing that adds up quantities had to change, and old lines mean what they meant.
2. **The money comes from what was typed**: `entered_quantity` x `entered_price`. `unit_price` is then the nearest price of one piece, for showing. The e-invoice carries the typed quantity and price, because price times quantity has to give the value of the line.
3. **A line keeps the factor of its day.** Changing the factor of a carton later does not change a document. An invoice made from a quotation takes the factor of the quotation.
4. **A conversion that needs more than two decimals is refused**, because the stock cannot hold it.
5. **Returns, counts and transfers are in the unit of the product.** Part of a carton can come back, and a count is of pieces.
6. **The server suggests the price**: the one agreed with the customer, then that of their level, then the usual price of the unit, then that of the product times the factor. In each step the price of the unit itself comes first.
7. **Two rules, and both are off until they are used.** `lock_prices` of the company keeps everyone without `sales.price.edit` at the suggested price and without a discount. `minimum_price` of a product, after every discount, stops who has no `sales.price.below_minimum`. What somebody with the right wrote on a draft stays when another user goes on with it, for the same goods and the same customer: another product, unit, factor, price or customer is checked as a new line, and a discount may not become a larger part of the goods. A price agreed with a customer or a level may be under the lowest price, because whoever wrote it may edit price lists. A branch manager may give a customer such a level, though they may not write a price like that themselves. A price level is a price for everything a customer buys, so giving one needs `sales.price.edit` too.
8. **Changing many prices has a preview and a history.** The preview returns the rows and a token that names exactly them. Applying works the rows out again under a lock and answers `409` when they differ. The record of the change keeps every old and new price, and is not changed or deleted.

## Consequences

- The unit of a unit record does not change once it is saved, and one with documents or prices is closed, not deleted.
- The unit cost of very cheap goods has two decimals: a price that is under 0.01 for the unit of the product is refused.
- A new barcode is on one product or unit. Before, two products could share one, and those that do keep it.
- A report that shows a unit price of a line in cartons must show `entered_price`, not `unit_price`.
- The rules are checked when a line, a discount or a customer is written, not when the invoice is posted: a price that a manager gave would otherwise be refused at the till.
- The activity log has no line for each price that a big change touches. The page Prices has them. A single price, a special price and a unit are in the log.
- A price that a manager gave stays when the seller raises the quantity. Who does not want that writes a special price for the customer.
- A user who may post an invoice is not told that a price on it broke a rule, because the rules are checked while it is written.
- A supplier in the filter of a big change means "bought from them before". FEAT-006 adds the main supplier of a product.

## Alternatives considered

- **`quantity` in the typed unit, with a factor beside it.** Every sum in the system would have to multiply, and one that forgets would be wrong without an error.
- **More decimals for `unit_price`.** The value of a line would still depend on rounding, and the e-invoice and old documents would change.
- **A product for each unit.** The stock of one product would be split over several.
