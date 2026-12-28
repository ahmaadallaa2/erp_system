# Wethaq — Target Architecture: Conversational Analytics Agent

| | |
| --- | --- |
| Document | DOC-04 System Design: Architecture |
| Version | 0.3 |
| Date | 2026-12-25 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Status | Draft, for team review |
| Diagrams | [diagrams/README.md](diagrams/README.md): 13 diagrams, text sources in `diagrams/source/`, embedded below |
| Inputs | [Proposal v2.1](../00-proposal/graduation-proposal.md) · [SRS v1.0](../02-requirements/srs.md) · [Tool catalog v0.2](../02-requirements/tool-catalog.md) · [API reference](../03-as-is/api-reference.md) · [Generator spec](synthetic-data-generator.md) |
| Decisions | [ADR-0001 LLM](../adr/0001-local-llm-model.md) · [ADR-0002 Charts](../adr/0002-chart-library.md) · [ADR-0003 Structured output](../adr/0003-structured-output.md) · [ADR-0004 Traces](../adr/0004-trace-storage.md) |
| Verified against code | `erp_system` commit `8bf0922` (2026-12-03) |

This document describes **how** the graduation release is built. The SRS says **what** it must do; requirement IDs (FR-xx, NFR-xx) refer to it. Detailed AI-layer prompts and the visualization rules catalogue will go into `ai-layer.md`; UI foundations into `design-system.md`.

**Changes in 0.3 (2026-12-25, agent built):** the reply, status codes and `reason_code` of §8 as agreed with the page; no cloud client (§10, §13); the page as it is (§11). How the code differs from the plan of the first slice: [foundation §12.1](analytics-agent-foundation.md).

**Changes in 0.2 (DOC-05, 2026-12-04):** all inline diagrams replaced by the generated diagrams in [diagrams/](diagrams/README.md); new deployment views (§3.2) and data contracts (§4.4); validator result kinds, the plan field `final` and the explanation fallback in §5.1; `run_id` removed from the API and the data model (§8, §9); two new trust-boundary rows (§12); the open items found while drawing are listed in §16.1. All design changes listed in §16.1 as decided were agreed by the team on 2026-12-04.

---

## 1. Goals and design principles

1. **The LLM proposes, the server decides.** LLM output is untrusted input (C-1, NFR-03). Every number comes from a tool, never from the model.
2. **Reuse the ERP's own logic and authorization.** Tools call the existing service layer and scoping helpers; they do not re-implement reports.
3. **Deterministic wherever possible.** Date resolution, entity resolution, chart selection and derived numbers are code, not LLM output. The LLM is used for the two things code cannot do well: understanding the question and writing the explanation.
4. **Everything is traced.** Every question produces one append-only trace, whatever the outcome (FR-24, ADR-0004).
5. **Clear contribution boundary.** All new code lives in `backend/apps/analytics_agent/` and `frontend/src/features/analytics/`; `ai_assistant` is untouched (D4, C-5).

---

## 2. System context

![System context, C4 level 1](diagrams/exported/c4-1-context.svg)

*Figure 2.1 — System context (C4 level 1, Target). Source: [c4-1-context.mmd](diagrams/source/c4-1-context.mmd).*

Ollama and PostgreSQL are not external systems: we deploy, configure and pin them, so they are containers of Wethaq (§3). The only external systems are the optional cloud LLM (D2) and the model registries used at first start. The evaluation harness is part of Wethaq and runs inside the backend container (OI-03).

---

## 3. Containers and deployment

| Container | Technology | Notes |
| --- | --- | --- |
| `frontend` | nginx serving the React 19 + TS + Vite build; proxies `/api/` to the backend (OI-16) | Charts are our own SVG, moved by GSAP (ADR-0002, ADR-0013). Added to Compose when the new UI exists |
| `backend` | Django 6 + DRF under gunicorn | New app `analytics_agent`; the evaluation harness runs here as `manage.py` commands (OI-03). Gunicorn runs with `--timeout 150` (see 3.1) |
| `db` | PostgreSQL 16 | Existing schema plus three new trace tables |
| `ollama` | `ollama/ollama:0.40.19`, CPU by default | Model pulled by the one-shot `ollama-init` service, pinned by digest (ADR-0001); GPU override in `docker-compose.gpu.yml` |

![Containers, C4 level 2](diagrams/exported/c4-2-containers.svg)

