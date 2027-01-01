# FEAT-006: details of products and customers, stock reports, barcode labels

| | |
| --- | --- |
| Stage | Approved by the leader on 2026-12-31, with the scope of phase 3 of his message |
| Decisions | [decisions.md](decisions.md) |
| Verification | [verification.md](verification.md) |

A company that fills nothing in sees empty fields, and gets the same documents and figures as before.

## Requirements

| ID | The system shall | Accepted when |
| --- | --- | --- |
| R01 | keep the part number, brand, country of origin, size, colour, main supplier and maximum stock of a product | They can be typed, imported from Excel, shown as columns and exported |
| R02 | let a company add details of its own to products (voltage, material) | They are on the product form, in the list and in the filter |
| R03 | search by part number and brand, and filter by one detail and its value | Only values that products have are offered |
| R04 | keep the delivery branches of a customer: name, city, address, phone, active | FEAT-011 uses them for delivery |
| R05 | keep categories of partners with names of the company, and filter by them | A category in use is closed, not deleted |
| R06 | stop sales to a customer, and say why if they like | The server refuses a new invoice or quotation, sending or invoicing a quotation, and posting a draft. Paying and returning still work |
| R07 | show what a customer bought, with the last price and date | From posted invoices, without lines that came back whole, in the branch of the user |
| R08 | report the stock over the maximum, on a past day, by age, not sold for some days, and where a balance is not the sum of its movements | Pages, search, order, Excel and print. A value needs `inventory.cost.view` |
| R09 | print barcode labels: what they say, size, copies, on a roll or on A4 | A scanner reads the printed code |

## Access

| Action | Permission |
| --- | --- |
| Details of products, and the names of the company's own ones | Whoever may change products |
| Choosing the main supplier, from a list of names | Whoever may change products |
| Who supplies a product, the filter by it, and the supplier of a change of many prices | `inventory.cost.view`: every role that reads products, except SalesUser |
| Categories and delivery branches of partners | Whoever may change partners |
| Stop or allow sales to a customer | `partners.credit.edit`: CompanyAdmin, SalesManager |
| What a customer bought | `sales.invoice.view` |
| The stock reports | `inventory.stock_balance.view`; the differences need `inventory.stock_transaction.view`. So a sales user can see how a quantity changed between two days |
| Labels | `inventory.product.view` |

## Decisions

- **Age of the stock.** The stock is kept by average cost, not by lots, so the age is worked out: what came in last is taken to be there still, as when the oldest goods leave first. A transfer is a receipt of the warehouse it goes to. A document that was cancelled does not count, and goods that went back to the supplier leave their receipt, and goods that a customer brought back are as old as the stock they came from. The age is of one warehouse: goods that come back to another warehouse than the one that sold them have no receipt there, and count as older. Stock without any receipt counts as older than 180 days, with an unknown date.
- **Stock on a past day has quantities only.** The average cost of that day is not kept, and a value at the cost of today would be wrong.
- **Not sold** looks at the sales of the branch of the warehouse, because an invoice line does not name another warehouse. Goods that came to the branch for the first time within the days are new, and are not listed. Moving them between its warehouses does not make them new.
- **The main supplier** is also the supplier filter of a change of many prices (FEAT-005). A product without one is still found by who it was bought from.
- **Code 128** for every label. It holds letters and digits, and a code of digits only (as EAN-13) is read by a scanner as the same number. The page draws it itself, so there is no new package.
- **The price on a label** is with VAT for a company that charges it, because that is what a buyer pays. It can be turned off.

## Out of scope

Prices or stock by detail (size and colour as variants of one product), labels made by a printer's own language, and a label with a serial number (FEAT-007).
