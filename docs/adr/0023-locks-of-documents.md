# 0023. A document is locked before its status is checked

Date: 2026-12-31
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: ENG-01 in [`05-features/README.md`](../05-features/README.md) · `backend/apps/core/services/locks.py`

## Context

- Sales invoices, purchase invoices and payments checked `status` on a row that was read before the transaction. Two requests at the same moment posted or cancelled one document twice.
- Changing a draft saved every column, `status` too. A change that ran beside the posting made a posted document a draft again, after its stock and its entry were written.
- Services that did lock used a full row lock. PostgreSQL checks a foreign key when the transaction ends and then needs to share the row it points to. So a step that held a cash account, a customer or the company, and waited for the next entry number, blocked the document that had this number: a deadlock, and one of the two answered 500.

## Decision

1. **The order is always: open a transaction, lock the document, check its status.** It holds for posting, approving, cancelling, changing and deleting, and for the lines of a draft. `core/services/locks.py` has `lock` for a document that was read before, `lock_by_id` for a service that gets an id, and `lock_line` for a line.
2. **Locks leave room for foreign keys** (`FOR NO KEY UPDATE`, `no_key=True`), on documents and on what they share: the cash account, the partner, the company, the product.
3. **What a check adds up is locked too.** A payment that leaves an account locks the account, and a refund locks the partner, so two documents cannot spend the same money.
4. **One order for several rows.** A stock document moves its products in the order of their ids, a transfer locks its two balances in the order of the warehouses, a stock count takes its numbers and then all its balances before it posts, a cancelled payment frees its invoices in one order, and an import locks the records it changes in the order of their ids. A change of the VAT rate holds the company and waits for the drafts, so a posting never locks the company: a new account locks its group, and an e-invoice locks its unit.
5. **The cost of a sale is taken once** and goes to the stock movement and to the entry. The average cost of a product is read again under its lock for each receipt.
6. **A form does not save what it did not change.** Products, partners and the company are read again under their lock before a change is saved: a purchase writes the average cost on the same row, and closing the books writes the closing day. What needs a right of its own (the credit limit, the legal fields, opening the books again) is compared with the row under the lock.
7. **The tests run real requests at the same moment** (`ErpAtOnceTestCase`): the test holds the rows, starts the requests, and lets go when each of them waits. The result does not depend on luck.

## Consequences

- The request that comes second answers `400` with the reason that a second click gets today.
- A product that stands twice on one receipt or purchase now gets the right average cost. Before, the second line forgot the first one.
- The posting still reads the closing day without a lock. A document that passed the check can be saved just after the books were closed (ENG-10).
- Documents of a new feature use `lock`, and their steps get a case in `core/tests/test_at_once.py`.

## Alternatives considered

- **A version number on each document.** It catches the same cases, but every page has to send it, and a refused request has already moved stock that must be rolled back.
- **`SERIALIZABLE` transactions.** No lock to forget, but any request can then fail and has to be tried again, and nothing in the code does that.
