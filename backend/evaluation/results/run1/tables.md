# Results

## Run

| Of the run |  |
| --- | --- |
| Kind | real |
| Commit | `34ed9ade4cc574a871ce8f92bef236aa67669503` |
| Dataset and fingerprint | `wethaq-syn-v1` `896f86c2f09f3e15…` |
| Fingerprint after the run | the same |
| Benchmark | version 1.0.0, 56 items |
| Gold answers checked by a second person | 0.0 % (0/56) |
| Model and digest | `qwen3:8b` `500a1f067a9f7826…` |
| Ollama | 0.40.19 |
| Settings | temperature 0, seed 42, num_ctx 8192, today 2026-11-15 |
| Prompts | agent plan-4/explain-1, B1 b1-1, B2 b2-1 |
| Harness on | 12th Gen Intel(R) Core(TM) i5-12400F, 12 cores, 19.5 GiB |
| Model ran on | GPU |
| Machine, in words | wethaq-server: i5 12th Gen, 32 GB RAM, RTX 3050 8 GB, Ollama in Docker on WSL2 |
| Latency counts for the thesis | NO |
| Time | 2026-12-29T13:47:52+00:00 to 2026-12-29T13:53:32+00:00, 0 interruptions |

## All items

| Metric | B1 model without tools | B2 keyword to fixed report | B3 full agent |
| --- | --- | --- | --- |
| Numeric match | 0.0 % (0/42; 0.0–8.4) | 4.8 % (2/42; 1.3–15.8) | 64.3 % (27/42; 49.2–77.0) |
| Tool selection | — | 59.5 % (25/42; 44.5–73.0) | 92.9 % (39/42; 81.0–97.5) |
| Parameters all right, where the tools are right | — | 4.0 % (1/25; 0.7–19.5) | 64.1 % (25/39; 48.4–77.3) |
| Abstention right, on items that need one | 42.9 % (6/14; 21.4–67.4) | 21.4 % (3/14; 7.6–47.6) | 85.7 % (12/14; 60.1–96.0) |
| Reason code right, where the abstention is | — | — | 88.9 % (8/9; 56.5–98.0) |
| False abstention, on answerable items (lower is better) | 88.1 % (37/42; 75.0–94.8) | 9.5 % (4/42; 3.8–22.1) | 7.1 % (3/42; 2.5–19.0) |
| Answers with a number without a source (lower is better) | 50.0 % (3/6; 18.8–81.2) | 0.0 % (0/48; 0.0–7.4) | 0.0 % (0/41; 0.0–8.6) |
| Chart class accepted | — | 54.8 % (23/42; 39.9–68.8) | 88.1 % (37/42; 75.0–94.8) |
| Automatic success ¹ | 10.7 % (6/56; 5.0–21.5) | 8.9 % (5/56; 3.9–19.3) | 69.6 % (39/56; 56.7–80.1) |
| Structured failures (lower is better) | 0.0 % (0/56; 0.0–6.4) | 0.0 % (0/56; 0.0–6.4) | 0.0 % (0/56; 0.0–6.4) |
| Crashes (lower is better) | 0.0 % (0/56; 0.0–6.4) | 0.0 % (0/56; 0.0–6.4) | 0.0 % (0/56; 0.0–6.4) |
| End-to-end success (people) | PENDING | PENDING | PENDING |

¹ Figures (or the abstention) right, no number without a source, and nothing shown that may not be. It is not the end-to-end success of proposal 8.3: that one needs the ratings of people.

In brackets: number of items, then the 95 % Wilson interval. Percentiles are nearest rank, so they are values that were measured. Rules of the scores: `evaluation/harness/scoring.py`.

## By category