*Figure 3.1 — Containers (C4 level 2, Target + As-is). Source: [c4-2-containers.mmd](diagrams/source/c4-2-containers.mmd).*

Docker Compose (D7, NFR-12) brings up `db`, `ollama`, `ollama-init` and `backend` on one machine without a GPU; only `127.0.0.1:9000` is published. Developers use PostgreSQL and Ollama on the shared `wethaq-server` ([dev-environment.md](../06-dev/dev-environment.md)); running Ollama natively on a Mac stays an offline option (Docker on macOS has no Metal access), see OI-18.

### 3.1 Request model: synchronous, with explicit budgets

The ask endpoint is **synchronous** for the MVP: one HTTP request per question, answered within the 120 s budget (NFR-07). No task queue is added; that keeps the stack small and the latency measurement honest.

⚠️ **Found in the code:** `backend/railway.toml` starts gunicorn with the default 30 s worker timeout, which would kill CPU LLM requests. `backend/Dockerfile` (Compose) now runs gunicorn with `--timeout 150 --workers 2 --threads 4`, so one slow question does not block other users; `railway.toml` still needs the same change (§16 item 1). If the bake-off shows p95 close to 120 s, the fallback is streaming progress events (SSE); that would need its own ADR.

---

### 3.2 Deployment views

![Development environment](diagrams/exported/deploy-dev.svg)

*Figure 3.2 — Development environment: laptops, `wethaq-server` over Tailscale, GitHub CI (As-is). Source: [deploy-dev.mmd](diagrams/source/deploy-dev.mmd).*

![Demo deployment](diagrams/exported/deploy-demo.svg)

*Figure 3.3 — Demo deployment with Docker Compose (As-is + Target). Source: [deploy-demo.mmd](diagrams/source/deploy-demo.mmd). Demo-day choices (server with GPU, offline fallback) are open item OI-19 (ADR-0005).*

---

## 4. Backend components

![Components of analytics_agent, C4 level 3](diagrams/exported/c4-3-analytics-agent.svg)

*Figure 4.1 — Components of `analytics_agent` (C4 level 3, Target). Source: [c4-3-analytics-agent.mmd](diagrams/source/c4-3-analytics-agent.mmd).*

\* The dashboard aggregation lives inside `DashboardSummaryAPIView.get` (`backend/apps/core/api/dashboard.py`). It is extracted, unchanged, into `apps/core/services/dashboard.py`, which the view and the tool both call. This is the only change to existing apps, and it is behavior-preserving.

### 4.1 Package layout

```text
backend/apps/analytics_agent/
├── api/            views.py, serializers.py, urls.py, permissions.py
├── agent/          orchestrator.py, llm_client.py, plan_schema.py, validator.py,
│                   resolvers.py, grounding.py, prompts/ (versioned templates)
├── tools/          base.py, registry.py, report_tools.py, helper_tools.py
├── viz/            spec.py (Pydantic VizSpec v1), planner.py (rules)
├── models/         conversation.py, trace.py
├── management/commands/   purge_analytics_traces.py
├── migrations/     incl. RunSQL append-only trigger (ADR-0004)
└── tests/
backend/evaluation/ benchmark/ (JSON) with gold answers (read-only), harness/ with the baselines B1/B2,
                    run as manage.py commands inside the backend container (OI-03);
                    under backend/ because the image is built from ./backend
```

### 4.2 Tool interface

```python
class Tool(Protocol):
    name: str                        # unique, matches tool-catalog.md
    kind: Literal["report", "helper"]
    params_model: type[BaseModel]    # Pydantic v2; source of the JSON Schema (ADR-0003)
    output_shape: OutputShape        # scalar | series | ranked | table | sections
    default_intent: Intent

    def is_permitted(self, ctx: ToolContext) -> bool: ...
    def run(self, ctx: ToolContext, params: BaseModel) -> Facts: ...

@dataclass(frozen=True)
class ToolContext:                   # built ONLY from request.user, never from the LLM
    user: User
    company: Company
    branch: Branch | None            # None for company-wide users, same rule as report_branch()
    tz: ZoneInfo
    currency: str
    deadline: float                  # monotonic time; tool timeout = min(10 s, remaining)
```

