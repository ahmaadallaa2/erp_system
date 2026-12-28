# 11 Conclusion

## 11.1 What was built

The project adds a conversational analytics subsystem to an existing ERP. A question in Arabic or English becomes a plan of read-only tool calls, which the server checks against the rights of the user before anything runs. The figures come from the ERP's own services, a chart is chosen by rules, and the explanation of the model is shown only when every number in it can be traced to the facts. Each question leaves a record.

Around it stands the means to judge it: a dataset that can be made again bit by bit in its business data, with ground truth from two calculations; a benchmark of 56 questions with gold answers that do not depend on the agent; and a harness that compares the agent with two baselines and records what is needed to repeat the run.

## 11.2 What was found

**TO WRITE AFTER THE RUN:** the answers to RQ1, RQ2 and RQ3, one paragraph each, with the figures of chapter 8. RQ4 and RQ5 were optional and were not studied.

## 11.3 What we would keep, and what we would do differently

These points come from building the system and do not depend on the results.

- **Checking the plan is worth more than a longer prompt.** In the plan trial, a rule in the prompt against answering profit with revenue worked in one round and failed in the next. The same rule as a line of code in the validator does not depend on the wording of a prompt.
- **A legal value is not a right value.** The grammar turned "March 2026" into a month that fits the pattern and does not exist. Structured output removes errors of form only.
- **Ground truth before the agent.** Making the data through the ERP's own services brought up faults that nobody had looked for, such as invoice numbers that were matched across branches (F-19 in the generator specification). And the tools could be compared with figures that did not come from them.
- **The evaluation came too late.** The benchmark was written after the agent. Written first, it would have shaped the tools, for example the missing filter by branch.

## 11.4 Future work

1. A filter by branch that can only narrow what the user may see (OI-21).
2. The cost on each sales line, which would make profit per product a question that can be answered.
3. A comparison of several local models on the same benchmark, as ADR-0001 plans.
4. Questions from real users, with typing errors, Gulf dialect and follow-ups.
5. A study with users: do they understand the answers, and do they look at the sources?
6. Forecasts and the detection of anomalies, each with an evaluation of its own.
