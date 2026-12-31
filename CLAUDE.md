# CLAUDE.md

Guidance for Claude Code in this repository. Read this first, then the documents it points to.

## What this repo is

Wethaq (وثاق) is a multi-company, multi-branch ERP with a Django + DRF backend and a React frontend in `frontend/`. It is also an AI Engineering graduation project at New Mansoura University (team of four, leader Ahmed Alaa, supervisor Dr. Hesham Elkady).

The graduation work adds a **conversational analytics agent**: the Django app `analytics_agent`, which answers Arabic/English questions about ERP data by calling validated, read-only tools, then returns grounded numbers and an automatic chart. A second app, `purchase_decisions`, proposes what to buy within a budget (ADR-0006).

## Sources of truth

Read the relevant document before changing behaviour. If documents disagree, this order wins:

1. **The code** is the final authority on what exists today.
2. `docs/00-proposal/graduation-proposal.md` (v2.1, approved) wins on **scope**.
3. `docs/02-requirements/srs.md` and `tool-catalog.md` for requirements (FR-xx, NFR-xx).
4. `docs/04-design/architecture.md` and `docs/adr/` for design decisions.
5. `docs/01-vision/vision-and-scope.md` is the long-term product (mobile). It is **not** graduation scope. ZATCA is in the code (ADR-0010) but not in the graduation scope.

## Hard rules for the analytics agent

These come from the proposal, SRS and ADRs. Do not break them, even if asked casually; raise it instead.

