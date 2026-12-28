# Benchmark of Ask Wethaq

56 questions with independent gold answers (FR-30, FR-33; proposal 8.1 and 8.2), for the dataset `wethaq-syn-v1` with "today" fixed at 2026-11-15.

| File | What it is |
| --- | --- |
| `benchmark.json` | The items: 28 in Arabic, 28 in English |
| `gold/gold_answers.json` | The answers, in a file of their own. The agent and the harness never write it |
| `gold/compute_gold.py` | Works the answers out from `datasets/wethaq-syn-v1/ground_truth/*.csv`, and from nothing else |
| `schema/` | A JSON Schema for each of the two files |
| [`COVERAGE.md`](COVERAGE.md) | Items by category, domain, tool, language, special case and user |
| `review/` | The sheet for the second person |

**No gold answer has been checked by a second person yet.** Each one says `"second_person_check": "pending"`. How to do the check: [`review/README.md`](review/README.md).

## Fields of an item

| Field | Meaning |
| --- | --- |
| `question`, `language` | What is sent to the API |
| `paraphrases` | The same question in the other language, for the reviewer. The harness does not ask it |
| `user` | The synthetic user who asks. Company, branch and permissions come from this user only |
| `category`, `domain`, `difficulty`, `tags` | For the tables by group |
| `expected.outcomes` | The right outcomes. More than one where several replies are equally safe |
| `expected.reason_codes` | The right reason, when the outcome is not an answer |
| `expected.tool_plans` | Sets of tool calls that answer the question; any of them is right. Dates are resolved, records are codes, parameters at their default are left out, `"*"` accepts any value |
| `expected.visualization` | The expected chart class and the others that are accepted |
| `gold_ref` | The answer in `gold_answers.json`, with its derivation and source files |

## Rules that were followed

- **Gold answers do not come from the agent.** The script uses the standard library only. A test runs it alone and checks which modules it loads and which files it opens. It does not read `benchmark.json` either, so a wrong expected plan cannot make a wrong gold answer look right.
- **The prompt was not tuned on these questions.** A test compares each one with the 20 questions of the plan trial, the 10 of `check_llm_contract` and the 9 examples inside the prompt, by the share of common words. The limit is 0.5; the closest pair has 0.36.
- **Expected plans and gold answers were written before any run.** After a run they change only for a proven mistake in the gold, in a reviewed pull request that says what was wrong (proposal 8.2, step 5).

## Known limits

- One author (Claude, for the team) wrote the questions, the expected plans and the script. This is why the second person matters.
- The questions are clean: no typing errors, no Gulf dialect, no follow-up inside a conversation.
- The ground truth shares the generator with the database. Sales, purchases, payments and stock were computed twice there, from the plan and from the database; the account file (`account_activity_monthly.csv`) from the database only.
- 56 items are few: one item is 1.8 points of a percentage over all of them, and about 7 points or more inside a category.

## Commands

From `backend/`:

```bash
python evaluation/benchmark/gold/compute_gold.py
python evaluation/benchmark/build_docs.py
python manage.py test evaluation.tests.test_benchmark
```

The first two compare the committed files with a fresh calculation; with `--write` they write them. `compute_gold.py --write` sets every check back to pending.
