# 0015. Employees, advances and the monthly payroll

Date: 2026-12-27
Status: Accepted
Deciders: Ahmed Alaa (Team Leader)
Related: [ADR-0007](0007-complete-erp-beside-the-evaluation.md), [ADR-0014](0014-owners-and-profit.md)

## Context

Small companies keep salaries in Excel and advances in a notebook. Then nobody is sure who approved an advance, how much of it is left, or why a salary was less this month. In the system, salaries were one manual expense without names.

## Decision

1. **Its own app, `apps/payroll`.** It posts through `write_entry`. A company without employees sees no difference.
2. **A salary holds from a month on.** A raise is a new row, so old months keep the old salary. A payroll copies the salary it used.
3. **An advance goes through four steps**: asked, approved, paid, paid back. The branch manager may ask, only CompanyAdmin approves, and the accountant pays. A rejection needs a reason.
4. **One payroll for each branch and month**: written, sent, approved, paid. The approver may send it back with a note. Every addition and deduction says what it is for.
5. **A month counts as 30 days.** Whoever joined or left inside the month gets the days between, and the days can be changed.
6. **Instalments are proposed by the server**: the monthly instalment, at most what is left and at most the salary. The last month of an employee takes the whole balance. The person who writes the payroll may change it, never above the balance.
7. **Limits of the labour law are warnings.** An instalment above 10% of the wage, or deductions above half of it, are shown and not refused, because written consent or the court may allow more.
8. **Salaries are private.** A branch manager sees names and advances, and no salary.

| Step | Debit | Credit |
| --- | --- | --- |
| Pay an advance | Employee advances (asset) | Cash or bank |
| Repay in cash | Cash or bank | Employee advances |
| Approve a payroll | Salaries and wages (expense): due + additions - deductions | Salaries payable: net, and employee advances: instalments |
| Pay a payroll | Salaries payable | Cash or bank |

The three accounts are created at the first use. The entry of the salaries is dated on the last day of the month, or today when the month is not over.

## Consequences

- Corrections go backwards: cancel the payment, then the payroll. Cancelling a payroll puts its instalments back. A payroll whose advances were touched by a later month is cancelled after that one.
- The labour law figures come from the Ministry of Human Resources ([wage deductions](https://hrsd.gov.sa/en/knowledge-centre/articles/311)). A company outside Saudi Arabia has other rules.
- Not included: GOSI, end-of-service benefits, overtime by the hour, attendance, bank transfer files (WPS), paying part of a payroll, and sign-in for employees.
- An employee who moves to another branch keeps old advances in the books of the old branch.