- **Permissions** reuse the existing helpers: every tool requires `has_role(user, "AIUser")` at the endpoint; accounting tools also require `has_erp_action_permission(user, "accounting.reports.view")` (the same check as `CanViewAccountingReports`).
- **Scope**: report tools pass `company` and `branch` to the services exactly as `report_branch()` in `accounting/api/report_views.py` does. Helper tools filter `company=ctx.company`, `status="posted"`, then `scope_queryset_to_user_branch(...)`.
- **Output** is serialized with the same DRF serializers the endpoints use where they exist, so tool facts equal API responses. Decimals are strings.
- The **registry** is the single list of tools (NFR-09). The prompt's tool list and the JSON Schema are generated from it.

### 4.3 Change to the tool catalog: entity references (accepted)

The catalog makes `lookup_entity` a tool that the agent calls before, for example, `sales_summary`. On CPU, that costs a whole extra LLM round trip (10–30 s) for most entity questions.

**Proposal:** entity parameters accept an `EntityRef` that is **either** a UUID **or** `{ "name": "..." }`. The validator resolves names deterministically with the same lookup helper (name, code or SKU, company-scoped). Exactly one match → the UUID is used and shown in provenance; zero or several matches → `clarify` with the candidates (FR-05, FR-15). `lookup_entity` stays in the catalog for direct "do we have a customer called X?" questions.

**Accepted 2026-12-04** and specified in [tool catalog v0.2](../02-requirements/tool-catalog.md) (*Entity references* and the `lookup_entity` matching rules: normalization, three tiers, the first tier with a match decides).

---

### 4.4 Data contracts

![Data contracts](diagrams/exported/class-contracts.svg)

*Figure 4.2 — Data contracts of the ask pipeline: Plan, Period, EntityRef, ToolContext, Tool, ValidationResult, Facts, VizSpec, AskResponse (Target). Source: [class-contracts.puml](diagrams/source/class-contracts.puml).*

---

## 5. The ask pipeline

![Activity: from question to one of five outcomes](diagrams/exported/act-ask-outcomes.svg)

*Figure 5.1 — Activity: validation kinds, one repair, budgets, re-planning, grounding and the five outcomes (Target). Source: [act-ask-outcomes.puml](diagrams/source/act-ask-outcomes.puml).*

![Sequence: a two-step question](diagrams/exported/seq-ask-pipeline.svg)

*Figure 5.2 — Sequence: a two-step question answered with grounded numbers (Target). Source: [seq-ask-pipeline.mmd](diagrams/source/seq-ask-pipeline.mmd).*

![Sequence: failure paths and fallbacks](diagrams/exported/seq-ask-failures.svg)

*Figure 5.3 — Sequence: every non-happy path ends in a structured outcome and a trace (Target). Source: [seq-ask-failures.mmd](diagrams/source/seq-ask-failures.mmd).*

### 5.1 Steps in detail

| # | Step | Owner | Rules |
| --- | --- | --- | --- |
| 1 | Auth and role | API | JWT; `IsCompanyMember`; `AIUser` (FR-26). Question 1–1000 chars (FR-01) |
| 2 | Language | `resolvers.detect_language` | Share of Arabic-script letters; stored on the turn and used for the reply (FR-02) |
| 3 | Context | Orchestrator | Last 5 turns of the same conversation: question, plan and resolved params, **not** facts (keeps the prompt small) |
| 4 | Plan | LLM | JSON Schema-constrained (ADR-0003). Stable system prompt first, then tool list, then context, then question (Ollama KV-cache reuse) |
| 5 | Validate | Validator | L1 parse (guaranteed by the grammar) → L2 Pydantic per tool → L3 semantics: tool exists, permission, `Period` resolved, `EntityRef` resolved (through `lookup_entity`, read-only, OI-17), budget ≤ 3 calls, injected scope keys dropped and logged (FR-07–FR-10). The result has one of three kinds (OI-12): **valid**; **repairable error** (types, ranges, unknown tool, `answer` before any facts) → step 6; **terminal verdict** (no permission → `refused`; 0 or several entity matches or a missing period → `clarification`) |
| 6 | Repair | Orchestrator | Repairable errors only: one repair call with the validation errors; still invalid → structured failure (FR-06) |
| 7 | Execute | Tool | `transaction.atomic()` + `SET TRANSACTION READ ONLY` + `SET LOCAL statement_timeout = '10s'` (FR-12, NFR-07) |
| 8 | Re-plan | LLM | Only when the plan says `final = false` (OI-06) and budget remains; total LLM planning calls ≤ 3. A plan with `final = false` and no budget left → `failed` |
| 9 | Derive | Orchestrator | Server computes derived numbers the explanation may need (totals, share %, change vs previous period) and adds them to the facts as `derived` |
| 10 | Visualize | `viz/planner` | Rules → `VizSpec` (Section 7) |
| 11 | Explain | LLM | Free text, 2–4 sentences, question language, prompt contains only the compact facts + derived values (FR-22). If the call fails or no time is left: template explanation, `error_code = explanation_failed` (OI-05) |
| 12 | Ground | `grounding` | Section 6. Pass → LLM text; fail → deterministic template text, flagged in the trace (FR-13) |
| 13 | Trace | Orchestrator | Single write in `finally` (ADR-0004), including the derived values and any clarification with its candidates (OI-13) |

