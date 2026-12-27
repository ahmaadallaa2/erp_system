# 0014. Owners, shares and dividing the profit

Date: 2026-12-27
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md)

## Context

A trading company usually has a few partners. They argue about three questions: who paid how much of the capital, what each one took, and how much of the profit is whose. The accounts had one capital account and no names, so the answers were kept in a notebook.

## Decision

1. **Its own app, `apps/owners`.** It reads the income statement of the accounting app and posts through `write_entry`. A company without owners sees no difference.
2. **Two percentages for each owner**: ownership and profit. They often differ, because a partner who works in the company may get more of the profit. Each column adds up to exactly 100.
3. **Shares have a start date and are never overwritten.** A change is a new table from a later day. A profit is divided by the shares of its own period, and a period in which the shares changed must be divided in two steps.
4. **Capital and the current account are apart.** Capital in is at most what the owner agreed to pay. Profit, deposits and withdrawals go to the owner's current account: what the company owes them. It may go below zero, which shows that the owner took more than was due.
5. **Dividing and paying are two steps.** An approved distribution puts each part on the current account of its owner. The money leaves the bank with a withdrawal, later and for any amount.
6. **Nobody divides profit that is not there.** The limit is all net profit up to the end of the period, or up to today when that is less, minus what was divided before. So a loss after the period lowers it.
7. **One person writes, another may approve.** CompanyAdmin and AccountingManager write drafts, only CompanyAdmin approves or cancels, the Auditor reads. The names of both are kept, and drafts that wait appear on the dashboard.

| Step | Debit | Credit |
| --- | --- | --- |
| Capital in | Cash or bank | Capital |
| Capital out | Capital | Cash or bank |
| Owner's deposit | Cash or bank | Owners' current accounts |
| Owner's withdrawal | Owners' current accounts | Cash or bank |
| Approved distribution | Distributed profits (equity) | Owners' current accounts |

Capital uses account 3001 of the standard chart. The two other accounts are created at the first use. The entries belong to the company and to no branch.

## Consequences

- Percentages have four decimals. The parts are whole halalas that add up to the amount: the largest remainders get the halalas that are left.
- Capital that was paid before the company used the system is typed on the owner and makes no entry. The page shows the difference between the books and the owners, so a wrong figure is seen.
- The system does not know the legal reserve, zakat or the rules of a company form. It shows what the books allow, and the owners decide with their accountant.
- Owners are not users: they cannot sign in to see their own account.
