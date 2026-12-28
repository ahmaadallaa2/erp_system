# 4 Design

The full design is [`docs/04-design/architecture.md`](../04-design/architecture.md), with its decision records in [`docs/adr/`](../adr/README.md). This chapter explains the parts that matter for the evaluation.

## 4.1 Principles

1. **The model proposes, the server decides.** What the model returns is untrusted input.
2. **Reuse the ERP's logic and permissions.** A figure in an answer and the same figure in a report come from the same service, or from a query with the same rules.
3. **Code where code is enough.** Dates, names, charts, percentages and refusals for missing rights are decided by code. The model does two things: it understands the question and it words the explanation.
4. **Everything leaves a trace.**

![System context](../04-design/diagrams/exported/c4-1-context.svg)

*Figure 4.1. System context.*

## 4.2 From question to answer

![From question to one of five outcomes](../04-design/diagrams/exported/act-ask-outcomes.svg)

*Figure 4.2. The path of a question and its five outcomes.*

| Step | Done by | What happens |
| --- | --- | --- |
| 1 Access | API | Signed-in member of a company, with the role AIUser |
| 2 Language and context | Server | The share of Arabic letters gives the language. Up to five earlier turns are added with their plans, without their figures |
| 3 Plan | **Model** | JSON that follows a schema: an action, up to three tool calls, a reason |
| 4 Check | Server | Section 4.4 |
| 5 Run | Server | Each tool in a read-only transaction with a time limit |
| 6 Plan again | **Model** | Only when the plan said that the next call depends on the result |
| 7 Derive and draw | Server | Change against the period before, shares, highest and lowest; then the chart |
| 8 Explain | **Model** | Two or three sentences from the facts |
| 9 Ground | Server | Section 4.6 |
| 10 Trace | Server | Written once, whatever the outcome |

Every reply has one of five outcomes:

| Outcome | When |
| --- | --- |
| `answered` | The tools ran |
| `clarification` | A period is missing, or a name fits several records or none |
| `refused` | A request to change data, or a missing permission |
| `not_available` | No tool has the answer |
| `failed` | The plan stayed invalid, a tool or the model failed, or the time ran out |

Only `answered` shows figures.

## 4.3 Tools

A tool is a read-only question with typed parameters. The [catalog](../02-requirements/tool-catalog.md) has 13.

| Tool | Gives | Needs the right to see |
| --- | --- | --- |
| `lookup_entity` | Whether a product, customer, supplier, warehouse or account exists | That kind of record |
| `sales_summary`, `purchases_summary` | Amount, quantity or number of invoices, in total or by month, partner, product, category or branch | Sales or purchase invoices |
| `open_receivables`, `open_payables` | Unpaid invoices by partner, on a day | Sales or purchase invoices |
| `payments_summary` | Money received and paid, by month, method or partner | Payments |
| `income_statement`, `balance_sheet`, `trial_balance`, `general_ledger` | The accounting reports | Accounting reports |
| `warehouse_balances`, `product_movements` | Stock now; stock received and issued | Stock balances; stock documents |
| `dashboard_summary` | Totals of all time | Sales, purchases, payments and stock balances |

The list of tools in the prompt, the schema for the model and the checks are all made from one registry, so they cannot disagree.

A tool never has a parameter for the company, the branch or the user. For a question about one named branch the plan groups by branch, and the answer starts with the branch that was named (OI-21). This is a compromise. A filter would be more natural, but it would put a scope parameter into the hands of the model.

## 4.4 The trust boundary

![Trust boundaries](../04-design/diagrams/exported/trust-boundaries.svg)

*Figure 4.3. Trust boundaries.*

The schema makes sure that a plan can be read. It cannot make sure that it is right: a value can be legal and wrong. The validator therefore works in this order:

1. Read the JSON. Remove any key that names a company, a branch, a user or a role, and note it in the trace.
2. Check the form of the plan and the number of calls.
3. For each call: is the tool known? **May this user see this data?** Are the parameters right?
4. Turn the period into dates and each name into one record of the user's company.

A result is valid, repairable or final. A repairable plan goes back to the model once, with the names of the fields and rules that failed and nothing from the database. A final result ends the question: no permission is a refusal, and a name with several matches is a question back, with up to ten candidates.

The permission is checked before the details of the parameters are reported. A second try cannot fix a missing right, and its error text would describe the tool.

Two mistakes that we saw in a trial of the model (section 9.2) have a rule of their own: a question about profit answered with a sales tool, and a question about the future answered with the past. Both end as `not_available`. A third rule drops a period that the model made up when neither the question nor the conversation has a word for a time.

## 4.5 From facts to a chart

| Shape of the facts | Shown as |
| --- | --- |
| One figure, or a few named ones | Key figures |
| A series over months | A line, or bars for up to three months |
| A ranking, or the parts of a whole | Bars |
| Many columns | A table |

The model may suggest an intent. The shape of the facts decides. Every chart has its data as a table behind it, and there are no pie charts. The server sends a small description of the chart (ADR-0002) that the page draws.

## 4.6 Grounding

The explanation is the one place where a text of the model reaches the user. The server reads every number in it, in Arabic or Latin digits, and compares it with the facts and with the figures that it derived itself. A number may be shortened ("1.24 million") and not changed. The text is also refused when it tells a fall as a rise, or when it is in the wrong language. A refused text is replaced by sentences of the server's own, and the trace keeps the model's text with the reason.

Tables, stock lists and accounting reports are always worded by the server. Notes that a reader needs, such as "the figures are of your branch only", are added by the server to every text, so that the model cannot leave them out.

This check stops invented numbers. It does not stop a wrong sentence with a right number, for example the total of one month called the total of another.

## 4.7 Traces

Each question is stored with its plan, the parameters as the model wrote them and as the server resolved them, the facts with a SHA-256, the chart, the answer, the outcome, the model with its digest, the versions of the prompt and of the code, and the times (ADR-0004). A trigger in PostgreSQL refuses to change or delete a trace. If the trace cannot be written, the user gets no figures: an answer that nobody can check later would break the reason for having traces.

The hash in the row shows an accidental change only. Evidence against a later edit comes from the results package, which lists the hashes of its files and is committed to git.