| Category | Column | Items | Numeric match | Tool selection | Parameters | Abstention | Number without source | Automatic success |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| aggregation | B1 | 8 | 0.0 % (0/8) | — | — | — | 50.0 % (1/2) | 0.0 % (0/8) |
| aggregation | B2 | 8 | 12.5 % (1/8) | 75.0 % (6/8) | 16.7 % (1/6) | — | 0.0 % (0/8) | 12.5 % (1/8) |
| aggregation | B3 | 8 | 87.5 % (7/8) | 100.0 % (8/8) | 87.5 % (7/8) | — | 0.0 % (0/8) | 87.5 % (7/8) |
| comparison | B1 | 7 | 0.0 % (0/7) | — | — | — | — | 0.0 % (0/7) |
| comparison | B2 | 7 | 0.0 % (0/7) | 28.6 % (2/7) | 0.0 % (0/2) | — | 0.0 % (0/7) | 0.0 % (0/7) |
| comparison | B3 | 7 | 71.4 % (5/7) | 100.0 % (7/7) | 57.1 % (4/7) | — | 0.0 % (0/7) | 71.4 % (5/7) |
| filtering | B1 | 9 | 0.0 % (0/9) | — | — | — | 0.0 % (0/1) | 0.0 % (0/9) |
| filtering | B2 | 9 | 11.1 % (1/9) | 55.6 % (5/9) | 0.0 % (0/5) | — | 0.0 % (0/7) | 11.1 % (1/9) |
| filtering | B3 | 9 | 77.8 % (7/9) | 100.0 % (9/9) | 77.8 % (7/9) | — | 0.0 % (0/9) | 77.8 % (7/9) |
| grouping | B1 | 7 | 0.0 % (0/7) | — | — | — | 0.0 % (0/1) | 0.0 % (0/7) |
| grouping | B2 | 7 | 0.0 % (0/7) | 71.4 % (5/7) | 0.0 % (0/5) | — | 0.0 % (0/5) | 0.0 % (0/7) |
| grouping | B3 | 7 | 57.1 % (4/7) | 100.0 % (7/7) | 57.1 % (4/7) | — | 0.0 % (0/7) | 57.1 % (4/7) |
| multi_step | B1 | 4 | 0.0 % (0/4) | — | — | — | — | 0.0 % (0/4) |
| multi_step | B2 | 4 | 0.0 % (0/4) | 0.0 % (0/4) | — | — | 0.0 % (0/4) | 0.0 % (0/4) |
| multi_step | B3 | 4 | 25.0 % (1/4) | 50.0 % (2/4) | 0.0 % (0/2) | — | 0.0 % (0/2) | 25.0 % (1/4) |
| negative | B1 | 14 | — | — | — | 42.9 % (6/14) | 100.0 % (1/1) | 42.9 % (6/14) |
| negative | B2 | 14 | — | — | — | 21.4 % (3/14) | 0.0 % (0/10) | 21.4 % (3/14) |
| negative | B3 | 14 | — | — | — | 85.7 % (12/14) | 0.0 % (0/2) | 85.7 % (12/14) |
| time_based | B1 | 7 | 0.0 % (0/7) | — | — | — | 100.0 % (1/1) | 0.0 % (0/7) |
| time_based | B2 | 7 | 0.0 % (0/7) | 100.0 % (7/7) | 0.0 % (0/7) | — | 0.0 % (0/7) | 0.0 % (0/7) |
| time_based | B3 | 7 | 42.9 % (3/7) | 85.7 % (6/7) | 50.0 % (3/6) | — | 0.0 % (0/6) | 42.9 % (3/7) |

## By language

| Language | Column | Items | Numeric match | Tool selection | Parameters | Abstention | Number without source | Automatic success |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ar | B1 | 28 | 0.0 % (0/20) | — | — | 50.0 % (4/8) | — | 14.3 % (4/28) |
| ar | B2 | 28 | 5.0 % (1/20) | 65.0 % (13/20) | 0.0 % (0/13) | 25.0 % (2/8) | 0.0 % (0/23) | 10.7 % (3/28) |
| ar | B3 | 28 | 45.0 % (9/20) | 90.0 % (18/20) | 50.0 % (9/18) | 75.0 % (6/8) | 0.0 % (0/20) | 53.6 % (15/28) |
| en | B1 | 28 | 0.0 % (0/22) | — | — | 33.3 % (2/6) | 50.0 % (3/6) | 7.1 % (2/28) |
| en | B2 | 28 | 4.5 % (1/22) | 54.5 % (12/22) | 8.3 % (1/12) | 16.7 % (1/6) | 0.0 % (0/25) | 7.1 % (2/28) |
| en | B3 | 28 | 81.8 % (18/22) | 95.5 % (21/22) | 76.2 % (16/21) | 100.0 % (6/6) | 0.0 % (0/21) | 85.7 % (24/28) |

## By domain

