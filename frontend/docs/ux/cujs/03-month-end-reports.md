# CUJ 03: Read month-end reports and trace a figure

**Actor:** Accountant, accounting manager or auditor. Company admins also have access
(`ROLE_ACTIONS["accounting.reports.view"]`).
**Platform:** Desktop web, 1280px and wider.
**Frequency:** Monthly and quarterly close; ad hoc for audits.

## Goal

Check that the books balance for a period, read profit and the financial position, and trace any
figure back to the invoice it came from.

## Preconditions

- Signed in with a reports role.
- Posted journal entries exist in the period.

## Steps

1. Open Accounting.
2. Pick the period: a month, a quarter, the year to date, or a custom range.
3. Read the trial balance and confirm debit equals credit.
4. Read the income statement for the same period.
5. Read the balance sheet as of the period's end.
6. Open the general ledger for one account, read its opening balance, movements and closing balance.
7. Open the invoice behind a ledger line.

## Success criteria

- The chosen period carries across the four tabs.
- Quarter, year to date and custom range are one or two clicks away, not twelve separate months.
- The ledger never shows a running balance that mixes accounts.
- Every reference (invoice number) in the ledger is a link to that invoice.
- Arabic and Latin account and partner names read correctly in RTL cells.

## Failure states to handle

- No entries in the period: empty state that names the period.
- Unbalanced trial balance: shown clearly, with the difference.

## Out of scope

Closing periods, exporting to Excel or PDF (worth adding later).
