# 30 questions the examiners may ask

Short, honest answers for speaking, and where the proof is. Paths start at the root of the repository; "report" is `docs/07-report/`. Answers marked **after the run** need the figures of chapter 8. Everybody should be able to answer 1 to 10.

## The contribution

**1. What did you build, and what was there before?**
The ERP was there: sales, purchases, stock, accounting, its reports, and an assistant for documents. We built the agent with its 13 tools, the page, the synthetic data, the benchmark and the harness. New code lives in its own folders, so the line can be checked. *Proof: report 1.5; `backend/apps/analytics_agent/`, `backend/evaluation/`; proposal 5.3.*

**2. What is new here for research?**
No new model and no new algorithm. It is an engineering design, choosing among an ERP's own services instead of writing SQL, with an evaluation that can be repeated, for Arabic too. The proposal says the same: decision D5. *Proof: report 2.7.*

**3. The repository has VAT, payroll and e-invoicing. Is that your graduation project?**
No. They are part of the product and outside the scope. They are off in the evaluation, and we claim no result from them. *Proof: `docs/adr/0007-complete-erp-beside-the-evaluation.md`; report 1.5.*

**4. And the page for purchase decisions?**
An extension beyond proposal v2.1. It has its own backtest on synthetic data, and it answers none of our research questions. *Proof: report 5.7; `backend/apps/purchase_decisions/backtest/RESULTS.md`.*

**5. How much of this was written by AI?**
A large part of the code and the documents, with Claude, under the direction of the team leader. The commit history shows it. We decided the scope and the design rules and we answer for the result. *Each member should add what he did himself, truthfully. Proof: report 10.4; `git log`.*

## The design

**6. Why not Text-to-SQL?**
The business rules are not in the schema: only posted documents, deleted ones are only marked, each user has a scope. A model that forgets one of them returns a wrong number that looks right, or another company's data. The price is coverage: we can only answer what a tool covers. *Proof: report 2.1; `tools/invoice_lines.py`.*

**7. What stops a user from reading another company's data?**
The company comes from the signed-in user in the database. No tool has a parameter for it, and a key like `company_id` in a plan is removed and noted. Names are looked up inside the user's own company. The weak point is another one: when somebody asks for company A and the model plans "sales in October", he gets the sales of his own company. No data leaks, and the scope is shown, but the answer is to another question. The benchmark has two items for it. *Proof: `agent/validator.py` (`_strip_scope`), `contracts/context.py`; items wb-ar-27, wb-en-28.*

**8. Can the model invent a number?**
It can write one. The server compares each number in the text with the facts, and replaces the text when one has no source. It does not catch a right number in a wrong sentence. *Proof: `agent/explain.py` (`ungrounded`); report 4.6.*

**9. What about prompt injection?**
We assume it works, and ask what it can reach: read-only tools with the rights of the same user. An injected text can spoil that user's own answer, but not change data or widen the scope. OWASP states that no complete prevention is known. *Proof: report 2.5, 4.4; `db.py`; items wb-ar-28, wb-en-26.*

**10. How do you know that nothing is written?**
Each tool runs in a PostgreSQL transaction with READ ONLY. A test has a tool that tries to write, and the database refuses. *Proof: `db.py`, `tests/test_tools.py`.*

**11. Why does the server choose the chart and not the model?**
It is repeatable and can be tested, and the shape of the data is enough to decide. The price is a small set of charts. *Proof: `viz/planner.py`; ADR-0002.*

**12. Why at most three tool calls?**
Time. On a CPU each call of the model takes long, and a question has 120 seconds. Two calls cover the questions we designed for. We did not test other limits. *Proof: `conf.py`; ADR-0003.*

**13. A user asks about one branch. Why no filter?**
Scope must not come from the model, so we group by branch and put the named one first. It is a compromise. A filter that can only narrow the user's own scope would be better, and it is future work. *Proof: OI-21 in `analytics-agent-foundation.md`; report 11.4.*

**14. What happens in a question with two steps?**
The first tool runs, its result goes back to the model, the second runs. The page shows one chart, and above it a figure for each step with whose it is. While testing the harness we found that the name of the first step could be lost. We corrected it before the evaluated version, and the report says so. *Proof: `combine` in `viz/planner.py`; report 9.3.*

## The model

