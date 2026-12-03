# Wethaq — Target Architecture: Conversational Analytics Agent

| | |
| --- | --- |
| Document | DOC-04 System Design: Architecture |
| Version | 0.1 (draft) |
| Date | 2026-12-01 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Status | Draft, for team review |
| Inputs | [Proposal v2.1](../00-proposal/graduation-proposal.md) · [SRS](../02-requirements/srs.md) · [Tool catalog](../02-requirements/tool-catalog.md) · [API reference](../03-as-is/api-reference.md) |
| Decisions | [ADR-0001 LLM](../adr/0001-local-llm-model.md) · [ADR-0002 Charts](../adr/0002-chart-library.md) · [ADR-0003 Structured output](../adr/0003-structured-output.md) · [ADR-0004 Traces](../adr/0004-trace-storage.md) |
| Verified against code | `erp_system` commit `b50d2f2` (2026-12-01) |

This document describes **how** the graduation release is built. The SRS says **what** it must do; requirement IDs (FR-xx, NFR-xx) refer to it. Detailed AI-layer prompts and the visualization rules catalogue will go into `ai-layer.md`; UI foundations into `design-system.md`.

---

## 1. Goals and design principles

1. **The LLM proposes, the server decides.** LLM output is untrusted input (C-1, NFR-03). Every number comes from a tool, never from the model.
2. **Reuse the ERP's own logic and authorization.** Tools call the existing service layer and scoping helpers; they do not re-implement reports.
3. **Deterministic wherever possible.** Date resolution, entity resolution, chart selection and derived numbers are code, not LLM output. The LLM is used for the two things code cannot do well: understanding the question and writing the explanation.
4. **Everything is traced.** Every question produces one append-only trace, whatever the outcome (FR-24, ADR-0004).
5. **Clear contribution boundary.** All new code lives in `backend/apps/analytics_agent/` and `frontend/src/features/analytics/`; `ai_assistant` is untouched (D4, C-5).

---

## 2. System context

```mermaid
flowchart LR
    U[ERP user<br/>AIUser role] -->|question, JWT| FE[React SPA<br/>Conversational Analytics page]
    A[AI admin / evaluator<br/>AIAdmin role] -->|traces| FE
    H[Evaluation harness<br/>evaluation/] -->|HTTP, test users| BE
    FE -->|REST + JWT| BE[Django backend<br/>analytics_agent + existing apps]
    BE -->|ORM, read-only tx| DB[(PostgreSQL)]
    BE -->|HTTP, JSON Schema| OL[Ollama<br/>local LLM]
    BE -.->|synthetic data only, D2| CL[Cloud LLM API<br/>demo fallback]
```

---

## 3. Containers and deployment

| Container | Technology | Notes |
| --- | --- | --- |
| `frontend` | React 19 + TS + Vite, built and served statically | New dependency: Recharts (ADR-0002) |
| `backend` | Django 6 + DRF under gunicorn | New app `analytics_agent`. Gunicorn **must** run with `--timeout 150` (see 3.1) |
| `db` | PostgreSQL | Existing schema plus three new trace tables |
| `ollama` | `ollama/ollama`, CPU | Model pulled at first start, pinned by digest (ADR-0001) |

Docker Compose (D7, NFR-12) brings up these four services on one machine without a GPU. On a Mac during development, run Ollama natively (Docker on macOS has no Metal access) and set `OLLAMA_HOST`.

### 3.1 Request model: synchronous, with explicit budgets

The ask endpoint is **synchronous** for the MVP: one HTTP request per question, answered within the 120 s budget (NFR-07). No task queue is added; that keeps the stack small and the latency measurement honest.

⚠️ **Found in the code:** `backend/railway.toml` starts gunicorn with the default 30 s worker timeout, which would kill CPU LLM requests. The Compose and Railway commands must use `--timeout 150` and a threaded worker (`--workers 2 --threads 4`) so one slow question does not block other users. If the bake-off shows p95 close to 120 s, the fallback is streaming progress events (SSE); that would need its own ADR.

---

## 4. Backend components

