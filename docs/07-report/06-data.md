# 6 Data

## 6.1 Why synthetic data

The proposal does not count on data of a real company and accepts an evaluation on synthetic data only (D8). Synthetic data has one advantage for this purpose: the right answers can be known exactly. Its disadvantage is as clear. Nothing measured on it shows how the system does on the disorder of real records.

## 6.2 How it is made

The generator (`backend/evaluation/synthetic/`) works in two steps. A planner in plain Python decides every document from a seed. An executor then creates these documents **through the ERP's own posting services** under a simulated clock, so that stock, average costs and journal entries are the work of the real code. Opening capital and monthly expenses are the one exception, because no service existed for them at the time.

The patterns are parameters that can be read: growth, seasons by category, Ramadan and the two Eids, weekends, a few large customers and many small ones, late payers, and a best-selling product that gets no deliveries in one summer. Some cases are planted for the evaluation: similar names, the same customer name in both companies, a product whose name is the start of another name, a month with a loss, and invoices on the first and last day of a period.

## 6.3 The dataset `wethaq-syn-v1`

| | |
| --- | --- |
| Companies | 2: home appliances with three branches (A), office supplies with two (B) |
| Period | Sales from 1 December 2023 to 15 November 2026 |
| Users | 26, with 13 roles between them and different branches |
| Products, partners, warehouses | 256, 365, 7 |
| Sales invoices, purchase invoices, payments | 9,734, 1,751, 10,182 |
| Journal entries | 21,692 |
| "Today" | 15 November 2026, fixed |

The identity of the dataset is a **fingerprint**: a SHA-256 over the business data of 22 tables, written with natural keys such as codes and invoice numbers in place of random identifiers. The same seed gives the same fingerprint on another machine. It was made again several times on different days and on the team's server, most recently on 28 December 2026 from the current code, each time with the same fingerprint, `896f86c2…`.

## 6.4 Ground truth

Next to the dataset lie 17 CSV files with sums by day, month, customer, product, account and more. Sales, purchases, payments and stock quantities were worked out twice: from the plan, before anything was written, and from the database, with queries that do not use the agent. The dataset is refused when one figure differs. Costs and account balances depend on the rounding of the services and come from the database only. The dataset card marks each file.

A profile with 13 checks covers completeness, dates, duplicates, references, stock, the ledger and the separation of the companies. No check failed. One gave a warning: two of nine seasonal effects were further than 30 % from the planned size.

## 6.5 Real data

The proposal describes a procedure for spreadsheets of a real company: written permission, profiling, cleaning, and storage outside the repository. No such data was used. The procedure has not been tried.
