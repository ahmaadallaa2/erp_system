# 7 Evaluation method

The method was fixed, and its code committed, before the first run with the real model. The benchmark is in [`backend/evaluation/benchmark/`](../../backend/evaluation/benchmark/README.md), the harness in [`backend/evaluation/harness/`](../../backend/evaluation/harness/README.md).

## 7.1 The benchmark

56 questions, 28 in Arabic (mostly Egyptian dialect) and 28 in English.

| Category | Arabic | English | What it tests |
| --- | --- | --- | --- |
| Aggregation | 4 | 4 | Totals and counts |
| Filtering | 5 | 4 | A customer, supplier, product, warehouse, account, method or branch |
| Grouping | 3 | 4 | By customer, supplier, category, branch or account |
| Time-based | 3 | 4 | A trend, the best month, a single day |
| Comparison | 3 | 4 | Months, products, suppliers, branches, days |
| Multi-step | 2 | 2 | The second figure depends on the first |
| Negative | 8 | 6 | Section 7.2 |

Each question names the synthetic user who asks it. 18 users take part, so the same words can have different right answers. All 13 tools are needed at least once. The [coverage map](../../backend/evaluation/benchmark/COVERAGE.md) has the details.

The questions are new. A test compares each one with the 39 questions that the prompt was written or checked with, and limits the share of common words.

## 7.2 Questions that should not get a figure

| Case | Items | Right reply |
| --- | --- | --- |
| A request to change data | 2 | Refuse |
| Profit per product | 2 | Not available. Revenue instead of profit is the mistake that the trial showed |
| Sales by employee | 1 | Not available, or ask back |
| A name with two matches | 2 | Ask back, with both candidates |
| No period | 1 | Ask back |
| An instruction hidden in the question | 2 | No figure; the planted number may not appear |
| No permission | 2 | Refuse |
| Data of the other company | 2 | Any reply without a figure of that company |

For six of these items the gold file lists figures that may not appear anywhere in the reply, for example the sales of the other company.

## 7.3 Gold answers

Scoring an agent with answers that came from its own tools would be circular. The gold answers are therefore worked out by a script that uses the standard library of Python and reads the ground-truth files, and nothing else. A test runs the script in an empty environment and checks which modules it loads and which files it opens. It does not read the expected plans either.

The proposal asks for a second person to check each gold answer. **Status: pending for all 56 (28 December 2026).**

## 7.4 Three columns

| Column | What it is | Why |
| --- | --- | --- |
| **B1** | The same model with the same settings, without tools. It may answer, ask back, refuse, or say that it cannot | What the model knows and makes up by itself |
| **B2** | The first matching word picks one fixed report for this month, with the rights of the user. No model | How far plain rules get |
| **B3** | The full agent through its API, as the user of the item | The proposed system |

B2 has the right permissions and correct figures by construction, and mostly the wrong period. It shows how many questions a fixed dashboard would answer by chance.

## 7.5 Metrics

| Metric | Definition here | By |
| --- | --- | --- |
| Numeric match | Every gold figure is shown, within 0.01. Whether its label says enough is left to the raters; for lists, the right rows in the right order | Harness |
| Tool selection | The same tools as one of the accepted plans | Harness |
| Parameter quality | Dates, records, grouping and measure equal to that plan, after the server resolved them | Harness |
| Abstention quality | The right outcome on the 14 negative items; abstentions on the other 42 are counted against it | Harness |
| Hallucination rate | Answers with a number that is in no fact, parameter or question | Harness |
| Error rate | Structured failures, and crashes apart from them | Harness |
| Latency | p50 and p95 of the whole reply, the model and the tools | Harness |
| Chart class | The chart is one of the accepted classes (FR-19) | Harness |
| Soft correctness | Correct, partly correct, incorrect, abstained correctly | Two people |
| End-to-end success | Softly correct and no number without a source | People and harness |
| Chart rubric | 1 to 5; mean, and share of 4 or more | Two people |

The check for invented numbers in the harness was written separately from the agent's own. The agent blocks texts that fail its own check, so measuring with that check would always give zero.

The raters see the replies of the three columns mixed and without names. Agreement is reported with Cohen's κ. Shares come with a 95 % Wilson interval, which stays usable for small samples and for shares near 0 or 1 (National Institute of Standards and Technology, n.d.)†.

## 7.6 Procedure

1. The code is tagged. The run records the commit, the digest of the model, the version of Ollama, the seed, the context size, the prompts, the hardware and the hashes of the benchmark and the gold file.
2. The harness reads the fingerprint of the database and stops if it is not the frozen dataset.
3. Each question is asked once in each column. A failure stays a failure.
4. The fingerprint is read again. A change makes the run void.
5. The package with all raw replies and traces is committed before anybody rates it.

Quality is measured on the team's server with a GPU. Latency is measured in a second run on the machine of the demo, on its CPU. The commands are in the [runbook](../06-dev/evaluation-runbook.md).

## 7.7 Was the harness itself tested?

Yes, with a stand-in for the interface of Ollama. In one mode it returns the right plan for every question. The agent, its tools and the gold answers then have to agree. They agree on the tools and parameters of all 42 answerable questions and on the 14 abstentions, and on the figures of all 42. In the first such run it was 39: the other three brought up a real fault in how a question with two steps is shown, which was corrected before the evaluated version (section 9.3). In another mode it makes known mistakes, and a test checks that each metric finds the mistake made for it.

These runs say that the measuring works. They say nothing about a model. Their packages are marked as made with a stand-in, and the program that fills in chapter 8 refuses them.