```mermaid
flowchart TB
    subgraph analytics_agent
      API[api/<br/>views, serializers, permissions]
      ORC[agent/orchestrator.py<br/>bounded loop + budgets]
      LLM[agent/llm_client.py<br/>Ollama · Cloud guard]
      SCH[agent/plan_schema.py<br/>Plan, Period, EntityRef]
      VAL[agent/validator.py<br/>L2 types · L3 semantics]
      RES[agent/resolvers.py<br/>dates · entities · language]
      GRD[agent/grounding.py<br/>number check · template fallback]
      REG[tools/registry.py]
      TR[tools/report_tools.py]
      TH[tools/helper_tools.py]
      VIZ[viz/planner.py + viz/spec.py]
      TRC[models/ Conversation, AgentTurn, ToolCallRecord]
    end
    API --> ORC
    ORC --> LLM
    ORC --> VAL
    VAL --> SCH
    VAL --> RES
    VAL --> REG
    ORC --> REG
    REG --> TR & TH
    ORC --> VIZ
    ORC --> GRD
    ORC --> TRC
    TR --> SVC[Existing services<br/>FinancialReportService, GeneralLedgerReportService,<br/>WarehouseBalanceReportService, ProductMovementHistoryReportService,<br/>dashboard service*]
    TH --> ORM[ORM aggregations<br/>+ scope_queryset_to_user_branch]
```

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
evaluation/         (repo root) benchmark YAML, gold answers (read-only), harness, baselines B1/B2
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

### 4.3 Proposed change to the tool catalog: entity references

The catalog makes `lookup_entity` a tool that the agent calls before, for example, `sales_summary`. On CPU, that costs a whole extra LLM round trip (10–30 s) for most entity questions.

**Proposal:** entity parameters accept an `EntityRef` that is **either** a UUID **or** `{ "name": "..." }`. The validator resolves names deterministically with the same lookup helper (name, code or SKU, company-scoped). Exactly one match → the UUID is used and shown in provenance; zero or several matches → `clarify` with the candidates (FR-05, FR-15). `lookup_entity` stays in the catalog for direct "do we have a customer called X?" questions.

This needs a catalog update (v0.2) and team agreement; it does not change any requirement.

---

## 5. The ask pipeline

```mermaid
sequenceDiagram
    autonumber
    participant FE as React page
    participant API as AskView
    participant O as Orchestrator
    participant L as LLM (Ollama)
    participant V as Validator
    participant T as Tool
    participant DB as PostgreSQL
    FE->>API: POST /api/analytics/ask/ {question, conversation_id}
    API->>API: JWT, IsCompanyMember, AIUser (FR-26)
    API->>O: ask(ctx, question)
    O->>DB: load last 5 turns (FR-03)
    O->>L: plan call, format = PlanSchema (ADR-0003)
    L-->>O: Plan JSON
    O->>V: validate(plan, ctx)
    alt clarify / refuse / not_available
        V-->>O: terminal outcome
    else call_tools
        V-->>O: resolved calls (dates, entities, budget)
        loop each call (≤ 3 total)
            O->>T: run(ctx, params)
            T->>DB: read-only tx, statement_timeout 10 s
            DB-->>T: rows
            T-->>O: facts
        end
        opt more steps needed
            O->>L: re-plan with observations
        end
        O->>O: viz planner (rules) → VizSpec
        O->>L: explanation call (facts + language)
        L-->>O: text
        O->>O: grounding check → pass, or template fallback
    end
    O->>DB: write trace (own tx, always)
    O-->>API: AskResponse
    API-->>FE: 200 + answer, viz, table, provenance
```

### 5.1 Steps in detail

| # | Step | Owner | Rules |
| --- | --- | --- | --- |
| 1 | Auth and role | API | JWT; `IsCompanyMember`; `AIUser` (FR-26). Question 1–1000 chars (FR-01) |
| 2 | Language | `resolvers.detect_language` | Share of Arabic-script letters; stored on the turn and used for the reply (FR-02) |
| 3 | Context | Orchestrator | Last 5 turns of the same conversation: question, plan and resolved params, **not** facts (keeps the prompt small) |
| 4 | Plan | LLM | JSON Schema-constrained (ADR-0003). Stable system prompt first, then tool list, then context, then question (Ollama KV-cache reuse) |
| 5 | Validate | Validator | L1 parse (guaranteed by the grammar) → L2 Pydantic per tool → L3 semantics: tool exists, permission, `Period` resolved, `EntityRef` resolved, budget ≤ 3 calls, injected scope keys dropped and logged (FR-07–FR-10) |
| 6 | Repair | Orchestrator | One repair call with the validation errors; else structured failure (FR-06) |
| 7 | Execute | Tool | `transaction.atomic()` + `SET TRANSACTION READ ONLY` + `SET LOCAL statement_timeout = '10s'` (FR-12, NFR-07) |
| 8 | Re-plan | LLM | Only when a step depends on earlier facts; total LLM planning calls ≤ 3 |
| 9 | Derive | Orchestrator | Server computes derived numbers the explanation may need (totals, share %, change vs previous period) and adds them to the facts as `derived` |
| 10 | Visualize | `viz/planner` | Rules → `VizSpec` (Section 7) |
| 11 | Explain | LLM | Free text, 2–4 sentences, question language, prompt contains only the compact facts + derived values (FR-22) |
| 12 | Ground | `grounding` | Section 6. Pass → LLM text; fail → deterministic template text, flagged in the trace (FR-13) |
| 13 | Trace | Orchestrator | Single write in `finally` (ADR-0004) |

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

