# 0011. Quotations and purchase orders

Date: 2026-12-26
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md) · [ADR-0008](0008-vat-and-discounts.md) · [ADR-0009](0009-returns.md)

## Context

The ERP began at the invoice. A trading company begins earlier: it offers prices to a customer, and it orders from a supplier and waits, sometimes for several deliveries.

## Decision

1. **One document for both sides**, in its own app `orders`, as returns have. A quotation and a purchase order have the same lines, discounts, VAT and life: draft, open, closed.
2. **It moves no stock and writes nothing in the books.** Its invoices do. So Ask Wethaq, the dashboards and the reports do not change.
3. **An invoice is made from an order as a draft**, with the quantities the customer takes or the supplier delivered. The rest stays open. The user goes on from the draft as from any other invoice.
4. **How much of an order is invoiced is read from its invoices each time**, not stored. A draft that is changed or deleted, or an invoice that is cancelled, needs no bookkeeping. For this a product appears once on an order.
5. **An open order does not change.** It goes back to draft while nothing of it is on an invoice.
6. **A purchase order needs a manager's approval**; a sales user sends their own quotations.
7. The prices and discounts of the invoice are those of the order, and the parts of a discount add up to it exactly. The VAT is that of the day of the invoice.

## Consequences

- Receiving goods before the supplier's invoice comes is a draft purchase invoice for now. A goods receipt of its own would need an account for goods received and not invoiced.
- A quotation does not reserve stock.
- The system does not send email. The user prints the document or saves it as PDF.
- `PricedInvoice` and `PricedLine` in `core/models/pricing.py` each got a parent without the fields of returns, so an order shares the arithmetic. Their tables are the same.
