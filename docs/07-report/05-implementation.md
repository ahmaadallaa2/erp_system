# 5 Implementation

The backend is Django 6 with Django REST Framework on Python 3.12 and PostgreSQL 16. The page is React 19 with TypeScript. The model runs in Ollama 0.40.19 on the team's own machine.

## 5.1 The agent

`backend/apps/analytics_agent/` has about 3,200 lines without its tests and migrations.

| Part | Files | Role |
| --- | --- | --- |
| Contracts | `contracts/` | Types of the plan, the facts and the context of the user |
| Agent | `agent/orchestrator.py`, `validator.py`, `prompts.py`, `plan_schema.py`, `llm_client.py`, `explain.py`, `language.py` | The path of section 4.2 |
| Tools | `tools/` | 13 tools, the registry, the executor, and the rules for dates and names |
| Charts | `viz/planner.py` | From facts to the description of a chart |
| Traces | `models/trace.py`, `services/trace_writer.py`, `migrations/0002_append_only_traces.py` | Three tables and the trigger |
| API | `api/` | Asking, the list of tools, own conversations, and traces for AI administrators |

**The prompt** has the tools, the forms of a period, an order of decisions, a few rules and nine worked examples. It is generated from the registry, and its version is stored with each trace (`plan-4/explain-1`). It says today's date and nothing about the company. The model has temperature 0, a fixed seed, a context of 8,192 tokens and no extended reasoning.

**Budgets.** A question has 120 seconds. Before each call the time that is left is worked out again. When less than five seconds are left, the explanation is not asked from the model and the server words the answer itself.

## 5.2 Tools

Two kinds share one interface. Report tools call the services that the ERP's own pages use. Helper tools are small aggregations with the ORM, needed because the list endpoints return rows and no sums.

Some details decide whether a figure is right:

- Only posted documents count. A line does not go through the manager of its invoice, which hides deleted ones, so the condition is written out.
- The number of invoices cannot be added up over products: an invoice with three products would count three times. The total is a query of its own.
- An open balance on a past day needs the payments up to that day, not the amount that is paid today.
- A ranking with equal values is ordered by code, so that the same question gives the same list.
- A result is cut at 200 rows, after its totals were worked out, and the answer says that it was cut.
- An accountant of one branch sees no central expenses, because they have no branch. The answer says so.

## 5.3 Read-only execution

`tools/executor.py` is the only way to run a tool. It opens a transaction with `READ ONLY` and `REPEATABLE READ`. PostgreSQL then refuses every write, and all statements of the tool see one state of the data (PostgreSQL Global Development Group, n.d.)†. The setting `statement_timeout` limits one statement and not a tool with several, so the time that is left is set again before each statement. No transaction is open while the model works.

Only one file of the agent may open a database cursor, and it holds constant statements. A test searches the source for others.

## 5.4 The page

The page Ask Wethaq (`frontend/src/pages/ask-wethaq/`) shows the answer, key figures, the chart or the table, and a panel with the sources: tools, resolved dates and filters, scope, and the day that the data stands for. Each outcome has its own view. Candidates of a question back are buttons; choosing one continues the stored plan without asking the model again. The charts are our own SVG components and work from right to left. ADR-0013 gives the reasons against a chart library.

An AI administrator can list the questions of the company and open the trace of each.

## 5.5 Tests

The backend has 935 automated tests, run with production settings against PostgreSQL 16; all passed on 28 December 2026. 107 of them are about the agent and 48 about the benchmark and the harness. They run by hand at the moment, because the automatic checks on GitHub do not start (a billing matter).

What the tests cover, among other things: every reason for a question back or a refusal; two companies with customers of the same name; users without a branch; a tool that tries to write; a tool that is too slow; a model that is down; numbers in Arabic digits; and an answer without a trace.

None of these tests uses a real model. A scripted one stands in for it, so that a test gives the same result each time. How well the real model plans is the question of chapter 8.

`manage.py verify_tools` compares the tools with the ground truth of the dataset, without a model, for seven scopes over 36 months and random ranges. On 28 December 2026, on a dataset made again from the current code, all 138,991 figures were equal.

## 5.6 Deployment

Docker Compose starts PostgreSQL, Ollama and the backend on one machine without a GPU. The team's shared server has a GPU for development. Its times are not used in this report (NFR-12).

## 5.7 Purchase decisions: an extension beyond proposal v2.1

A second app answers one question: with this budget, what should I buy? It is not in the proposal, it is not part of the evaluation of the agent, and this report does not claim it as an approved objective.

The owner writes the quantities they would buy **before** a proposal is shown. The system then proposes quantities within the budget, shows three scenarios of demand, records the decision, and later compares it with the real sales. The engine is plain Python without a database or a language model. It draws 1,000 possible courses of demand for each product from the sales of the last 26 weeks, and buys a unit when at least 30 % of the courses need it (ADR-0006).

Its backtest on the synthetic data is in [`backtest/RESULTS.md`](../../backend/apps/purchase_decisions/backtest/RESULTS.md). It compared simple forecasting methods and kept the mean of 26 weeks, because none of the others had a lower error. Two sentences of that report matter most: the limits were set after a first look at the same data, so the check on 2026 is not a blind test; and the figures say that the engine works as designed, not what it is worth to a real company.
