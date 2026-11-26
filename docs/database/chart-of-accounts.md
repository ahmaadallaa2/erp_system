# Standard Chart of Accounts (Seed)

Source: `apps/accounting/services/chart_of_accounts_seed.py` `STANDARD_CHART_OF_ACCOUNTS`.

Seeded per company (also referenced by migration `0005` path in accounting app). Posting services resolve accounts by **code**, not by product income/expense FKs.

| Code | Name | Type | Postable |
| --- | --- | --- | --- |
| 1000 | Assets | asset | No |
| 1001 | Bank | asset | Yes |
| 1002 | Cash | asset | Yes |
| 1003 | Accounts Receivable | asset | Yes |
| 1004 | Inventory | asset | Yes |
| 2000 | Liabilities | liability | No |
| 2001 | Accounts Payable | liability | Yes |
| 3000 | Equity | equity | No |
| 3001 | Owner Capital | equity | Yes |
| 4000 | Income | income | No |
| 4001 | Sales Revenue | income | Yes |
| 5000 | Expenses | expense | No |
| 5001 | Cost of Goods Sold | expense | Yes |
| 5002 | Operating Expenses | expense | Yes |
| 5003 | Purchase Expenses | expense | Yes |

Complete list = 16 accounts in `STANDARD_CHART_OF_ACCOUNTS` (source of truth above).
