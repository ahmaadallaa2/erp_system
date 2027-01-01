# FEAT-007: serial numbers and expiry dates

| | |
| --- | --- |
| Stage | Approved by the leader on 2026-12-31, with the scope of phase 4 of his message |
| Decisions | [decisions.md](decisions.md) · [ADR-0026](../../adr/0026-serial-numbers-and-batches.md) |
| Verification | [verification.md](verification.md) |

A product is not tracked until somebody says so, and its documents then ask for nothing more than before.

## Requirements

| ID | The system shall | Accepted when |
| --- | --- | --- |
| R01 | track a product by serial number, or by batch with a production and an expiry date | The choice is on the product. It cannot change while numbers of the product are in stock, nor into a kind that its history does not fit |
| R02 | ask for the numbers on receipt, on issue, or on both. Serial numbers: on issue or on both | Posting refuses a document that names too few or too many |
| R03 | follow them through purchase, sale, return, transfer, count, manual documents and cancellation | A cancelled document gives back exactly the numbers that it moved |
| R04 | never hold a serial number in two places, and never sell one twice | Also when two users post at the same moment. The database refuses it as well |
| R05 | suggest the batch that expires first, and refuse to sell one that expired before the day of the invoice | A product whose batches are written only on receipt takes the first one by itself |
| R06 | tell people before a batch expires | One message for a warehouse, on a day when another batch comes near its date, as many days before as the company chose (30) |
| R07 | show where a number is and the last 200 documents that moved it | A document opens from the history only for a user who may read it |
| R08 | give numbers to goods that were in stock before the product was tracked | Quantities, cost and the books stay as they are |

## Access

| Action | Permission |
| --- | --- |
| Tracking of a product | Whoever may change products |
| Numbers on a document | Whoever may write that document |
| The page of the numbers, their history, and what a warehouse holds | `inventory.stock_balance.view`, in the branch of the user |
| Correcting the dates of a batch, and numbering the current stock | `inventory.stock_balance.edit`: CompanyAdmin, InventoryManager |
| The message before a batch expires | Whoever may make stock documents (`inventory.stock_transaction.create`) in the branch of the warehouse |
| Days of notice | Whoever may change the company |

The supplier or the customer in the history is shown only to a user who may read that invoice or return, in its branch.

## Out of scope

- Cost by serial number or by batch. The stock keeps its average cost.
- Numbers on quotations and purchase orders: nothing moves with them.
- Import of numbers from Excel. They are pasted, one on each line.
- A place for the numbers on the e-invoice.