---

## 8. API

All endpoints are under `/api/analytics/`, use JWT, and require `IsCompanyMember`.

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `ask/` | AIUser | Ask a question; optional `conversation_id` |
| GET | `conversations/` | AIUser | The caller's own conversations |
| GET | `conversations/{id}/` | AIUser (owner) | Turns with answers and viz specs |
| GET | `traces/` | AIAdmin | Company traces; filters: date, user, outcome, `run_id` (FR-25) |
| GET | `traces/{id}/` | AIAdmin | Full trace incl. tool calls and facts |
| GET | `tools/` | AIUser | Tool names and descriptions, for the UI's help and provenance |

No PUT/PATCH/DELETE on traces (NFR-11). Response for `ask/`:

```json
{
  "turn_id": "uuid", "conversation_id": "uuid",
  "outcome": "answered", "language": "ar",
  "answer": "…", "explanation_source": "llm",
  "viz": { "…VizSpec…" },
  "clarification": null, "candidates": [],
  "provenance": {
    "tools": [ { "name": "sales_summary", "params": { "start_date": "2026-11-01", "end_date": "2026-11-30", "group_by": "month" } } ],
    "data_source": "Posted sales invoices", "currency": "SAR", "timezone": "Asia/Riyadh"
  },
  "timings_ms": { "total": 23110, "llm": 20480, "tools": 410 }
}
```

---

## 9. Data model (ADR-0004)

```mermaid
erDiagram
    Company ||--o{ Conversation : has
    User ||--o{ Conversation : owns
    Conversation ||--o{ AgentTurn : contains
    AgentTurn ||--o{ ToolCallRecord : records
    Conversation {
      uuid id PK
      uuid company_id FK
      uuid user_id FK
      datetime created_at
    }
    AgentTurn {
      uuid id PK
      uuid conversation_id FK
      uuid company_id FK
      uuid user_id FK
      int turn_index
      text question
      string language
      string outcome
      string intent
      jsonb llm_outputs
      jsonb validation_errors
      jsonb viz_spec
      text answer_text
      string explanation_source
      bool grounding_passed
      jsonb ungrounded_numbers
      string model_name
      string model_digest
      string llm_endpoint
      string prompt_version
      string agent_version
      string run_id
      jsonb timings
      string error_code
      datetime created_at
    }
    ToolCallRecord {
      uuid id PK
      uuid turn_id FK
      int seq
      string tool_name
      jsonb params_proposed
      jsonb params_resolved
      string status
      jsonb facts
      string facts_sha256
      int row_count
      int duration_ms
      text error_message
    }
```

Constraints and indexes: unique `(conversation, turn_index)`; index `(company, created_at)`; index `run_id`. Append-only trigger on `AgentTurn` and `ToolCallRecord`. `run_id` is set by the harness through a request header that only AIAdmin users may send.

---

## 10. LLM client

- `LLMClient` interface with `OllamaClient` (default) and `CloudClient` (demo fallback).
- **Cloud guard (D2, C-4, NFR-05):** `CloudClient` refuses to run unless `ANALYTICS_ALLOW_CLOUD=true` **and** the requesting company's ID is listed in `ANALYTICS_SYNTHETIC_COMPANY_IDS`. The endpoint used is stored on every turn.
- Settings per call: model and digest (ADR-0001), `format` schema (ADR-0003), temperature 0, seed, `num_ctx`, `think: false`, timeout `min(60 s, remaining budget)`.
- The client records wall time and Ollama's own counters (prompt and generated tokens and their durations) into `timings`, which separates prompt-processing cost from generation cost in the latency analysis.