- **The LLM proposes, the server decides.** LLM output is untrusted input. Every number shown to the user comes from a tool, never from the model.
- **No LLM-generated SQL.** The model chooses a tool and parameters from the tool catalog; a validator checks them against a JSON Schema.
- **Read-only.** No tool writes data. Tools run inside a read-only transaction.
- **Scope comes from the JWT only** (company, branch, role). Never from the question or the LLM output.
- **Reuse the ERP's service layer and scoping helpers.** Do not re-implement reports or authorization.
- **Contribution boundary:** new backend code lives only in `backend/apps/analytics_agent/`, `backend/apps/purchase_decisions/` and, for evaluation tooling (synthetic data generator, benchmark, harness), `backend/evaluation/` (OI-03). Do **not** modify `backend/apps/ai_assistant/` (the existing document RAG).
- **Local model only** for development and all evaluation (ADR-0001): Ollama, `qwen3:8b`, `think: false`, temperature 0, fixed seed, `num_ctx` 8192. There is no cloud client in the code.
- Forecasting and anomaly detection are stretch goals, not to be started before the Week 11 gate. The one exception is the simple statistical forecast inside `purchase_decisions` (leader's decision, 2026-12-26).

## Purchase decisions (`backend/apps/purchase_decisions/`)

Read ADR-0006 and `frontend/docs/decision-api-contract.md` first. The leader decided on 2026-12-26:

- Outside the app only wiring is allowed: `INSTALLED_APPS` and one include in `config/urls.py`, before the one of purchases. No change to an ERP model, service or role table.
- `engine/` is plain Python: the standard library only, no Django import, no database. A test checks it.
- The forecast reads 26 weeks of sales. Fewer than 8 weeks of history gives the reason `little_history`. No sale gives a system forecast of 0, which the owner may change.
- `unit_cost` is `Product.average_cost` when the decision is created. A cost of 0 is refused (400).
- The owner's plan and the edited quantities may not go over the budget (400 on `lines`).
- Everything needs `purchases.invoice.create`. The creator may decide. Both people are saved.
- No delete and no correction. After a reject the basis of the outcome is `nothing`.
- Nothing is calculated before the owner's quantities are saved, so no reply can show a proposal too early.
- Never add up percentiles: add up each path, then take the percentiles of the totals.

## The AI engineering team

`docs/06-dev/ai-engineering-team.md` describes the roles (`.claude/agents/`), the cycle and its gates. The leader starts it with `/feature`, `/fix` or `/verify`. In every session, with or without these commands:

- No product code of a new feature before its idea is approved. The leader decides at each gate and is the only one who merges.
- Whoever wrote a change does not review it.
- "It works" comes with the command and its output. Say what was not checked.
- `.claude/hooks/guard.mjs` refuses some actions. When it does, stop and tell the leader; do not look for a way around it.

## Repository layout

```text
backend/            Django 6 project (Python 3.12)
  config/           settings.py reads backend/.env
  apps/             core, users, partners, inventory, sales, purchases, orders, returns, zatca, imports, attachments, notifications, accounting, owners, payroll, ai_assistant, analytics_agent, purchase_decisions
  evaluation/       synthetic data generator, benchmark with gold answers, harness (each has a README)
frontend/           React 19 + TypeScript + Vite UI, Arabic (RTL) and English; start with frontend/README.md
brand/              the brand: guidelines, logo, colours, templates, and the scripts that make them
docs/               all documentation (see docs/README.md)
scripts/            check.mjs: every automatic check on this computer
.claude/            the AI engineering team: agents, commands, guard, exam
```

## Development environment

- Dev machine: macOS. Server: `wethaq-server` (Windows PC, WSL2 Ubuntu 24.04, RTX 3050), reachable only over Tailscale.
- Postgres 16 runs on the server (`wethaq-server:5432`, DB and user `wethaq`).
- Ollama runs on the server GPU (`http://wethaq-server:11434`).
- GPU latency numbers are **not** evidence for the thesis. The demo must run without a GPU (NFR-12); benchmark timing is measured on the reference demo machine.
- Machine setup, server access and troubleshooting: `docs/06-dev/dev-environment.md`.
- Configuration comes from `backend/.env` (template: `backend/.env.example`). Never print, log or commit secrets.

## Commands

Backend (from `backend/`, with `.venv` active):

```bash
python manage.py runserver 9000
DEBUG=False ALLOWED_HOSTS=testserver,localhost python manage.py test          # whole suite
DEBUG=False ALLOWED_HOSTS=testserver,localhost python manage.py test apps.sales  # one app
python manage.py makemigrations --check --dry-run
python manage.py migrate
```

Synthetic data (only on a dedicated database; spec `docs/04-design/synthetic-data-generator.md`):

```bash
WETHAQ_ALLOW_SYNTHETIC_DATA=true SYNTHETIC_USERS_PASSWORD=... \
  python manage.py generate_synthetic_data --profile ci --reset --confirm-wipe
```

Analytics agent: after a change of a tool, a prompt, the model or Ollama (needs `ANALYTICS_FIXED_TODAY=2026-11-15`):

```bash
python manage.py verify_tools          # every tool against the ground truth of wethaq-syn-v1
python manage.py check_llm_contract    # ten questions to the real model; needs Ollama
```

Evaluation (gold answers come from the ground truth only; the harness needs the frozen dataset and Ollama):

```bash
python evaluation/benchmark/gold/compute_gold.py    # are the gold answers what the ground truth gives?
python manage.py run_benchmark --run-id run1        # B1, B2, B3; docs/06-dev/evaluation-runbook.md
```

Purchase decisions: after a change of a rule or a constant of the engine (about 8 minutes, no database):

```bash
python -m apps.purchase_decisions.backtest.run    # writes backtest/RESULTS.md
```

Tests must run with `DEBUG=False` (as CI does): some security tests assume production settings, which are fixed when Django starts.

Frontend (from `frontend/`, Node 22; how to connect it to a backend: `frontend/docs/run-with-backend.md`):

```bash
npm ci
npm run dev        # http://localhost:5173, the origin the backend accepts by default
npm run typecheck
npm test           # Vitest: frontend/tests/
npm run build
```

All automatic checks, as in CI (from the repo root; groups `guard`, `backend`, `frontend`, `security`):

```bash
node scripts/check.mjs
```

Full stack in Docker (from the repo root; CPU only, as in the demo):

```bash
cp .env.example .env     # set DB_PASSWORD and SECRET_KEY
docker compose up -d --build
curl http://localhost:9000/health/
# with an NVIDIA GPU: docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

## Working rules

- **Never commit to `main` directly.** Create a branch (`feat/…`, `fix/…`, `docs/…`, `chore/…`), and open a PR with `gh pr create`, always with `main` as its base. A PR on top of another branch does not reach `main` when it is merged. The branch goes after the merge.
- Conventional commit messages: `feat(analytics): …`, `fix(core): …`, `docs: …`.
- Keep fixes to existing ERP code in **separate PRs** from analytics-agent work, so the contribution boundary stays visible.
- The ERP grows beside the evaluation of Ask Wethaq (leader's decision, 2026-12-26, ADR-0007): an addition is off until a company uses it, and never changes the figures of `wethaq-syn-v1`. Such a feature may bring its backend and its pages in one PR.
- Keep other frontend work in separate PRs from backend changes. If a page needs something the API does not return, add it to `frontend/docs/backend-fixes.md`; do not work around it with invented data.
- Frontend: the code is the design (leader's decision, 2026-12-27, ADR-0013). The look is one ink frame with one sheet, dark by default, gold for the one action of a page (ADR-0022), rules instead of boxes, and the tokens in `frontend/shared/css/tokens.css`. Build pages from the shared components in `frontend/src/components/ui/`. Pages and buttons follow the `permissions` of the signed-in user, never role names. Every number on a page comes from the API. Every user-facing string goes in `src/lib/dict.ts`, in Arabic and in English. Use logical CSS properties, so both directions work.
- The Ask Wethaq page calls `POST /api/analytics/ask/`. Its sample replies are for the development preview only. The agreed reply: `frontend/docs/ask-api-contract.md`.
- There is no Django admin (ADR-0019). What a system admin sets has a page in the web app (`/system`) and an endpoint under `/api/system/`.
- Every model change comes with its migration. Before a PR, `makemigrations --check --dry-run` must report no changes and the tests must pass.
- Never commit `.env` files, `.venv/`, `node_modules/` or `__pycache__/`.
- Update the document in the same change as the code it describes. Record significant technical decisions as a new ADR in `docs/adr/`.
- Verify claims against the code before stating them. If unsure, read the file.

## Language

- Code, comments, commit messages and documentation: **English**.
- Discussion with the team may be in Arabic (Egyptian dialect is fine).
- User-facing analytics answers are written in the question's language.
