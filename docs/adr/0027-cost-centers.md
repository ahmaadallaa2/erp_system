# 0027. A cost center is on the journal line, and a document gives its own to the whole entry

Date: 2026-12-31
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [FEAT-008](../05-features/FEAT-008-cost-centers/requirements.md) · [ADR-0009](0009-returns.md) · `backend/apps/accounting/services/cost_centers.py`

## Context

- Companies ask what a project or a department earned. The income statement knows accounts and branches only.
- Every figure of the reports comes from posted journal lines (`posted_items`).

## Decision

1. **The journal line has the center** (`JournalItem.cost_center`), because the reports are made of lines. Invoices, expenses and payments have a field of their own, and posting gives it to every line of the entry, also to those of the balance sheet, so the ledger of a project shows its receivables and payments too.
2. **What takes a document back uses the center it had.** A cancellation copies the center of each line, and a return takes that of its invoice, also when it was closed since.
3. **A center may have others under it and be used itself.** The report shows what was charged to the center (`own`) and that with everything under it (`total`). The sum of all `own` and of what has no center is the income statement.
4. **An account can ask for a center** (`requires_cost_center`). It is checked where a person can choose one: invoices, expenses, payments and manual entries. Returns, cancellations, payrolls, stock documents and distributions are not refused, because nobody could answer the question there.
5. **A wrong center is corrected with a manual entry** on the same account: debit one center, credit the other. A posted document does not change. An account that asks for a center lets a line without one pass when it only takes out of what the account really has without a center, and the same entry gives it to one. For such corrections a manual entry may name a closed center; documents may not.
6. **An account asks only while there is a center to choose.** The setting needs an open center, and the last open one is neither closed nor deleted while an account that can be posted to asks.

## Consequences

- "Without a cost center" may have figures on an account that asks for one: from before it asked, or from a payroll.
- With a center chosen, the ledger shows no opening and running balance, as with a partner: the balance of an account is not that of a center.
- One more column on the largest table, empty for whoever does not use it.

## Alternatives considered

- **Reading the center from the document of the entry.** Manual entries have no document, and one entry could not have two centers.
- **Only the lowest centers can be used.** A company would have to add "general" under each group, and move old lines when a center gets its first child.
- **Refusing a payroll without a center.** It would stop salaries because of a setting made elsewhere.
