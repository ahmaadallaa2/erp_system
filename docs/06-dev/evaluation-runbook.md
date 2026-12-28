# Runbook: the evaluation run of Ask Wethaq

| | |
| --- | --- |
| Document | How to run the benchmark with the real model, and what to do when a step fails |
| Version | 1.0 |
| Date | 2026-12-28 |
| For | The team leader, on `wethaq-server`; one more person for the ratings |
| Status | **The run has not been done.** The commands were tried in a cloud workspace without Docker and with a stand-in for the model (see "What was tried") |

Two runs are needed:

| Run | Where | What it is for |
| --- | --- | --- |
| **1. Quality** | `wethaq-server`, model on the GPU | Every metric except the times. **GPU times are not evidence for the thesis** (NFR-12) |
| **2. Latency** | The machine of the demo, without a GPU | p50 and p95 (part G) |

Rules for both:

- Only the database **`wethaq_syn`**. Never `wethaq` and never `wethaq_demo`: people use them. The harness refuses both names.
- "Today" is `2026-11-15`, the last day of the dataset.
- Do not change the prompt, a tool or the model between the tag and the end of the ratings. A change needs a new tag and a new run.
- Give the commands one at a time, in the Ubuntu terminal of `wethaq-server` unless the step says otherwise. Wait for the expected result before the next one.

---

## A. Before the run: merge and tag

**Commit to tag:** the commit of `main` right after the pull requests of the benchmark, the harness and this runbook are merged. Nothing else that touches `backend/` may be merged between the tag and the run.

Two things have to be settled before the tag, because each of them changes the version that is evaluated:

