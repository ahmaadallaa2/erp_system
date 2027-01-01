# 0026. Posting the stock document is what moves a serial number or a batch

Date: 2026-12-31
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [FEAT-007](../05-features/FEAT-007-serials-and-expiry/requirements.md) · [ADR-0023](0023-locks-of-documents.md) · `backend/apps/inventory/services/lots.py` · `backend/apps/notifications/daily.py`

## Context

- Seven kinds of documents move stock. All of them end in `StockService.post_transaction`, which locks the balance of each product.
- A serial number is one piece: it must not be in two warehouses, nor be sold twice, also when two users post at once.
- Most products have no numbers, and a company with such products must see no change.
- Something has to look at the dates every day, and the servers of our clients have no scheduler that we may count on.

## Decision

1. **Three tables.** `StockLot` is a serial number or a batch of one product. `LotBalance` says how much of it a warehouse holds. `MovementLot` says what each posted line moved, and is the history. `StockBalance` stays the only truth about quantities, and cost stays the average.
2. **A draft names numbers in a JSON field of its line (`lots`), and nothing else happens.** Posting the stock document reads them, checks them and moves them, under the lock of the stock balance. No other place moves a number.
3. **The database refuses what must never be.** A unique constraint lets a serial number have a quantity in one warehouse only, and a check keeps it at one piece.
4. **A cancellation reads `MovementLot`, not the lines**, so it gives back exactly what left, also when the system had chosen the batch.
5. **`tracked_on` says when people write the numbers.** `both`: always. `in`: on receipt; when goods leave, the batch that expires first goes by itself, and the line shows which one. `out`: only when goods leave (a guarantee), so no warehouse is known to hold them, and a number still leaves once. `in` is for batches only: a piece that leaves without its number would stay in stock on paper and could be sold again.
6. **Goods from before the product was tracked have no number**, and `held minus named` is how many they are. New documents ask for numbers, so these goods are numbered first (`name-stock`): nothing moves, and the activity log says who did it. Cancelling an old document still takes them without one.
7. **An expired batch is not sold, but it can leave** by an issue, a transfer, or back to the supplier. When only expired goods are left, the sale is refused; it does not take them without a batch. The day is that of the invoice.
8. **The once-a-day step.** `DailyCheck` keeps the last day for each company. The first request of the day for notifications claims the day and does the steps; `manage.py daily_checks` does the same where a scheduler exists. A step that fails is logged, and stops neither the others nor the request. Cheques and documents of employees will use the same list of steps.

9. **The way of tracking keeps the meaning of the history.** It does not change while numbers are in stock, a product with serial numbers does not become one with batches or the other way, and one whose numbers were written on receipt keeps writing them there. The change and a posting lock the same rows, and each reads the product again after its lock.
10. **A stock document has a link to its invoice** (`sales_invoice`, `purchase_invoice`). Before, only the text of `reference` said it, and a person may write anything there. Migration `inventory.0012` gives it to older documents, by the notes that the services wrote.
11. **`sn-1` and `SN-1` are one number** (`StockLot.key`), Arabic digits are kept as 0 to 9, and characters that nobody sees are refused.

## Consequences

- The numbers of a line are read and written together, so ten and two hundred take the same number of queries. A line names at most 2,000 and a document 5,000.
- A company where nobody opens the app gets no message that day. The next person to open it does.
- If a step fails, it is not tried again on the same day.
- The tracking of a product cannot change while numbers of it are in stock.
- The JSON of a draft is not a foreign key: a number that has left since is refused when the document is posted, with its name.
- A return without the goods does not say which serial number came back.
- A piece that came back while its product was not tracked keeps no number, and the old one is not written on it again: nothing says that it is the same piece.
- When a count finds as many pieces as the books but another serial number, the count changes nothing. An issue and a receipt correct it.
- A batch is one for the whole company: a user of one branch does not change its dates while another branch holds some of it.
- The page of the differences of stock (FEAT-006) does not compare the numbers with the balance. `unnamed` is where such a difference would be seen.

## Alternatives considered

- **A balance for each batch in place of the balance of the product.** Every report, count and tool that reads `StockBalance` would change.
- **A table for the numbers of a draft.** Six kinds of lines would need six tables or a generic key, for rows that mean nothing until the posting.
- **Cost by batch.** The books and the profit reports use the average cost (ADR-0024), and two methods in one company would not agree.
- **Celery or cron for the daily step.** It is another service to install and watch at each client, for one query a day.
