# 9 Limitations and threats to validity

## 9.1 Data

- **Synthetic.** The dataset is regular where real records are not: no wrong postings, no duplicate customers with different spellings beyond the planted ones, no missing fields. Results on it are likely better than on a real company.
- **Two companies of the same size class.** A company with tens of thousands of partners would need another way to look up names.
- **Language.** The Arabic questions are mostly Egyptian. The product aims at Saudi companies, whose staff write other dialects. Typing errors were not tested.

## 9.2 Model

- **One model.** ADR-0001 planned to compare several local models on the agent's task. That comparison was not made. We can say how the system does with `qwen3:8b` and not whether another model is better.
- **Trial on the same questions.** In a trial of 20 questions the plans went from 13 to 18 right over three versions of the prompt. The prompt was improved on those questions, so 18 of 20 is not a rate to quote. The benchmark uses other questions for this reason.
- **Repeatability.** Temperature 0 and a fixed seed gave the same replies twice on one machine. A CPU and a GPU may give different ones.

## 9.3 System

- **Coverage.** Only what a tool covers can be asked. Profit per product, sales by employee, overdue amounts and a filter by branch are missing.
- **A right number for another question.** This is the most serious kind of mistake, because it looks right. The rules in the validator cover the cases that were seen. While building the harness we found gaps in them. The plural أرباح, which was not recognized as profit, was corrected before the evaluated version. Two gaps are left: a question about the profit of one product is not stopped when the plan uses the income statement; and words such as أشهر ("best-known") are taken for a time.
- **Corrected after the questions were written.** Two more faults came up while the harness was built with the questions of the benchmark. An answer in two steps lost the name found first, and two calls of one tool gave two figures with the same label, without telling the model whose they are. Both were corrected before the first run with the real model. The questions, the gold answers and the prompts were not changed. Still, these corrections were made by people who knew the questions, so the results on questions with several calls (11 of 56) may be better than on questions nobody had seen.
- **Grounding covers numbers.** A wrong statement without a wrong number passes.
- **The database role** of the application may write. The read-only transaction binds it, and a separate role that can only read would be stronger.

*This section describes the version that is tagged for the evaluation. A later correction needs a new tag and a new run.*

## 9.4 Evaluation

- **One author.** The system, the questions, the expected plans and the script of the gold answers come from the same hands, with the help of the same AI assistant. The script cannot see the agent, but the choice of questions can still favour what the system does well. The check by a second person is the remedy, and it was pending when this was written.
- **Shared source.** The ground truth and the database come from one generator. For most measures two calculations had to agree; the accounts were read from the database only, so a mistake of the posting services there would be in the gold as well.
- **Size.** With 56 questions a share has an interval of up to about 25 points, with the 42 that have an answer up to about 30, and a category has 4 to 14 questions. Differences between categories are descriptions, not findings.
- **Baselines.** We wrote B1 and B2 ourselves. A better prompt or a longer list of words could make them stronger.
- **Automatic scores.** A figure counts when the number is shown. Whether the sentence around it is right, only the raters can say.
- **Raters.** The raters are members of the team, not users. No study with users was made.
- **Time.** Latency is measured for one question at a time, without the network of a client.

## 9.5 What was planned and not done

| Planned | State |
| --- | --- |
| Sales forecasts (RQ4) | Not done. Optional, behind a decision in week 11. The data would have been long enough: 35 full months against the 24 that decision D10 asks for. The time went into the core and its evaluation. The small forecast inside purchase decisions is a different thing and was not evaluated as RQ4 asks |
| Anomaly detection (RQ5) | Not done, for the same reason. The dataset has 10 labelled anomalies for later use |
| Comparison of models (ADR-0001) | Not done |
| Spreadsheets of a real company | None were used |
| Study with users | Optional in the proposal. Not done |
