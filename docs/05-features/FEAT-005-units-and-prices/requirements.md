# FEAT-005: units and price levels

| | |
| --- | --- |
| Stage | Approved by the leader on 2026-12-31, with the scope of phase 2 of his message |
| Decisions | [decisions.md](decisions.md) · [ADR-0025](../../adr/0025-units-and-prices.md) |

## Requirements

| ID | The system shall | Accepted when |
| --- | --- | --- |
| R01 | keep several units for a product: unit, factor to the unit of the product, barcode, price | A barcode names one product or unit in the company |
| R02 | take a unit on the lines of sales, purchases, quotations, orders and stock documents | Stock, average cost, counts and every report stay in the unit of the product |
| R03 | keep the typed unit, quantity, price and the factor on the line | A later change of the factor changes no document |
| R04 | refuse a conversion that does not fit two decimals | |
| R05 | keep price levels with names of the company, a price per product, unit and level, and a level per customer | |
| R06 | keep a special price of a product for one customer | It comes before the level |
| R07 | suggest the price on the server | The form takes it, and follows the customer and the unit |
| R08 | let a permission decide who changes the price or sells under the lowest price | Off until the company turns the lock on, or a product has a lowest price |
| R09 | change many prices by category, supplier, percentage or amount: preview, apply, history | What is saved is what was shown |

## Access

| Permission | Roles |
| --- | --- |
| Units of a product, and its lowest price | Whoever may change the product: CompanyAdmin, InventoryManager |
| `sales.price_list.view` | CompanyAdmin, BranchManager, SalesUser, SalesManager, InventoryManager, Accountant, AccountingManager, Auditor |
| `sales.price_list.create`, `edit`, `delete` | CompanyAdmin, SalesManager |
| `sales.price.edit` | CompanyAdmin, BranchManager, SalesManager |
| `sales.price.below_minimum` | CompanyAdmin, SalesManager |

## Every place that reads `quantity`

| Place | What it does with a unit |
| --- | --- |
| Posting and cancelling of sales and purchases, average cost, `StockMovement` | Reads `quantity`: pieces |
| `LINE_QUANTITY`, dashboards, Ask Wethaq, purchase decisions, profit report | The same |
| Value of a line, discounts, VAT | From the typed quantity and price |
| Returns | In pieces. The value is the part of `line_total`, so all parts add up to it |
| Quotation to invoice | Keeps the unit and the factor. A quantity that is not a whole number of hundredths of the unit is refused |
| E-invoice | The invoice has the typed quantity and price. A credit note is in pieces |
| Prints and pages | The typed unit, with the pieces beside it |
| Import from Excel, stock counts, transfer requests | In pieces |

## Out of scope

Price levels with dates (FEAT-010 has offers), prices per branch, and a price by quantity.