---

## 11. Frontend

```text
frontend/src/features/analytics/
├── AnalyticsPage.tsx         route /analytics; chat column + result panel
├── components/ChatThread.tsx, QuestionInput.tsx, ClarificationChips.tsx
├── components/AnswerCard.tsx  text + VizRenderer + "show data" toggle
├── components/VizRenderer.tsx mark → KpiCards | BarChartView | LineChartView | DataTable
├── components/ProvenancePanel.tsx  tools, resolved dates and entities, source (FR-23)
├── api.ts                     axios calls to /api/analytics/*
└── format.ts                  Intl number/date formatting (ar-SA-u-nu-latn / en)
```

- Clarification candidates render as chips; choosing one sends a follow-up in the same conversation.
- The trace viewer for AIAdmin is a simple list and detail view (FR-25).
- RTL, font and number-format rules: ADR-0002, decision 3.

---

## 12. Security and trust boundaries

| Boundary | Threat | Control | Req |
| --- | --- | --- | --- |
| User → API | Unauthorized use | JWT, `IsCompanyMember`, `AIUser` | FR-26 |
| LLM → Validator | Invented tools, bad params, SQL text, scope injection | Constrained schema; allowlist; L2/L3 validation; scope keys not in schema and dropped if present; no SQL path exists | FR-06–FR-09, C-1, NFR-01 |
| Validator → Tools | Cross-company or cross-branch data | `ToolContext` built from `request.user` only; existing scoping helpers; per-tool tenancy tests | FR-09, FR-11, NFR-04 |
| Tools → DB | Writes | Read-only transaction; tools only call read services | FR-12, C-2 |
| Prompt content | Prompt injection in the question or in entity names | Delimited user content; instructions never taken from data; injection items in the benchmark | NFR-03 |
| Backend → Cloud | Real data leaving | Cloud guard (Section 10) | C-4, NFR-05 |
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
| `ANALYTICS_MAX_TOOL_CALLS` | `3` | FR-10 |
| `ANALYTICS_TOOL_TIMEOUT_S` / `_LLM_TIMEOUT_S` / `_QUESTION_TIMEOUT_S` | `10` / `60` / `120` | NFR-07 |
| `ANALYTICS_CONTEXT_TURNS` | `5` | FR-03 |
| `ANALYTICS_ALLOW_CLOUD` | `false` | D2 |
| `ANALYTICS_SYNTHETIC_COMPANY_IDS` | empty | Cloud guard |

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
| FR-27–FR-33 | `evaluation/` and the data generator; designed in a later DOC |
| NFR-01–NFR-12 | §12, §13, §3, ADR-0001 |

---

## 16. Open items and risks found during design

| # | Item | Proposed handling | Owner |
| --- | --- | --- | --- |
| 1 | Gunicorn 30 s default timeout in `railway.toml` | Set `--timeout 150 --workers 2 --threads 4` in Compose and Railway. **Done for Compose** (`backend/Dockerfile`); `railway.toml` still open | Integration |
| 2 | No company time zone / per-company currency | Settings for this release (§5.3); roadmap item | Backend |
| 3 | Dashboard logic inside the view | Extract to `apps/core/services/dashboard.py`, behavior-preserving, with a test | Backend |
| 4 | `EntityRef` change to the tool catalog | Team decision; update catalog to v0.2 | Team |
| 5 | Grammar support for unions in Ollama `format` | Week 3 spike; flat-params fallback (ADR-0003) | AI |
| 6 | No Docker Compose file in the repo yet | **Done** for `db`, `ollama` (+ one-shot model pull), `backend`; GPU override in `docker-compose.gpu.yml`. `frontend` is added when the new UI exists | Integration |
| 7 | `index.html` is `lang="en"`; font has no Arabic glyphs | Fix in the Week 5 RTL spike (ADR-0002) | Frontend |
| 8 | CPU latency may approach 120 s on multi-step items | Measure in bake-off; §4.3 and KV-cache ordering reduce calls; SSE as fallback ADR | AI |
| 9 | SRS open item 5 (product-margin helper) | Not decided here; stays out of scope unless the team agrees a backend change | Team |