### 5.2 Outcomes

Every response has exactly one `outcome`:

| Outcome | When | Numbers shown? |
| --- | --- | --- |
| `answered` | Tools ran, grounding passed or template used | Yes |
| `clarification` | Missing period, ambiguous entity, unknown metric (FR-15) | No |
| `refused` | Write request (FR-14), permission denied (FR-11, US-10), injection attempt (NFR-03) | No |
| `not_available` | No tool can answer, for example margin per product (FR-17) | No |
| `failed` | Invalid plan after repair, tool error or timeout, LLM unavailable, budget exceeded (FR-16, NFR-06) | No |

### 5.3 Dates and the company time zone (FR-04)

The plan never contains computed dates for relative expressions. It contains a `Period`:

```json
{ "relative": "last_month" }          // this_month, last_month, this_quarter, last_quarter,
                                      // this_year, last_year, ytd, last_n_days (+ n), month (+ "2026-03")
{ "start_date": "2026-01-01", "end_date": "2026-03-31" }
```

`resolvers.resolve_period(period, ctx.tz, today)` turns it into explicit dates, which appear in the provenance panel. `today` is injectable, so the harness is reproducible against a frozen dataset (NFR-10).

⚠️ **Found in the code:** `Company` has **no time zone or currency field**, and `SystemSetting` is a global singleton (`default_currency="EGP"`, `TIME_ZONE="UTC"`). For this release:

- Time zone: new setting `ANALYTICS_DEFAULT_TIMEZONE = "Asia/Riyadh"` (SRS A-4).
- Currency: `SystemSetting.default_currency`, which the synthetic generator sets to `SAR` (both demo companies use SAR).
- Per-company time zone and currency belong to the product roadmap (multi-currency is out of scope, SRS 7).

---

## 6. Grounding check (FR-13)

1. Extract every number from the explanation: normalize Arabic-Indic digits (٠–٩), the Arabic decimal separator (٫) and thousands separators (, ٬), percentages and currency words (SAR, ريال, ر.س).
2. Build the allowed set: all numeric values in the facts and in `derived`, plus the date parts of the resolved periods, plus small counting words (1–10).
3. A number passes if it equals an allowed value after rounding to the precision written (tolerance 0.01 for currency, NFR-08).
4. Any failing number → the answer uses the **template explanation** for that intent (for example "Total sales from {start} to {end} were {total} SAR."), and the trace records `grounding_passed = false` and the offending numbers. That data feeds the hallucination metric (proposal 8.3).

The LLM is told not to calculate; anything it might want to calculate is precomputed in step 9.

---

## 7. Visualization

### 7.1 VizSpec v1 (ADR-0002)

```json
{
  "version": "1",
  "intent": "trend",
  "mark": "line",
  "language": "ar",
  "direction": "rtl",
  "title": "المبيعات الشهرية 2026-01-01 → 2026-11-30",
  "x": { "field": "label", "type": "temporal", "title": "الشهر" },
  "y": { "field": "value", "type": "quantitative", "format": "currency", "unit": "SAR", "title": "الإيراد" },
  "kpis": [],
  "table": {
    "columns": [ { "field": "label", "title": "الشهر" }, { "field": "value", "title": "الإيراد", "format": "currency" } ],
    "rows": [ { "label": "2026-01", "value": "125000.00" } ]
  },
  "source": { "tool_call_seq": 1 }
}
```

`table` is always present (FR-20). `mark = none` is used for clarification, refusal and failure outcomes.

### 7.2 Encoding rules (FR-18, FR-19)

