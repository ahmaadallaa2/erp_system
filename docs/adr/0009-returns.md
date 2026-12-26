# 0009. Returns of invoices

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md) · [ADR-0008](0008-vat-and-discounts.md)

## Context

The ERP could only cancel a whole invoice. A trading company takes back a part of an invoice every day, often after it was paid, and must write a credit note for it.

## Decision

1. **One document for both sides**, in its own app `returns`: a return names lines of one posted invoice and a quantity of each. There is no return without an invoice.
2. **The invoice remembers what came back**, in `returned_amount` and `returned_tax`, and each line in `returned_quantity` and `returned_net`. What is due, and sales as a measure, come from these columns, so every list, dashboard and tool needs one formula (`NET`, `LINE_NET`, `DUE` in `core/models/pricing.py`).
3. **Sales go down on the day of the invoice; the ledger and the VAT return go by the day of the return.** A cancelled invoice already works this way (finding F-10 of the dataset), so the two measures keep the same meaning.
4. **A paid invoice frees its payment.** The excess goes back to the newest allocations, never into a negative amount due. The credit is then used for another invoice or paid back with a refund.
5. **A posted return is final**, like the credit note that ZATCA receives. A mistake is corrected with a new invoice.

## Consequences

- Sales of a past month change after a return, as they do after a cancellation. The income statement of that month does not.
- For a dataset without returns the new columns are 0, and every figure is as before.