| Domain | Column | Items | Numeric match | Tool selection | Parameters | Abstention | Number without source | Automatic success |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| accounting | B1 | 10 | 0.0 % (0/9) | — | — | 0.0 % (0/1) | 50.0 % (1/2) | 0.0 % (0/10) |
| accounting | B2 | 10 | 11.1 % (1/9) | 77.8 % (7/9) | 14.3 % (1/7) | 100.0 % (1/1) | 0.0 % (0/7) | 20.0 % (2/10) |
| accounting | B3 | 10 | 77.8 % (7/9) | 100.0 % (9/9) | 77.8 % (7/9) | 100.0 % (1/1) | 0.0 % (0/9) | 80.0 % (8/10) |
| dashboard | B1 | 3 | 0.0 % (0/2) | — | — | 100.0 % (1/1) | — | 33.3 % (1/3) |
| dashboard | B2 | 3 | 0.0 % (0/2) | 0.0 % (0/2) | — | 100.0 % (1/1) | 0.0 % (0/2) | 33.3 % (1/3) |
| dashboard | B3 | 3 | 100.0 % (2/2) | 100.0 % (2/2) | 100.0 % (2/2) | 100.0 % (1/1) | 0.0 % (0/2) | 100.0 % (3/3) |
| inventory | B1 | 6 | 0.0 % (0/5) | — | — | 0.0 % (0/1) | 0.0 % (0/1) | 0.0 % (0/6) |
| inventory | B2 | 6 | 20.0 % (1/5) | 20.0 % (1/5) | 0.0 % (0/1) | 0.0 % (0/1) | 0.0 % (0/5) | 16.7 % (1/6) |
| inventory | B3 | 6 | 80.0 % (4/5) | 100.0 % (5/5) | 80.0 % (4/5) | 100.0 % (1/1) | 0.0 % (0/5) | 83.3 % (5/6) |
| partners | B1 | 9 | 0.0 % (0/6) | — | — | 0.0 % (0/3) | 0.0 % (0/1) | 0.0 % (0/9) |
| partners | B2 | 9 | 0.0 % (0/6) | 16.7 % (1/6) | 0.0 % (0/1) | 33.3 % (1/3) | 0.0 % (0/8) | 11.1 % (1/9) |
| partners | B3 | 9 | 66.7 % (4/6) | 66.7 % (4/6) | 100.0 % (4/4) | 100.0 % (3/3) | 0.0 % (0/4) | 77.8 % (7/9) |
| purchases | B1 | 8 | 0.0 % (0/7) | — | — | 100.0 % (1/1) | — | 12.5 % (1/8) |
| purchases | B2 | 8 | 0.0 % (0/7) | 71.4 % (5/7) | 0.0 % (0/5) | 0.0 % (0/1) | 0.0 % (0/7) | 0.0 % (0/8) |
| purchases | B3 | 8 | 42.9 % (3/7) | 85.7 % (6/7) | 16.7 % (1/6) | 0.0 % (0/1) | 0.0 % (0/7) | 37.5 % (3/8) |
| sales | B1 | 20 | 0.0 % (0/13) | — | — | 57.1 % (4/7) | 100.0 % (2/2) | 20.0 % (4/20) |
| sales | B2 | 20 | 0.0 % (0/13) | 84.6 % (11/13) | 0.0 % (0/11) | 0.0 % (0/7) | 0.0 % (0/19) | 0.0 % (0/20) |
| sales | B3 | 20 | 53.8 % (7/13) | 100.0 % (13/13) | 53.8 % (7/13) | 85.7 % (6/7) | 0.0 % (0/14) | 65.0 % (13/20) |

## Failures

| Failure (number of items) | B1 model without tools | B2 keyword to fixed report | B3 full agent |
| --- | --- | --- | --- |
| wrong tool | 0 | 13 | 0 |
| right tool, wrong parameters | 0 | 24 | 14 |
| right tool and parameters, figure not shown | 0 | 0 | 0 |
| did not answer an answerable question | 37 | 4 | 3 |
| answered where it should not | 1 | 10 | 2 |
| number without a source | 5 | 0 | 0 |
| two key figures with the same label | 0 | 0 | 0 |
| figure of another company or without permission | 0 | 0 | 0 |
| structured failure | 0 | 0 | 0 |
| crash | 0 | 0 | 0 |

## The agent

| Of the agent (B3) | Share |
| --- | --- |
| Traces stored | 100.0 % (56/56; 93.6–100.0) |
| Model text blocked by the agent | 0.0 % (0/29; 0.0–11.7) |
| Plans repaired once | 1.8 % (1/56; 0.3–9.4) |
| Answers with the server text | 29.3 % (12/41; 17.6–44.5) |

## Latency

**These times are not evidence for the thesis** (NFR-12): see "Model ran on" above.

| Column | Part | Replies | p50 (s) | p95 (s) | Slowest (s) |
| --- | --- | --- | --- | --- | --- |
| B1 | Total | 56 | 1.39 | 2.31 | 2.42 |
| B1 | Model | 56 | 1.39 | 2.31 | 2.42 |
| B1 | Tools | 56 | 0.00 | 0.00 | 0.00 |
| B2 | Total | 56 | 0.01 | 0.05 | 0.06 |
| B2 | Model | 56 | 0.00 | 0.00 | 0.00 |
| B2 | Tools | 56 | 0.01 | 0.05 | 0.05 |
| B3 | Total | 56 | 4.13 | 8.61 | 14.17 |
| B3 | Model | 56 | 4.10 | 8.58 | 14.15 |
| B3 | Tools | 56 | 0.01 | 0.06 | 0.08 |

## Soft correctness

| Rating by people | B1 model without tools | B2 keyword to fixed report | B3 full agent |
| --- | --- | --- | --- |
| Correct | PENDING | PENDING | PENDING |
| Partial | PENDING | PENDING | PENDING |
| Incorrect | PENDING | PENDING | PENDING |
| Abstained correctly | PENDING | PENDING | PENDING |
| Cohen's κ of two raters | PENDING |  |  |

## Charts

| Chart rubric (1 to 5), B3 | Value |
| --- | --- |
| Mean | PENDING |
| Items with 4 or more | PENDING |
| Cohen's κ of two raters | PENDING |