| Facts shape | Intent | Mark |
| --- | --- | --- |
| One scalar, or a few named scalars (dashboard, net profit) | `kpi` | `kpi` |
| Series over months/dates | `trend` | `line` (`bar` if ≤ 3 points) |
| Ranked categories (customers, products, suppliers) | `comparison` | `bar` (horizontal if > 8 categories or long labels) |
| Parts of a total (by branch, by payment method) | `composition` | `bar` sorted desc (no pie charts) |
| Value buckets | `distribution` | `bar` |
| Many columns or detail rows (ledger, movements, trial balance) | `table` | `table` |

The LLM's suggested intent is used only when it is compatible with the shape; otherwise the rule wins and the override is recorded.

**Several calls in one answer.** One call is shown with its rows: the last one, or the last chart before it when the last one has only a figure. Above it stands a figure for every call. A ranking that is not shown also gives its first name. Each figure says whose it is, and its period when the calls have different ones. The text of the server and the facts given to the model name the same records.

---

## 8. API

All endpoints are under `/api/analytics/`, use JWT, and require `IsCompanyMember`.

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `ask/` | AIUser | Ask a question; optional `conversation_id` |
| GET | `conversations/` | AIUser | The caller's own conversations |
| GET | `conversations/{id}/` | AIUser (owner) | Turns with answers and viz specs |
| GET | `traces/` | AIAdmin | Company traces; filters: date, user, outcome (FR-25) |
| GET | `traces/{id}/` | AIAdmin | Full trace incl. tool calls and facts |
| GET | `tools/` | AIUser | Tool names and descriptions, for the UI's help and provenance |

No PUT/PATCH/DELETE on traces (NFR-11). The evaluation harness (`manage.py run_benchmark`) uses no special header: it records the `turn_id` of every benchmark answer, exports those traces and writes a hash manifest (OI-03). It calls the endpoint inside its own process, with a JWT, and not over port 8000, so that the settings it records are the settings that answered ([harness README](../../backend/evaluation/harness/README.md)). Response for `ask/`:

```json
{
  "turn_id": "uuid", "conversation_id": "uuid", "question": "…",
  "outcome": "answered", "language": "ar",
  "answer": "…", "explanation_source": "llm",
  "viz": { "…VizSpec…": "with kpis, x, y and table" },
  "clarification": null, "candidates": [], "reason_code": null, "document_count": 812,
  "provenance": {
    "tools": [ { "name": "sales_summary", "params": { "start_date": "2026-11-01", "end_date": "2026-11-15", "metric": "revenue", "group_by": "month" } } ],
    "data_source": "Posted sales invoices", "currency": "SAR", "timezone": "Asia/Riyadh",
    "period": { "start_date": "2026-11-01", "end_date": "2026-11-15" },
    "scope": { "company": "…", "branch": null }, "data_as_of": "2026-11-15T20:59:59Z"
  },
  "timings_ms": { "total": 23110, "llm": 20480, "tools": 410 }
}
```

The request also takes `candidate_id`, one of the candidates of the turn before. The field-by-field contract with the page is [ask-api-contract.md](../../frontend/docs/ask-api-contract.md).

`reason_code` is one of: `write_request`, `permission_denied`, `no_data_scope` (refused); `out_of_scope` (not_available); `missing_period`, `ambiguous_entity`, `entity_not_found`, `unknown_metric`, `too_broad` (clarification); `llm_unavailable`, `llm_model_missing`, `llm_timeout`, `invalid_plan`, `budget_exceeded`, `tool_timeout`, `tool_error`, `trace_write_failed`, `internal_error` (failed).

| Status | When |
| --- | --- |
| 200 | Every question that was accepted, whatever its outcome |
| 400 | Question empty or over 1,000 characters; `conversation_id` that is not the caller's; `candidate_id` that was not offered |
| 401, 403 | Not signed in; no `AIUser` role |
| 429 | More than `ANALYTICS_THROTTLE_RATE` questions |

---

## 9. Data model (ADR-0004)

![Trace tables ERD](diagrams/exported/erd-traces.svg)

