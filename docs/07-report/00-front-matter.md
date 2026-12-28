# Wethaq (وثاق): Conversational Business Analytics and Automated Data Visualization for an ERP System

**Graduation project report, draft 1**

Artificial Intelligence Engineering, New Mansoura University

| | |
| --- | --- |
| Team | Ahmed Alaa Mahmoud Abdeldayem (team leader), Ahmed Tamer Eldeeb, Abdelrahman Gamal Abdelmenam Ismail, Amr Gabr Mohamed Ahmed |
| Supervisor | Dr. Hesham Elkady |
| Submission | 20 January 2027 |

*Cover, declaration and approval pages: to be made from the faculty's template, which the team does not have yet.*

## Abstract

Enterprise resource planning (ERP) systems hold the sales, purchases, stock and accounts of a company, but a person who is not trained in reporting often cannot get a figure out of them without help. This project adds a conversational analytics subsystem to Wethaq, an existing multi-company, multi-branch ERP. A user asks a question in Arabic or English and receives figures from the ERP, a chart or a table, and a short explanation.

A language model that writes SQL against accounting data is a risk: it can forget the company filter, count drafts, or invent a number. In Wethaq the model proposes and the server decides. A local model (`qwen3:8b`) returns a structured plan that names one of 13 read-only tools and its parameters. The server checks the plan, takes the company, the branch and the permissions from the signed-in user, resolves dates and names, and runs the tool in a read-only database transaction. Rules choose the chart. The model then words the explanation, and a text with a number that is not in the facts is replaced by the server's own sentence. Every question leaves a trace that cannot be changed.

For the evaluation we built a deterministic synthetic dataset of two companies (9,734 sales invoices, 1,751 purchase invoices and 10,182 payments over three years), a benchmark of 56 questions in Arabic and English with gold answers that are worked out without the agent, and a harness that compares the agent with a model without tools and with a keyword baseline.

**TO WRITE AFTER THE RUN:** the main results in two or three sentences. The benchmark has not been run with the real model yet, and this draft reports no accuracy and no latency.

**Keywords:** ERP, conversational analytics, large language models, tool-using agents, natural language to visualization, Arabic, evaluation benchmark.