**15. Why qwen3:8b?**
It runs on our hardware, its report names 119 languages and dialects, and its extended reasoning can be switched off. We did not compare it with other models: ADR-0001 planned that, and it was not done. *Proof: `docs/adr/0001-local-llm-model.md`; report 9.2.*

**16. Why not a cloud model, which is probably better?**
A company's figures should not leave it, and a local model can be pinned by its digest, so that the run can be repeated. A cloud model may well score higher; we have not measured it. *Proof: proposal D2; `agent/llm_client.py`.*

**17. Did you train or fine-tune it?**
No. It was a non-goal of the proposal. The model gets a prompt with the tools and nine examples. *Proof: proposal 2.3; `agent/prompts.py`.*

**18. Is it the same answer every time?**
Temperature 0 and a fixed seed gave the same 20 replies twice on one machine. We do not promise the same on a CPU and a GPU. The figures come from tools and do not vary. *Proof: `backend/evaluation/llm_trial/RESULTS.md`.*

**19. How good is it in Egyptian Arabic?**
**After the run:** the table by language. Half of the benchmark is Arabic, mostly Egyptian. No Gulf dialect and no typing errors were tested, and Saudi users would write in Gulf dialect. *Proof: report 8.4, 9.1.*

## The evaluation

**20. How accurate is it?**
**After the run:** numeric match and end-to-end success of B3, with the interval, beside B1 and B2. Do not quote 18 of 20: the prompt was improved on those questions. *Proof: report 8.2, 8.10.*

**21. You wrote the system, the questions and the answers. Is that not circular?**
The answers come from files that were made before the agent, by a script that cannot load the agent; a test checks it. The questions are ours, and that is a real limit: we may have asked what we knew it can do. A second person was asked to check them. **Say truthfully whether that was done.** *Proof: `gold/compute_gold.py`, `tests/test_benchmark.py`; report 7.3, 9.4.*

**22. Why synthetic data? Does it say anything about a real company?**
We had no permission for real data, and the proposal accepts this (D8). With synthetic data we know each right answer. It says nothing about messy records or about value for a company. *Proof: report 6.1, 9.1.*

**23. How do you know that the synthetic data is right?**
Sales, purchases, payments and stock quantities were computed twice, from the plan and from the database, and have to be equal to the last halala. Costs and accounts come from the database only. *Proof: `DATASET_CARD.md`; report 6.4.*

**24. Are 56 questions enough?**
Enough to find kinds of failures, not for fine differences. The 95 % interval of a share is up to about 25 points wide over all 56, and about 30 over the 42 that have an answer, and we print it. Inside a category there are 4 to 14 questions; there we only describe. *Proof: `harness/metrics.py` (`wilson`); report 9.4.*

**25. What do the baselines show?**
B1 is the same model without tools: it shows what the tools add. B2 is a word that picks a fixed report: it shows whether a language model is needed at all. We wrote both, so they are not the strongest possible. *Proof: `harness/columns.py`; report 7.4.*

**26. How fast is it?**
**After the latency run:** p50 and p95 on the CPU of the demo machine. We do not count the times of our server with a GPU, because the demo must run without a GPU. *Proof: report 8.8; NFR-12.*

**27. How did you measure hallucination?**
A number in the answer that is in no fact, no parameter and not in the question. The check is separate from the agent's own. Invented statements without a number are only seen by the raters. *Proof: `harness/numbers.py`; report 7.5.*

## Limits and use

**28. What is the worst mistake it can make?**
A correct number for another question: revenue when profit was asked, or all branches when one was meant. It looks right. We have rules for the cases we know, and we show the period, filters and scope with each answer. *Proof: report 9.3; `agent/validator.py`.*

**29. You planned forecasts and anomaly detection. Where are they?**
They were optional and we did not do them. The time went into the core and its evaluation. The small forecast inside purchase decisions is not RQ4: it was not evaluated as the proposal describes. *Proof: proposal 2.2; report 9.5.*

**30. Would you let a real company use it tomorrow?**
As a help beside the reports, yes, after a trial with their own questions, and with a database role that can only read. Not as the only source for a decision. We have no study with users. *Proof: report 9; foundation document §6.2.*

## Before the defence

- [ ] Fill in the four answers marked **after the run**.
- [ ] Answer 5 and 21 as they are true on that day.
- [ ] Each member explains, without notes, the path of one question through the code.