*Figure 9.1 — Trace tables (crow's foot, Target). Source: [erd-traces.puml](diagrams/source/erd-traces.puml).*

Constraints and indexes: unique `(conversation, turn_index)`; index `(company, created_at)`. Append-only trigger on `AgentTurn` and `ToolCallRecord`. `run_id` was removed (OI-03, decided).

Decided in DOC-05 (shown in Figure 9.1): trace models are plain `models.Model` with a UUID key, not `BaseModel`, which writes `AuditLog` rows and `updated_*` on every save (OI-07); trace FKs use `on_delete=PROTECT` (OI-08); `AgentTurn.branch_id` records the scope used (OI-09); `UNIQUE (turn_id, seq)` and `status` ∈ {ok, error, timeout, denied} (OI-10); `AgentTurn.derived` and `AgentTurn.clarification` (OI-13); the trigger also covers `TRUNCATE` and `turn_index` is allocated with `select_for_update` (OI-15).

---

## 10. LLM client

- `LLMClient` interface with `OllamaClient`. It refuses a model with a `cloud` tag, which Ollama would serve through the same local address (OI-30).
- **Cloud (D2, C-4, NFR-05):** no cloud client was written (2026-12-25). The guard described in DOC-05 is needed only if the team decides to add one.
- Settings per call: model and digest (ADR-0001), `format` schema (ADR-0003), temperature 0, seed, `num_ctx`, `think: false`, timeout `min(60 s, remaining budget)`.
- The client records wall time and Ollama's own counters (prompt and generated tokens and their durations) into `timings`, which separates prompt-processing cost from generation cost in the latency analysis.

---

## 11. Frontend

The page is `/ask`, in `frontend/src/pages/ask-wethaq/`: `AskWethaqPage.tsx`, `components/`, `contract.ts` (the types of §8), `mapper.ts` (the only place that reads them) and `format.ts`.

- Clarification candidates render as chips; choosing one sends a follow-up in the same conversation.
- The trace viewer for AIAdmin is a simple list and detail view (FR-25).
- RTL, font and number-format rules: ADR-0002, decision 3.

---

## 12. Security and trust boundaries

![Trust boundaries](diagrams/exported/trust-boundaries.svg)

*Figure 12.1 — Trust boundaries of the ask path (Target). Source: [trust-boundaries.mmd](diagrams/source/trust-boundaries.mmd).*

| Boundary | Threat | Control | Req |
| --- | --- | --- | --- |
| User → API | Unauthorized use | JWT, `IsCompanyMember`, `AIUser` | FR-26 |
| LLM → Validator | Invented tools, bad params, SQL text, scope injection | Constrained schema; allowlist; L2/L3 validation; scope keys not in schema and dropped if present; no SQL path exists | FR-06–FR-09, C-1, NFR-01 |
| Validator → Tools | Cross-company or cross-branch data | `ToolContext` built from `request.user` only; existing scoping helpers; per-tool tenancy tests | FR-09, FR-11, NFR-04 |
| Tools → DB | Writes | Read-only transaction; tools only call read services | FR-12, C-2 |
| Prompt content | Prompt injection in the question or in entity names | Delimited user content; instructions never taken from data; injection items in the benchmark | NFR-03 |
| Tool facts → prompts | Second-order injection: names and text from the database go back into re-plan and explanation prompts | Facts and entity names are delimited as data, like the question | NFR-03 |
| LLM → answer | Numbers that are not in the facts | Grounding check against facts and derived values; template explanation on failure | FR-13 |
| Backend → Cloud | Real data leaving (the question and the facts) | No cloud client exists (Section 10) | C-4, NFR-05 |
| Traces | Tampering, secret leakage | Append-only trigger; no secrets or JWTs stored | NFR-02, NFR-11 |

A static check in CI fails if `analytics_agent` contains `cursor(`, `.raw(` or `.extra(` (NFR-01).

---

## 13. Configuration

| Setting | Default | Purpose |
| --- | --- | --- |
| `OLLAMA_HOST` | `http://ollama:11434` | LLM endpoint |
| `ANALYTICS_MODEL` / `ANALYTICS_MODEL_DIGEST` | `qwen3:8b` / pinned after bake-off | ADR-0001 |
| `ANALYTICS_NUM_CTX` | `8192` | Prompt + schema fit |
| `ANALYTICS_DEFAULT_TIMEZONE` | `Asia/Riyadh` | FR-04, SRS A-4 |
| `ANALYTICS_FIXED_TODAY` | unset | Evaluation and demo settings: fixed "today" for every default date, so relative dates are reproducible (OI-11). Must equal the dataset manifest's `fixed_today` (2026-11-15 for `wethaq-syn-v1`); the demo UI shows "data as of" this date (generator spec S-09, 2026-12-04) |
| `ANALYTICS_MAX_TOOL_CALLS` | `3` | FR-10 |
| `ANALYTICS_TOOL_TIMEOUT_S` / `_LLM_TIMEOUT_S` / `_QUESTION_TIMEOUT_S` | `10` / `60` / `120` | NFR-07 |
| `ANALYTICS_CONTEXT_TURNS` | `5` | FR-03 |
| `ANALYTICS_SEED` | `42` | ADR-0001 |
| `ANALYTICS_THROTTLE_RATE` | `20/minute` | Questions per user: the model answers one at a time |

Secrets come from the environment only (NFR-02).

---

## 14. Testing strategy (summary)

| Level | What | Requirement |
| --- | --- | --- |
| Unit | Each tool: params, scope (branch vs company-wide user, second company), permission | NFR-09, NFR-04 |
| Unit | Validator negative classes; `resolve_period`; entity resolution; grounding extractor (Arabic digits) | FR-07–FR-09, FR-04, FR-13 |
| Unit | Viz rules per shape | FR-19 |
| Integration | Orchestrator with a **fake LLM** returning scripted plans: every outcome path, fault injection (tool error, timeout, LLM down) | FR-14–FR-17, NFR-06 |
| Integration | Read-only enforcement: a tool that tries to write fails | FR-12 |
| Contract | Plan schema accepted by the real Ollama version (Week 3 spike) | ADR-0003 |
| End to end | Evaluation harness over the frozen dataset and benchmark | FR-31, FR-32 |

The fake LLM is what makes most tests fast and deterministic; the real model is only needed for the harness and the bake-off.

---

## 15. Requirement coverage

| Requirement | Where |
| --- | --- |
| FR-01–FR-05 | §5.1 steps 1–5, §5.3, §4.3 |
| FR-06–FR-10 | ADR-0003, §5.1 steps 4–8 |
| FR-11, FR-12 | §4.2, §5.1 step 7 |
| FR-13, FR-22 | §6, §5.1 steps 9–12 |
| FR-14–FR-17 | §5.2 |
| FR-18–FR-21 | §7, ADR-0002, §11 |
| FR-23–FR-26 | §8, §9, ADR-0004 |
| FR-27–FR-33 | `backend/evaluation/`; data generator: [synthetic-data-generator.md](synthetic-data-generator.md); [eval-pipeline](diagrams/source/eval-pipeline.mmd); benchmark, gold answers and harness: [benchmark README](../../backend/evaluation/benchmark/README.md), [harness README](../../backend/evaluation/harness/README.md) |
| NFR-01–NFR-12 | §12, §13, §3, ADR-0001 |

---

## 16. Open items and risks found during design

| # | Item | Proposed handling | Owner |
| --- | --- | --- | --- |
| 1 | Gunicorn 30 s default timeout in `railway.toml` | Set `--timeout 150 --workers 2 --threads 4` in Compose and Railway. **Done for Compose** (`backend/Dockerfile`); `railway.toml` still open | Integration |
| 2 | No company time zone / per-company currency | Settings for this release (§5.3); roadmap item | Backend |
| 3 | Dashboard logic inside the view | Extract to `apps/core/services/dashboard.py`, behavior-preserving, with a test | Backend |
| 4 | `EntityRef` change to the tool catalog | **Done**: accepted 2026-12-04, tool catalog v0.2 | Team |
| 5 | Grammar support for unions in Ollama `format` | Week 3 spike; flat-params fallback (ADR-0003) | AI |
| 6 | No Docker Compose file in the repo yet | **Done** for `db`, `ollama` (+ one-shot model pull), `backend`; GPU override in `docker-compose.gpu.yml`. `frontend` is added when the new UI exists | Integration |
| 7 | `index.html` is `lang="en"`; font has no Arabic glyphs | Fix in the Week 5 RTL spike (ADR-0002) | Frontend |
| 8 | CPU latency may approach 120 s on multi-step items | Measure in bake-off; §4.3 and KV-cache ordering reduce calls; SSE as fallback ADR | AI |
| 9 | SRS open item 5 (product-margin helper) | **Decided 2026-12-04**: not in this release; answered with FR-17 (SRS v1.0 §8) | Team |

### 16.1 Open items found while drawing the diagrams (DOC-05)

Found while drawing and in the independent review of the diagrams (2026-12-04). "Decided" items were agreed by the team on 2026-12-04 and are recorded in the ADRs named in the last column (ADR-0003 and ADR-0004 Amendment 1); "Open" items still need a decision. Diagrams cite these numbers as `OI-nn`.

| # | Item | Proposal | Status | Affects |
| --- | --- | --- | --- | --- |
| OI-01 | `ai_assistant` asks Ollama for `llama3` (`qa_service.py:5`); Compose pulls only `qwen3:8b` | Pull `llama3` in `ollama-init` too, or leave document Q&A out of the demo (C-5 forbids changing `ai_assistant`) | Open | c4-2, deploy-demo, ADR-0005 |
| OI-02 | First start downloads the Ollama model and the Hugging Face embedding model | Pre-warm the `ollama` and `hf-cache` volumes before demo day | Open | deploy-demo, ADR-0005 |
| OI-03 | Harness location, trace export and `run_id` | Harness runs inside the backend container (`manage.py`): API at `localhost:8000`, Ollama at `ollama:11434` for B1, trace export by `turn_id` with a hash manifest. `run_id` column, index and filter are removed. `evaluation/` moves under `backend/`, because the image is built from `./backend` | **Decided** | c4-1, c4-2, eval-pipeline, erd-traces, architecture §8/§9 |
| OI-04 | `~/wethaq-infra/docker-compose.yml` on the server is not in git | Add it under `infra/dev-server/` | Open | deploy-dev |
| OI-05 | Explanation call fails, or no time is left, after the tools succeeded | Answer with the template explanation; `error_code = explanation_failed` | **Decided** | act-ask-outcomes, seq-ask-failures |
| OI-06 | When does the orchestrator re-plan? | Plan field `final` (default `true`); re-plan only if `final = false` and budget remains; `answer` is valid only after observations | **Decided** | class-contracts, act, seq, ADR-0003 |
| OI-07 | Trace model base class | Plain `models.Model` with a UUID key (like `DocumentChunk`), not `BaseModel`, which writes `AuditLog` and `updated_*` on every save | **Decided** | erd-traces |
| OI-08 | Foreign keys from trace tables | `on_delete=PROTECT` (User is hard-deleted and `User.company` is `CASCADE`) | **Decided** | erd-traces |
| OI-09 | Trace does not record the scope used | `AgentTurn.branch_id`: snapshot of `ToolContext.branch` (null for company-wide users) | **Decided** | erd-traces |
| OI-10 | Tool-call records | `UNIQUE (turn_id, seq)`; `status` ∈ {ok, error, timeout, denied} | **Decided** | erd-traces |
| OI-11 | Relative dates during evaluation depend on the run day | Server setting `ANALYTICS_FIXED_TODAY`, honored in evaluation settings and (since 2026-12-04, generator spec S-09) demo settings, used by every default date | **Decided** | eval-pipeline |
| OI-12 | Validator results | Three kinds: `valid`; `repairable error` (types, ranges, unknown tool, `answer` before observations) → one repair; `terminal verdict` (permission → refused; 0 or several entity matches, missing period → clarification) | **Decided** | act, seq-ask-failures, architecture §5.1 |
| OI-13 | Values not stored in the trace | `AgentTurn.derived` (grounding allow-list) and `AgentTurn.clarification` (text + candidates, for the next turn) | **Decided** | erd-traces, class-contracts |
| OI-14 | `facts_sha256` overstated in ADR-0004 | It detects accidental change only; tamper evidence comes from the hash manifest written at export (OI-03) | **Decided** | erd-traces, ADR-0004 |
| OI-15 | Append-only gaps | Trigger also `BEFORE TRUNCATE`; allocate `turn_index` with `select_for_update` (concurrent asks); the purge variable guards against accidents, not against the app's own DB role | **Decided** | erd-traces, ADR-0004 |
| OI-16 | How the frontend is served | nginx serves the React build and proxies `/api/` to the backend (one origin, no CORS) | **Decided** | c4-2, deploy-demo |
| OI-17 | Entity lookup during validation | Resolvers call `lookup_entity` (helper tool), so it runs read-only with the 10 s timeout | **Decided** | c4-3, sequences |
| OI-18 | ADR-0001 and architecture §3 tell Mac developers to run Ollama natively; dev-environment.md uses the shared server | Reconcile the docs (server by default, native Ollama as an offline option) | Open | ADR-0001, architecture §3 |
| OI-19 | Demo-day deployment | ADR-0005: server with GPU over Tailscale, Mac fallback, recorded video | Open | deploy-demo |