- **Open pull requests that change the backend** (on 28 December 2026: #94, which contains #92). Merge them before the tag, or leave them until the run is done.
- **The faults found while building the harness**, listed in its pull request (#95). Fixing one is allowed once, now, in a pull request of its own. After the run it needs a new tag and a new run.

On the Mac, in the repository:

```bash
git fetch origin
git log -1 --format='%H %s' origin/main
git tag -a evaluation-v1 origin/main -m "Version evaluated for the thesis"
git push origin evaluation-v1
```

**Expected:** the second command shows the merge of the last of the three pull requests, the last one `[new tag] evaluation-v1`.

**If the tag exists already** and nothing was run with it: use `evaluation-v2`, and that name everywhere below. Do not move a tag that was used.

A second person should check the gold answers before the run ([`backend/evaluation/benchmark/review/README.md`](../../backend/evaluation/benchmark/review/README.md)). It can also be done afterwards; the tables then say how many answers were checked, and a corrected answer is scored again without asking the model again (part F).

---

## B. Put the tagged code on the server

```bash
cd ~/projects/erp_system
git status --short
git fetch origin --tags
git checkout evaluation-v1
git rev-parse HEAD
```

**Expected:** `git status` prints nothing. The last line is the commit of part A.

**If `git status` prints files:** somebody worked on the server. Keep their work with `git stash push -u -m before-evaluation`, and go on.

```bash
cd ~/wethaq-infra
docker compose up -d --build backend
docker ps --format '{{.Names}}  {{.Status}}'
```

**Expected:** `wethaq-db`, `wethaq-ollama` and `wethaq-backend` are up; the backend becomes `healthy` within a minute. The first build takes several minutes.

This is the shared development backend. It goes on serving `wethaq_demo` to the team; the run uses another database from the same container.

Check that the image has the tagged files:

```bash
docker exec wethaq-backend sha256sum evaluation/benchmark/benchmark.json evaluation/benchmark/gold/gold_answers.json
cd ~/projects/erp_system/backend
sha256sum evaluation/benchmark/benchmark.json evaluation/benchmark/gold/gold_answers.json
```

**Expected:** the same two hashes twice. **If they differ or a file is missing:** the image is old. Run `docker compose build --no-cache backend` in `~/wethaq-infra`, then `docker compose up -d backend`.

---

## C. Settings of the run

One file, without any secret. The password of the database and the secret key are already in the container.

```bash
printf 'DB_NAME=wethaq_syn\nANALYTICS_FIXED_TODAY=2026-11-15\nANALYTICS_MODEL=qwen3:8b\nANALYTICS_SEED=42\nANALYTICS_NUM_CTX=8192\nDEBUG=False\nAPP_ENV=Production\nALLOWED_HOSTS=localhost\nGIT_COMMIT=%s\n' "$(git -C ~/projects/erp_system rev-parse HEAD)" > ~/wethaq-eval.env
cat ~/wethaq-eval.env
```

**Expected:** nine lines, `DB_NAME=wethaq_syn` first, and the 40 characters of the commit in the last one.

```bash
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py shell -c "from django.conf import settings as s; from django.db import connection as c; print(c.settings_dict['NAME'], s.ANALYTICS_FIXED_TODAY, s.OLLAMA_HOST, s.DEBUG)"
```

**Expected:** `wethaq_syn 2026-11-15 http://…:11434 False`

| If it says | Then |
| --- | --- |
| Another database name | Stop. Do not go on until this line says `wethaq_syn` |
| `SECRET_KEY is too weak` | The key of the development server is short. Add one for the run only: `printf 'SECRET_KEY=%s\n' "$(openssl rand -hex 32)" >> ~/wethaq-eval.env` |
| `Database environment variables are required` | The container has another `DB_…` variable missing. Look at the names (not the values) with `docker exec wethaq-backend sh -c 'env \| cut -d= -f1 \| sort'` |

---

## D. Check the data, the tools and the model

**D1. New tables.** `wethaq_syn` may be older than the code.

```bash
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py migrate
```

**Expected:** a list of `OK`, or `No migrations to apply.`

**D2. The dataset is the frozen one.**

```bash
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
```

**Expected:** `wethaq-syn-v1: fingerprint 896f86c2f09f3e15c8e117e12ab330946fdc7b39296bd04d398ff2dc4c854a07 matches the manifest`

**If it differs,** the message names the tables. Somebody wrote into the database. Restore it (part H1).

**D3. The tools give the figures of the ground truth.** A few minutes.

```bash
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py verify_tools
```

**Expected:** one line for each tool with `figures equal`, and no error. **If a figure differs:** stop and report it. Do not run the benchmark on tools that are wrong.

**D4. The gold answers are what the ground truth gives.**

```bash
docker exec wethaq-backend python evaluation/benchmark/gold/compute_gold.py
```

**Expected:** `56 gold answers equal a fresh calculation`

**D5. The model.**

```bash
docker exec wethaq-ollama ollama --version
docker exec wethaq-ollama ollama list
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py check_llm_contract
```

**Expected:** version `0.40.19`; `qwen3:8b` with an ID that starts with `500a1f067a9f`; then ten lines and `10 of 10 plans as expected` (measured on 2026-12-26). One or two `DIFF` lines do not stop the run: they are a finding, so write them down.

| If | Then |
| --- | --- |
| Another ID | The model was updated. It is not the pinned one (ADR-0001). Decide before the run, and write it down: the manifest records the digest |
| `llm_unavailable` | `docker compose restart ollama` in `~/wethaq-infra`, wait a minute, again |
| `llm_model_missing` | `docker exec wethaq-ollama ollama pull qwen3:8b` |
| `llm_timeout` | Another program uses the GPU. `docker exec wethaq-ollama ollama ps` shows the loaded models, `nvidia-smi` the memory |

---

## E. The run

Tell the team not to use Ask Wethaq on the shared backend for this hour: the model answers one question at a time.

```bash
docker exec wethaq-backend mkdir -p /home/app/results
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py run_benchmark --run-id run1 --out /home/app/results --hardware "wethaq-server: i5 12th Gen, 32 GB RAM, RTX 3050 8 GB, Ollama in Docker on WSL2"
```

**Expected:** `Fingerprint 896f86c2f09f3e15… is the frozen one.`, then 168 lines such as `[12/168] B3 wb-ar-12 answered 4.2 s`, then `Complete: /home/app/results/run1`.

How long: not measured. In the plan trial one call took about 2 to 3 seconds on this GPU, and a question needs two or three calls, so expect something between 10 and 30 minutes.

A line that says `failed`, `refused` or `CRASH` is a result, not a reason to stop. Do not ask again until it looks better, and do not delete a file: the run counts as it is.

| If | Then |
| --- | --- |
| The terminal closed, the server restarted, or you pressed Ctrl+C | The same command again. It goes on after the last saved reply and asks nothing twice |
| `Ollama stopped answering at …` | Ollama does not answer at all. That question was not saved. Start Ollama again (D5), then the same command |
| `… cannot go on: … changed since it was started` | Another commit, model or setting. Put it back, or start `--run-id run2`. The old folder stays as it is |
| `The database is not wethaq-syn-v1` | Part H1, then the same command |
| `The fingerprint changed during the run` | The run is void. Find out who wrote into `wethaq_syn`, part H1, then `--run-id run2` |
| The container was built again in the middle | `/home/app/results` was inside it and is gone. This is why nobody may deploy during the run. Start `run2` |

Copy the package out at once:

```bash
mkdir -p ~/projects/erp_system/backend/evaluation/results
docker cp wethaq-backend:/home/app/results/run1 ~/projects/erp_system/backend/evaluation/results/
grep -E '"(kind|status|model_ran_on|commit)"' ~/projects/erp_system/backend/evaluation/results/run1/manifest.json
```

**Expected:** `"kind": "real"`, `"status": "complete"`, `"model_ran_on": "GPU"`, and the commit of part A. **If `kind` is `stub`:** `OLLAMA_HOST` pointed at the stand-in. The package is worthless; delete it.

---

## F. After the run: keep, rate, fill in

**F1. Keep it.** Put the package into a pull request, so that its hashes are in git (OI-03). It holds synthetic data only.

```bash
cd ~/projects/erp_system
git checkout -b results/run1 origin/main
git add backend/evaluation/results/run1
git commit -m "docs(evaluation): results package run1 of evaluation-v1"
git push -u origin results/run1
```

Commit the package **before** anybody opens a rating sheet.

**F2. Rate.** Two people, alone, in `ratings/soft_correctness.csv` and `ratings/chart_rubric.csv`. The scale is in [`backend/evaluation/harness/README.md`](../../backend/evaluation/harness/README.md). Save as CSV (UTF-8), not as a workbook. For the chart, the evaluator signs in as an AI admin and opens the question log.

**F3. Score again.** Needs no database question and no model.

```bash
docker cp ~/projects/erp_system/backend/evaluation/results/run1 wethaq-backend:/tmp/run1
docker exec -u root wethaq-backend chown -R app:app /tmp/run1
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py score_benchmark /tmp/run1
docker cp wethaq-backend:/tmp/run1 ~/projects/erp_system/backend/evaluation/results/
```

**Expected:** `soft_correctness: rated`, `end_to_end_success: rated`, `chart_rubric: rated`. `PENDING (150 of 168 rows rated)` means that rows are empty, or that two raters differ and `agreed` is empty. `'…' is not a rating` names a wrong word.

**F4. Put the tables into the report.** In an environment with the backend packages, from `backend/`, with the report of the pull request "report draft" merged:

```bash
python -m evaluation.harness.report_tables evaluation/results/run1 ../docs/07-report/08-results.md --latency evaluation/results/latency1
```

Without the latency run, leave out `--latency …`: that table then stays PENDING. **`Refused: …`** says why a package may not be quoted: made with the stand-in, not complete, or changed after the run.

---

## G. The latency run on the demo machine (NFR-12, D12)

The times in the thesis come from the machine of the demo, with the model on its **CPU**. The team has not decided yet which machine that is (OI-19). It needs Docker, about 15 GB of free disk space, and memory for the model (5 to 6 GB, ADR-0001) beside the rest. On a Mac, Docker gives Ollama no GPU, so the numbers are CPU numbers.

Take the dump of the frozen dataset from the server. On the server:

```bash
ls -l ~/wethaq-datasets/wethaq-syn-v1.dump
```

Copy that file to the home folder of the demo machine. Then, on the demo machine, in a clone of the repository:

```bash
git fetch origin --tags
git checkout evaluation-v1
cp .env.example .env
```

Set `DB_PASSWORD` and `SECRET_KEY` in `.env` to new random values, and `ANALYTICS_FIXED_TODAY=2026-11-15`. Then, one at a time:

```bash
GIT_COMMIT=$(git rev-parse HEAD) docker compose build backend
docker compose up -d
docker compose ps -a
docker compose exec db createdb -U wethaq wethaq_syn
docker compose exec -T db pg_restore -U wethaq -d wethaq_syn --no-owner < ~/wethaq-syn-v1.dump
docker compose exec -e DB_NAME=wethaq_syn backend python manage.py migrate
docker compose exec -e DB_NAME=wethaq_syn backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
```

**Expected:** `ollama-init` ends with `Exited (0)` when the model is there (about 5 GB); the last line says that the fingerprint matches. This Compose file has no GPU. **Do not** add `docker-compose.gpu.yml`.

Close other programs, connect the power supply, switch off energy saving. Then:

```bash
docker compose exec backend mkdir -p /home/app/results
docker compose exec -e DB_NAME=wethaq_syn backend python manage.py run_benchmark --run-id latency1 --out /home/app/results --columns B3 B1 --reference-machine --hardware "MODEL OF THE MACHINE, CPU, RAM, OS"
docker compose cp backend:/home/app/results/latency1 backend/evaluation/results/
grep -E '"(model_ran_on|latency_is_evidence)"' backend/evaluation/results/latency1/manifest.json
```

**Expected:** `"model_ran_on": "CPU"` and `"latency_is_evidence": true`.

How long: not measured. ADR-0001 expects 10 to 30 seconds for each call on a CPU, so plan two to three hours for 112 questions. It goes on after a stop with the same command.

- `failed` with `llm_timeout` is a real result: the limit is 60 seconds for a call and 120 for a question (NFR-07). Do not raise the limits for the run.
- The quality figures of this run may differ a little from run 1, because a CPU and a GPU do not round alike. The report quotes the quality from run 1 and the times from this run, and says so.
- When the demo will use the GPU of the server, say in the report that the times are those of the machine without one.

---

## H. Recovery

### H1. Restore `wethaq_syn`

Do not use `pg_restore --clean` for this. The dump is older than some tables, and those point at the tables it wants to drop: it ends with errors, and the database can be left half empty. Drop the database and make it again. This deletes only `wethaq_syn`, with the traces in it; the packages have their own copies.

First make sure that the dump is there. It was made with the frozen dataset and has tens of megabytes:

```bash
ls -l ~/wethaq-datasets/wethaq-syn-v1.dump
```

**If it is missing or empty, stop here** and generate the dataset instead (below). Read the name in each line before you press Enter:

```bash
docker exec wethaq-db dropdb -U wethaq --force wethaq_syn
docker exec wethaq-db createdb -U wethaq wethaq_syn
docker exec -i wethaq-db pg_restore -U wethaq -d wethaq_syn --no-owner < ~/wethaq-datasets/wethaq-syn-v1.dump
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py migrate
docker exec --env-file ~/wethaq-eval.env wethaq-backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
```

**Expected:** the fingerprint matches. **If there is no dump,** generate the dataset again: step 2 of [`backend/evaluation/datasets/README.md`](../../backend/evaluation/datasets/README.md), 25 to 30 minutes.

### H2. Make a dump of a good database

```bash
mkdir -p ~/wethaq-datasets
docker exec wethaq-db pg_dump -U wethaq -Fc wethaq_syn > ~/wethaq-datasets/wethaq-syn-v1.dump
```

Only right after D2 said that the fingerprint matches.

### H3. Go back to normal

```bash
cd ~/projects/erp_system
git checkout main
git pull
cd ~/wethaq-infra
docker compose up -d --build backend
```

---

## What was tried, and what was not

| Tried in the cloud workspace, 2026-12-28 | Not tried |
| --- | --- |
| `run_benchmark` on the full dataset with a stand-in for Ollama: 168 replies, a stop after 70 and going on, the refusal of `wethaq`, `wethaq_demo`, of another "today" and of another fingerprint | Any step with Docker, and `wethaq-server` itself |
| `verify_dataset` before and after 173 stored traces: the same fingerprint | `migrate` on the `wethaq_syn` of the server, which was made with older code |
| `verify_tools`: 138,991 figures equal | The real `qwen3:8b` with the 56 questions: **not run** |
| H1 and H2 with the same PostgreSQL commands on a local server: the fingerprint matches after the restore | The run on the CPU of the demo machine, and how long either run takes |
| `score_benchmark` and `report_tables` in tests: filled sheets, half-filled sheets, a changed package, a package of the stand-in | Rating by people |
