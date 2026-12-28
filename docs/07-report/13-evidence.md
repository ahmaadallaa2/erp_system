# Appendix A: where each statement is proven

Paths start at the root of the repository. `aa` stands for `backend/apps/analytics_agent`, `ev` for `backend/evaluation`. Checked on 28 December 2026.

## Design and implementation

| Statement | Code | Test |
| --- | --- | --- |
| 13 tools in one registry | `aa/tools/registry.py` | `aa/tests/test_boundaries.py` |
| The schema and the prompt come from the registry | `aa/agent/plan_schema.py`, `aa/agent/prompts.py` | `aa/tests/test_boundaries.py` |
| Company and branch come from the user in the database | `aa/contracts/context.py` | `aa/tests/test_tools.py` |
| Scope keys in a plan are removed and noted | `aa/agent/validator.py`, `aa/checks.py` | `aa/tests/test_validator.py` |
| Permission before parameters; one repair | `aa/agent/validator.py`, `aa/agent/orchestrator.py` | `aa/tests/test_validator.py`, `aa/tests/test_orchestrator.py` |
| Up to 10 candidates; the first tier with a match decides | `aa/tools/entities.py` | `aa/tests/test_validator.py` |
| Rules for profit, future and an invented period | `aa/agent/validator.py`, `aa/agent/language.py` | `aa/tests/test_validator.py` |
| Read-only, one state of the data, a time limit for each statement | `aa/db.py`, `aa/tools/executor.py` | `aa/tests/test_tools.py` |
| Only one file opens a cursor; no raw SQL | `aa/db.py` | `aa/tests/test_boundaries.py` |
| Limits: 3 calls, 3 plans, 10, 60 and 120 seconds, 5 earlier turns | `aa/conf.py`, `backend/config/settings.py` | |
| Temperature 0, seed, context of 8,192, no extended reasoning, no cloud model | `aa/agent/llm_client.py` | |
| 200 rows at most, totals before the cut | `aa/contracts/facts.py`, `aa/tools/invoice_lines.py` | `aa/tests/test_tools.py` |
| Only posted and not deleted documents; invoices are counted once | `aa/tools/invoice_lines.py` | `aa/tests/test_tools.py` |
| Open balance on a past day from the payments up to that day | `aa/tools/open_items.py` | `ev/management/commands/verify_tools.py` |
| The chart follows the shape of the facts | `aa/viz/planner.py` | `aa/tests/test_explain.py`, `aa/tests/test_orchestrator.py` |
| Numbers, direction and language of the text are checked | `aa/agent/explain.py` | `aa/tests/test_explain.py` |
| Traces are append-only; without a trace no figures | `aa/migrations/0002_append_only_traces.py`, `aa/agent/orchestrator.py` | `aa/tests/test_traces.py`, `aa/tests/test_orchestrator.py` |
| Asking needs AIUser, traces need AIAdmin | `aa/api/permissions.py`, `aa/api/views.py` | `aa/tests/test_api.py` |
| Page, charts and sources panel | `frontend/src/pages/ask-wethaq/`, `frontend/src/components/charts/` | `frontend/tests/` |
| Purchase decisions: 1,000 courses, 30 %, 26 weeks | `backend/apps/purchase_decisions/engine/`, `docs/adr/0006-purchase-decisions.md` | `backend/apps/purchase_decisions/tests/` |

## Data and evaluation

| Statement | Where | Test or check |
| --- | --- | --- |
| Volumes, users, fingerprint | `ev/datasets/wethaq-syn-v1/DATASET_CARD.md`, `ev/datasets/wethaq-syn-v1/manifest.json` | `ev/management/commands/verify_dataset.py` |
| Two calculations have to agree | `ev/card/aggregates.py`, `ev/card/facts.py` | The dataset is refused otherwise |
| 13 checks of the profile, one warning | `ev/datasets/wethaq-syn-v1/profile/profile.md` | |
| 56 questions, coverage | `ev/benchmark/benchmark.json`, `ev/benchmark/COVERAGE.md` | `ev/tests/test_benchmark.py` |
| Gold answers without the agent | `ev/benchmark/gold/compute_gold.py` | `ev/tests/test_benchmark.py` |
| No question is a rewording of a known one | `ev/llm_trial/questions.json` | `ev/tests/test_benchmark.py` |
| Three columns | `ev/harness/columns.py` | `ev/tests/test_harness.py` |
| Rules of the scores | `ev/harness/scoring.py`, `ev/harness/numbers.py` | `ev/tests/test_harness.py` |
| Checks before and after a run, resume | `ev/harness/runner.py` | `ev/tests/test_harness.py` |
| Packages of the stand-in are refused | `ev/harness/report_tables.py` | `ev/tests/test_harness.py` |
| Trial of 20 questions | `ev/llm_trial/RESULTS.md` | |

## What was looked at and not proven

- That the model understands Arabic questions well: this is what the run measures.
- That the page works in Safari, in Firefox and on a real phone.
- That a user understands the answers.
