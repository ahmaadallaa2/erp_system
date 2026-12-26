# 0008. VAT and discounts on invoices

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md)

## Context

A trading company in Saudi Arabia adds 15% VAT to its sales, gets back the VAT on its purchases, and sends a return. The ERP had one amount per invoice, no VAT and no discounts, and the dashboards and the tools of Ask Wethaq read that amount as "sales".

## Decision

1. **`total_amount` stays what the partner pays**, now with VAT. Payments, balances, limits and ages need no change. A new column `tax_amount` holds the VAT, and sales as a measure are `total_amount - tax_amount`. For old invoices the column is 0, so no figure changes and no data migration is needed.
2. **`line_total` stays the measure of a line**: after its own discount and after its share of the discount of the invoice, before VAT. The lines always add up to the net amount, so sales by product and sales by invoice are the same number.
3. **The VAT is worked out on the sum of each category**, rounded once, as rule BR-S-09 of ZATCA asks. Adding rounded lines can differ by some halalas.
4. **The category belongs to the product** (`S`, `Z`, `E`), the rate to the company. A line keeps the category and the rate it was written with, so an old invoice never changes.
5. **Prices are before VAT.** Prices with VAT are not supported.
6. **The VAT accounts are created when they are first needed**, and found by a role, not by a code. The seeded chart of accounts stays as it is.
7. **VAT on a purchase is not part of the cost of the goods**, because the company gets it back. It covers shipping and clearance too, which are on the invoice of the supplier.

## Consequences

- A company that does not register sees nothing new, and `wethaq-syn-v1` gives the same figures.
- A supplier's invoice whose VAT was rounded differently shows a difference of some halalas; the return uses the figure of the system.
- Import VAT paid at customs has no document of its own yet. It is written as a manual entry on "VAT on Purchases", and the return then says that the documents and the ledger differ.
