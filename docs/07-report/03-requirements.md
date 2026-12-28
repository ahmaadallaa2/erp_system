# 3 Requirements

The full specification is the SRS ([`docs/02-requirements/srs.md`](../02-requirements/srs.md), version 1.0, frozen on 4 December 2026) with the tool catalog. This chapter gives what the reader needs for the rest of the report.

## 3.1 Users

| User | Roles in the ERP | Asks about |
| --- | --- | --- |
| Owner, general manager | CompanyAdmin | Everything, over all branches |
| Accountant, auditor | Accountant, AccountingManager, Auditor | Income statement, balances, ledger, payments |
| Sales, purchasing, stock and branch managers | SalesManager, PurchaseManager, InventoryManager, BranchManager | The work of their own branch |
| AI administrator | AIAdmin | The log of questions |

Everybody who asks needs the role AIUser. That role opens the page; the other roles decide which figures come back.

## 3.2 Constraints

- The model writes no SQL and gets no credentials of the database (C-1).
- The agent changes no record (C-2).
- Company and branch come from the signed-in user only (C-3).
- Real company data never goes to a cloud model (C-4). There is no cloud client in the code.
- The document assistant stays as it is (C-5).

## 3.3 Functional requirements

| Group | Requirements | In short |
| --- | --- | --- |
| Asking | FR-01 to FR-05 | Arabic and English; reply in the same language; follow-up questions; relative dates and names resolved by the server |
| Planning and checking | FR-06 to FR-10 | A structured plan; only known tools; every parameter checked; scope from the model ignored; at most three calls |
| Answering | FR-11 to FR-17 | The user's own rights; read-only execution; every number from the facts; refuse writes; ask back when the question is ambiguous; fail openly; say when something is not available |
| Showing | FR-18 to FR-22 | A chart class by rules; a table behind each chart; right-to-left; a short explanation |
| Accounting for it | FR-23 to FR-26 | Sources with each answer; a trace for each question; a log for AI administrators; no access without the role |
| Data and evaluation | FR-27 to FR-33 | A repeatable dataset with ground truth; 40 to 60 questions; a harness with two baselines; gold answers that the agent never writes |

## 3.4 Non-functional requirements

Security and isolation come first: no SQL from the model (NFR-01), no secrets in prompts or traces (NFR-02), questions treated as untrusted text (NFR-03), and no data of another company (NFR-04). Limits of time are 10 seconds for a tool, 60 for a call of the model and 120 for a question (NFR-07). Runs have to be repeatable (NFR-10) and traces append-only (NFR-11). The demo has to run without a GPU (NFR-12), so the times that count are those of a CPU.

There is no target for latency. The proposal asks for the distribution, with the hardware beside it (D12).

## 3.5 Out of scope

Forecasts and anomaly detection (optional, not done), profit per product or customer (a sales line stores no cost, assumption A-3), questions that mix documents and figures, and any writing action. The system has to say so when it is asked for one of these (FR-17), and the benchmark checks that it does.

## 3.6 Two right answers to one question

Some words have more than one correct figure in an ERP (assumption A-6). "What customers owe" can be all sales minus all receipts, or the unpaid part of the open invoices; the two differ by the payments that are not yet matched to an invoice. "Purchases" can include shipping or not. The system names the measure it used, and the questions of the benchmark are worded so that only one measure fits.
