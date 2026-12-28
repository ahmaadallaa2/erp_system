# 1 Introduction

## 1.1 Background

An ERP system records what a company sells, buys, stores, pays and owes. The value of these records lies in the questions they can answer: what did we sell last month, who owes us the most, what is about to run out. In a small or medium company the person with the question is an owner, a branch manager or an accountant, and not a data analyst. Reports with fixed forms answer some of these questions. Business intelligence tools answer more, for people who can model data and build dashboards.

Large language models have renewed the interest in asking a database in natural language (Katsogiannis-Meimarakis & Koutrika, 2023; Liu et al., 2025) and in turning a question into a chart (Shen et al., 2023; Zhang et al., 2024). The usual approach lets the model write a query. For the accounts of several companies in one database, that puts correctness and access control into the hands of the least reliable part of the system.

## 1.2 Problem

People who use an ERP every day, and are not trained in reporting, cannot ask its posted data a question and get a figure they can trust, with a chart that fits it. Three things make this hard:

1. **Trust.** A fluent answer with a wrong number is worse than no answer.
2. **Access.** Two people who ask the same question may be allowed to see different data. The answer has to respect the company, the branch and the role of the person who asks.
3. **Language.** The users write Arabic, often in dialect, and mix in product names in English.

## 1.3 Aim and research questions

The aim is to design, build and evaluate a conversational analytics and visualization subsystem for the Wethaq ERP that gives authorized users grounded figures, without giving the language model access to the database.

- **RQ1.** How accurately does an assistant that is limited to tools answer operational questions, compared with gold answers that were validated independently, on a controlled synthetic dataset?
- **RQ2.** How often does the automatic visualization choose a suitable chart, table or key figure?
- **RQ3.** Which failures dominate (wrong tool, wrong parameters, attempts to read other data, invented numbers, ambiguous questions), and how well does the system refuse or ask back?

The proposal has two more questions, on forecasting (RQ4) and anomaly detection (RQ5). Both were optional and bound to a decision in week 11 of its plan. **They are not answered in this report.** Section 9.5 says why.

## 1.4 Objectives

| Objective of the proposal | Where it is |
| --- | --- |
| O1 Catalog of read-only tools | 13 tools; sections 4.3 and 5.2 |
| O2 Pipeline from question to grounded answer | Sections 4.2 and 5.1 |
| O3 Automatic visualization | Sections 4.5 and 5.4 |
| O4 Benchmark and harness | Chapter 7. Built; the run is pending |
| O5 Data readiness | Chapter 6 |
| O6 Documentation | This report and `docs/` |
| O7, O8 Forecasting, anomaly detection (optional) | Not done; section 9.5 |

## 1.5 What existed and what is new

The split was approved with the proposal (sections 1.2 and 5.3) and is kept in the repository: the new backend code lives in folders of its own.

| Existing ERP: prior work, not claimed | Graduation contribution |
| --- | --- |
| Sales, purchases, stock and accounting: documents, posting services and their APIs | The analytics agent: plan, validation, execution, grounding, traces (`backend/apps/analytics_agent/`) |
| Dashboard and financial report endpoints | 13 read-only tools over these services, with the permissions of the asking user |
| Sign-in, companies, branches and roles, including the names of the roles AIUser and AIAdmin | The use of these roles for asking and for reading traces |
| Question answering over uploaded documents (`ai_assistant`) | A separate path for structured data. The document assistant was not changed and is not evaluated |
| The React application and its pages | The page Ask Wethaq, its charts and its sources panel; the question log for AI administrators |
| No dataset for experiments | The synthetic data generator, the dataset `wethaq-syn-v1`, the benchmark, the gold answers and the harness (`backend/evaluation/`) |

Two further groups of code are in the repository, and the reader should not mistake them for results of the project:

- **Purchase decisions** (`backend/apps/purchase_decisions/`): a page that proposes what to buy within a budget and later compares the outcome. It is **an extension beyond proposal v2.1**. It has its own small backtest and is not part of the evaluation in chapter 8. Section 5.7 describes it.
- **Other product modules**, such as VAT, returns, e-invoicing, payroll and owners. They belong to the product and not to the graduation scope (ADR-0007). They are off until a company uses them, and the evaluation runs on data without them.

## 1.6 Team

| Member | Work on this project |
| --- | --- |
| Ahmed Alaa Mahmoud Abdeldayem | *to be filled in by the team* |
| Ahmed Tamer Eldeeb | *to be filled in by the team* |
| Abdelrahman Gamal Abdelmenam Ismail | *to be filled in by the team* |
| Amr Gabr Mohamed Ahmed | *to be filled in by the team* |

## 1.7 Structure of the report

Chapter 2 places the work among related research. Chapters 3 to 5 give the requirements, the design and the implementation. Chapter 6 describes the data, chapter 7 the method of the evaluation and chapter 8 its results. Chapter 9 discusses the limits, chapter 10 ethics and privacy, and chapter 11 concludes.
