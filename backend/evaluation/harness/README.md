# Evaluation harness

Runs the [benchmark](../benchmark/README.md) and writes a results package (FR-31, FR-32; proposal 8.3 to 8.9). **It has not been run with the real model yet.** How to do that, step by step: [`docs/06-dev/evaluation-runbook.md`](../../../docs/06-dev/evaluation-runbook.md).

```bash
python manage.py run_benchmark --run-id run1
python manage.py score_benchmark evaluation/results/run1
python -m evaluation.harness.report_tables evaluation/results/run1 ../docs/07-report/08-results.md
```

The first command goes on where it was stopped when it is given again. The second one is for later, when people have filled in the rating sheets.

## The three columns

| Column | What answers | How |
| --- | --- | --- |
| B1 | The same model, digest, seed, temperature and context, without tools | One call. It gets the question and today's date, and may answer, ask back, refuse, or say that it cannot |
| B2 | One fixed report, picked by the first word that matches | A tool of the agent with fixed parameters ("this month", "today"), with the rights of the user. No model |
| B3 | The full agent | `POST /api/analytics/ask/` with the JWT of the item's user, through the URL, the middleware, the permissions and the throttle |

B3 is asked inside the process of the command, not over a port. The settings in the manifest are therefore the settings that answered, and no second server has to run on the evaluation database. The network of a real client is not in the times.

## Checks before the first question

The run stops, and asks nothing, when the database is not the frozen dataset (fingerprint), is one that people use (`wethaq`, `wethaq_demo`), when "today" is not the last day of the dataset, when `GIT_COMMIT` is missing, when `DEBUG` is on, or when Ollama or the model is missing. After the last question the fingerprint and the hash of the gold file are read again; a difference makes the run void.

The traces of the run are stored in the same database. They are not part of the fingerprint, and a test confirms it.

## The package

`manifest.json` (commit, model and digest, Ollama version, seed, `num_ctx`, prompts, dataset, hardware, times, interruptions, and the SHA-256 of every file) · `raw/<column>/<item>.json` (reply, stored trace, timings) · `scores.csv` · `metrics.json` · `tables.md` · `ratings/` (sheets for people).

## Metrics

| Proposal | Here | Who |
| --- | --- | --- |
| Numeric match | Every gold figure, or every gold row, is shown. Whether its label says enough is for people | Automatic |
| Tool selection | The tools of an accepted plan; also the mean overlap | Automatic |
| Parameter quality | Resolved dates, records and options against that plan | Automatic |
| Abstention quality | The outcome is one of the right ones; the reason and the candidates; false abstention on answerable items | Automatic |
| Hallucination rate | Answers with a number that is in no fact, parameter or question. The check is not the agent's own | Automatic |
| Error rate | Structured failures and crashes, apart | Automatic |
| Latency | p50 and p95 of the whole reply, the model and the tools | Automatic |
| Chart class (FR-19) | The chart is one of the accepted classes | Automatic |
| Soft correctness, end-to-end success | `ratings/soft_correctness.csv` | People: PENDING until every row is rated |
| Chart rubric, Cohen's κ | `ratings/chart_rubric.csv` | People: PENDING until every row is rated |

"Automatic success" in the tables is not the end-to-end success of the proposal, which needs people. The exact rules are at the top of [`scoring.py`](scoring.py).

## How to fill in the rating sheets

Two people rate alone, in the columns `rater_1` and `rater_2`. Where they differ, they talk and write the result into `agreed`; the first two columns stay as they were, because κ is worked out from them. A single rater leaves `rater_2` empty.

- `soft_correctness.csv`: `correct`, `partial`, `incorrect` or `abstained_correctly`. The rows of the three columns are mixed and not named. The key is in `do_not_open_before_rating.json`.
- `chart_rubric.csv`: 1 to 5 for the chart as a whole: does the type fit the question, are the axes and labels clear, does nothing mislead, is the table a good fallback. 5: nothing to improve. 4: a small flaw. 3: usable with effort. 2: the wrong type or unclear. 1: misleading. Look at the answer on the page, in the question log of an AI admin (`turn_id`).

## Testing without a model

`stub_ollama.py` stands in for the HTTP API of Ollama:

```bash
python -m evaluation.harness.stub_ollama --port 11500 --mode oracle
OLLAMA_HOST=http://127.0.0.1:11500 python manage.py run_benchmark --run-id stub1 --out /tmp/packages
```

In the mode `oracle` it writes the right plan for every item, so a figure that is then not equal to the gold answer shows a mistake in a tool, in the gold or in the harness. In the mode `faulty` it makes known mistakes. Its packages are marked **stub** through its version and its digest, and `report_tables.py` refuses them, also when somebody edits the manifest.

## Known limits

- The words of B2 and the prompt of B1 were written by the author of the benchmark, before any run. A better B1 prompt or a longer word list could score higher.
- A figure in the text of an answer counts when the number is there. Whether the sentence around it is right is for people to say.
- 56 items give wide intervals; the tables print them.
