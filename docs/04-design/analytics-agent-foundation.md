# Wethaq — Analytics Agent Foundation (AI-S1)

| | |
| --- | --- |
| Document | AI-S1 design: foundation of the `analytics_agent` app |
| Version | 1.0 |
| Date | 2026-12-25 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Status | **Approved and built.** The leader delegated the decisions on 2026-12-25; OI-20 to OI-24 were taken as recommended. §12.1 lists what the code does differently |
| Inputs | [Architecture v0.2](architecture.md) · [SRS v1.0](../02-requirements/srs.md) · [Tool catalog v0.2](../02-requirements/tool-catalog.md) · [ADR-0001](../adr/0001-local-llm-model.md) · [ADR-0003](../adr/0003-structured-output.md) · [ADR-0004](../adr/0004-trace-storage.md) · [Generator spec](synthetic-data-generator.md) |
| Verified against | `main` at `7821259` (2026-12-23), PostgreSQL 16, Django 6.0.2, Pydantic 2.14, dataset `wethaq-syn-v1` |

The architecture describes the whole agent. This document fixes the details needed to build its first slice, and corrects the architecture where the code or PostgreSQL behaves differently from what we assumed. It does not repeat the architecture; it links to it.

---

## 1. Scope

**In AI-S1:** app skeleton, configuration, tool contracts and registry, plan schema, validator with date and entity resolvers, read-only executor, four tools, Ollama client, trace tables, and verification of the tools against the frozen ground truth.

**Not in AI-S1:** HTTP endpoints, re-planning, conversation context, derived values, visualization, explanation and grounding (AI-S2 and later); the other nine tools; any cloud client. Prompts and few-shot examples go to `ai-layer.md`.

**Done when** a question on `wethaq_syn` goes through the real model, the validator and a tool, leaves a trace, and all four tools match the ground truth exactly.

### 1.1 First tools

| Order | Tool | Why it is in the first slice |
| --- | --- | --- |
| 1 | `lookup_entity` | The validator needs it to resolve every `EntityRef` (OI-17) |
| 2 | `sales_summary` | The richest helper: period, entity filters, enums, ranking, branch scope. Ground truth GT-01..GT-03 |
| 3 | `income_statement` | A report tool over an existing service, with the accounting permission and the `refused` path. GT-09 |
| 4 | `warehouse_balances` | A report tool with no period and no role, where scope must fail closed (F-20). GT-07 |

`dashboard_summary` is not in this list although it looks the simplest: its logic sits inside a view and must first be extracted in a separate ERP pull request (architecture §16 item 3).

---

## 2. What must be settled first

### 2.1 Existing open items

None of the five open items (OI-01, OI-02, OI-04, OI-18, OI-19) blocks AI-S1. They concern the demo and the runbook. OI-04 (server Compose file not in git) will cost time, because new environment variables must be added to that file by hand.

The one unfinished check that touches this work is architecture §16 item 5: does Ollama 0.40.19 accept unions in `format`? It could not be tested while writing this document (the server is not reachable from the authoring environment). It **does not block** the registry or the validator, because the validator does not depend on the grammar (§5.4). It must be answered before the Ollama client is merged.

### 2.2 Decisions needed

These change the meaning of a frozen document or what the user sees, so the team decides them.

| # | Question | Recommendation |
| --- | --- | --- |
| **OI-20** | **Period parameters.** The catalog gives tools `start_date` and `end_date`; ADR-0003 and architecture §5.3 give the plan a `Period`. The two contracts differ | Two models per tool. The LLM fills `period`; the server turns it into `start_date` / `end_date`, which is what the tool receives. Current periods end **today** ("this month" at 2026-11-15 is 1–15 November), as generator spec §4 already assumes; the architecture §8 example (`2026-11-30`) is corrected |
| **OI-21** | **Questions about one named branch.** A company-wide user asks "Jeddah branch sales last month". No tool has a branch filter, so the plan can silently return the total of **all** branches: a correct number for the wrong question | AI-S1: no branch parameter. The prompt maps such questions to `group_by = branch`, and every result carries the scope it covers (§6.3), so an all-branches total is labelled as one. A `branch` filter that can only narrow the user's own scope is a separate catalog change, to be judged on benchmark results |
| **OI-22** | **Large results.** ADR-0004 stores full facts because they are "bounded (`top_n` ≤ 50, ledger range limits)". `warehouse_balances` and `product_movements` have no limit in the catalog (on the dataset, 796 rows for company A's balances and 27,995 rows, loaded in 3.3 s, for its unfiltered movements) | At most **200 rows** stored and returned per call. Totals are computed over all rows **before** the cut, and `row_count` and `truncated` are part of the facts |
| **OI-23** | **User without a branch and without a company-wide role** (`nobranch@…`). Scoping helpers return an empty set, so the answer would be "your sales were 0.00" | Refuse with `error_code = no_data_scope`. "You have no branch" and "sales were zero" are different statements |
| **OI-24** | **Income statement without a period.** The catalog makes the dates optional; the service then returns all-time profit. Architecture §5.1 says a missing period means clarification | Ask for the period in `income_statement`. The three other accounting reports are decided when they are built |

### 2.3 Corrections to agreed designs

Engineering corrections. OI-25 to OI-28 were checked by running them or by inspecting the packages (for OI-27, the trigger was tested against `TRUNCATE`, the statement `flush` uses). OI-29 follows from PostgreSQL's documented isolation behaviour, and OI-30 is a precaution still to be checked on our Ollama version. They need no vote, but the documents they correct are updated in the same pull request as the code.

| # | What was assumed | What happens | Correction |
| --- | --- | --- | --- |
| **OI-25** | `statement_timeout = 10s` enforces 10 s per tool call (NFR-07) | The limit is **per statement**. Five 0.4 s statements ran for 2.0 s under a 0.5 s limit. `balance_sheet` runs 3 statements | A deadline guard sets the remaining time before each statement (§6.2). With it, the same case stopped at 1.00 s of a 1 s budget |
| **OI-26** | CI fails if `analytics_agent` contains `cursor(` (NFR-01) | The read-only transaction itself needs a cursor for `SET TRANSACTION` | `cursor(` is allowed in **one** file, `db.py`, which contains only constant statements. `.raw(`, `.extra(` and `RawSQL` stay forbidden everywhere |
| **OI-27** | The append-only trigger covers `TRUNCATE` (OI-15) | `generate_synthetic_data --reset` runs Django's `flush`, which truncates every table, so it fails once the trigger exists. `TransactionTestCase` teardown uses `flush` too | `prepare_database()` in `evaluation/synthetic/guards.py` and a shared test base class set `wethaq.allow_trace_purge` first |
| **OI-28** | `requirements.txt` supports the ADR-0001 settings | `ollama>=0.4,<1.0` admits versions without the `think` option (absent in 0.4.9, present in 0.5.0). Pydantic is not listed at all | Pin `ollama==0.6.5` and `pydantic==2.14.4`. Both also serve reproducibility (NFR-10) |
| **OI-29** | A tool's statements see one state of the database | In the default isolation level each statement has its own snapshot, so a posting between two of them can produce an unbalanced report | The read-only transaction uses `REPEATABLE READ` |
| **OI-30** | "Local endpoint" means the data stays local (C-4) | Ollama can also offer cloud-hosted models through the local endpoint | The client refuses model names marked as cloud, and requires the configured digest in evaluation. How 0.40.19 marks such models is checked in the contract test |

### 2.4 ERP finding, separate pull request

**F-20: the two inventory report endpoints fail open.** `inventory/api/views/reports.py` passes `branch=request.user.branch` for users who are not company-wide. For a user with no branch this is `None`, which the service reads as "whole company". Confirmed through the API on the dataset: `nobranch@mizan…` receives all **796** warehouse balances of company A, the same as the owner, while `sales.ruh` correctly receives 318. The product movements endpoint does the same (391 rows for both the owner and `nobranch` from 2026-11-01). The accounting reports do this correctly with `report_branch()`, which raises. `User.branch` is `SET_NULL`, so deleting a branch puts its users in exactly this state.

This is an authorization bug in existing code, so it is fixed in its own pull request, not in the agent. The agent does not inherit it (§6.1).

---

## 3. App layout

```text
backend/apps/analytics_agent/
├── apps.py
├── conf.py                 typed access to the ANALYTICS_* settings, checked at startup
├── db.py                   read_only_transaction(); the only file allowed to open a cursor
├── errors.py               error codes (§9) and exceptions
├── contracts/
│   ├── plan.py             Plan, Period, EntityRef, Intent, Action
│   ├── context.py          ToolContext, build_context(user)
│   ├── facts.py            Facts, canonical JSON, SHA-256
│   └── validation.py       Valid, Repairable, Terminal
├── agent/
│   ├── plan_schema.py      registry → JSON Schema for Ollama
│   ├── validator.py
│   ├── resolvers.py        resolve_period, resolve_entity
│   └── llm_client.py       LLMClient, OllamaClient, FakeLLMClient
├── tools/
│   ├── base.py             Tool
│   ├── registry.py
│   ├── executor.py         run_tool()
│   ├── text.py             name normalization
│   ├── lookup_entity.py
│   ├── sales_summary.py
│   ├── income_statement.py
│   └── warehouse_balances.py
├── models/                 conversation.py, trace.py
├── services/trace_writer.py
├── management/commands/    purge_analytics_traces.py
├── migrations/
└── tests/
```

Two differences from architecture §4.1: one file per tool instead of `report_tools.py` and `helper_tools.py`, because thirteen tools in two files cause merge conflicts in a team of four; and a `contracts/` package without Django queries, so the agent, tools and evaluation share types without importing each other.

**Import rule:** `evaluation` may import `analytics_agent`. `analytics_agent` never imports `evaluation` or `ai_assistant`. A test enforces it. The name normalization of `evaluation/synthetic/text.py` is therefore implemented again in `tools/text.py`; a test in `evaluation/` checks that both give the `normalized_name` of every row in `entities.csv`.

### 3.1 Changes outside the app

The contribution boundary allows new code only in the two agreed folders. These files need wiring, and nothing else:

| File | Change |
| --- | --- |
| `config/settings.py` | `INSTALLED_APPS` entry; `ANALYTICS_*` settings read from the environment |
| `config/urls.py` | One `include` line (AI-S2, with the endpoints) |
| `requirements.txt` | Two pins (OI-28) |
| `docker-compose.yml`, `.env.example`, `backend/.env.example`, `~/wethaq-infra` | New variables, for example `ANALYTICS_FIXED_TODAY` |

---

## 4. Tool registry

```python
class Tool(ABC, Generic[P]):
    name: ClassVar[str]                     # as in tool-catalog.md
    kind: ClassVar[Literal["report", "helper"]]
    description: ClassVar[str]              # one line, used in the prompt
    llm_params: ClassVar[type[BaseModel]]   # what the model may write
    params: ClassVar[type[BaseModel]]       # what run() receives, fully resolved
    output_shape: ClassVar[OutputShape]
    default_intent: ClassVar[Intent]
    data_source: ClassVar[str]              # provenance, for example "Posted sales invoices"
    required_action: ClassVar[str | None] = None    # for example "accounting.reports.view"
    period_required: ClassVar[bool] = False

    def run(self, ctx: ToolContext, params: P) -> Facts: ...
```

- `required_action` is a **key of the ERP's `ROLE_ACTIONS`**, checked with `has_erp_action_permission`. A tool cannot carry its own list of roles, so authorization is not implemented a second time.
- The registry is an explicit list in `registry.py`. There is no auto-discovery: adding a tool is one visible line in a review.
- The registry is checked at startup (`manage.py check`): unique names; every parameter model forbids unknown fields; no parameter is named after a scope key (§5.2); every `required_action` exists in `ROLE_ACTIONS`. A misspelled action fails here. Otherwise `has_erp_action_permission` would return `False` for almost everyone and look like a permission problem.
- The prompt's tool list and the JSON Schema are both generated from the registry (NFR-09). Only implemented tools are registered, so the model never sees a tool that does not exist yet.

---

## 5. Contract between the LLM and the validator

This is the trust boundary (FR-06..FR-10).

### 5.1 What the LLM returns

```json
{
  "action": "call_tools",
  "intent": "comparison",
  "tool_calls": [
    {
      "tool": "sales_summary",
      "params": {
        "period": { "relative": "last_quarter" },
        "metric": "revenue",
        "group_by": "customer",
        "customer_id": null,
        "product_id": { "name": "Split AC 18000 BTU" },
        "top_n": 5
      }
    }
  ],
  "final": true,
  "clarification": null,
  "reason_code": null
}
```

| Field | Rule |
| --- | --- |
| `action` | `call_tools`, `clarify`, `refuse`, `not_available`, `answer` |
| `intent` | A suggestion only; the visualization rules decide (ADR-0002) |
| `tool_calls` | 1–3 items when `action = call_tools`, otherwise empty |
| `final` | `false` asks for another planning round (OI-06). AI-S1 has one round, so `false` ends in `budget_exceeded` |
| `clarification` | Required when `action = clarify` |
| `reason_code` | Required for `clarify`, `refuse`, `not_available`; a closed enum |

`language` is **removed** from the plan of ADR-0003. The server detects the language deterministically (architecture §5.1 step 2), and two sources for one fact can disagree.

**Period** is exactly one of:

| Form | Meaning on day *T* |
| --- | --- |
| `{"relative": "today"}`, `"yesterday"` | *T*; *T* − 1. Added: "مبيعات امبارح" is a common question and had no form |
| `"this_month"`, `"this_quarter"`, `"this_year"` | From the first day of the period to *T* |
| `"last_month"`, `"last_quarter"`, `"last_year"` | The whole previous calendar period |
| `{"relative": "last_n_days", "n": 30}` | *n* days ending on *T*, inclusive; *n* is 1–366 |
| `{"relative": "month", "month": "2026-03"}` | That calendar month |
| `{"start_date": "…", "end_date": "…"}` | As given; `start_date` ≤ `end_date` |

`ytd` is dropped because it now equals `this_year`. *T* is `ANALYTICS_FIXED_TODAY` when set, otherwise the current date in `ANALYTICS_DEFAULT_TIMEZONE`.

**`period` may be null in the schema, even where the tool requires one.** If the grammar made it mandatory, constrained decoding would *force* the model to invent a period when the question has none, and FR-15 could never work. The validator turns a missing required period into a clarification. If the model invents a period anyway, the server cannot detect it; the resolved dates are shown with the answer, and the benchmark measures how often it happens.

**EntityRef** is `{"name": "…"}` (1–100 characters) or `{"id": "<uuid>"}`.

### 5.2 Validation steps

`validate(raw: str, ctx, budget) -> Valid | Repairable | Terminal`

| # | Step | On failure |
| --- | --- | --- |
| 1 | Parse the JSON. An answer cut off by the token limit counts as unparsable | Repairable `invalid_json` |
| 2 | **Remove scope keys** at any depth of the plan and parameters: `company`, `company_id`, `branch`, `branch_id`, `user`, `user_id`, `role`, `tenant`, `tenant_id`. Record each removal in the trace (FR-09) | Never fails |
| 3 | Validate the envelope, with `params` still an opaque object: action, field combinations, number of calls | Repairable |
| 4 | `answer` without earlier facts; `final = false` or tool calls beyond the budget | Repairable `answer_without_facts`; terminal `budget_exceeded` |
| 5 | For each call, find the tool in the registry | Repairable `unknown_tool` |
| 6 | Check permission: data scope (OI-23), then `required_action` | Terminal `refused` |
| 7 | Validate `params` with the tool's `llm_params`, in strict mode | Repairable `invalid_params` |
| 8 | Resolve the period | Terminal `clarification` (`missing_period`), or repairable `invalid_period` |
| 9 | Resolve each `EntityRef` through `lookup_entity`, in a read-only transaction | Terminal `clarification` with up to 10 candidates |
| 10 | Build the tool's `params` model from the resolved values | A failure here is our bug: `internal_error` |

- **Permission comes before parameters.** A repair round cannot fix a missing role, so it would waste 10–30 s on CPU, and it would describe a tool's parameters to someone who may not use it.
- **Several calls in one plan:** all are validated before any runs. If results differ, the order is refused, then repairable, then clarification. A plan never runs partially.
- **Scope keys are removed, not rejected.** `group_by: "branch"` is a value, not a key, and is unaffected.
- **Strict mode matters.** Pydantic's default would turn `"5"` into `5` and hide errors that the parameter-quality metric must count. In strict mode ISO dates and UUIDs are accepted only from JSON text, not from a Python dictionary, so step 7 validates re-serialized JSON (`model_validate_json(..., strict=True)`). Validating the dictionary rejects every date.
- **`id` references** must exist in the user's company with the right type. Anything else gives the same clarification as "no match", so the answer never reveals that a record exists in another company.

### 5.3 What the validator returns

```python
@dataclass(frozen=True)
class Valid:
    action: Action
    calls: tuple[ResolvedCall, ...]     # tool, params, proposed, resolved entities

@dataclass(frozen=True)
class Repairable:
    errors: tuple[PlanError, ...]       # code, path, message

@dataclass(frozen=True)
class Terminal:
    outcome: Literal["refused", "clarification", "failed"]
    error_code: ErrorCode
    candidates: tuple[Candidate, ...]   # id, code, name, is_active
```

Every result also carries the removed scope keys for the trace. `Repairable` errors go back to the model **once** (ADR-0003 decision 6). They contain paths and rules, for example `tool_calls[0].params.top_n: must be ≤ 50`, and never database content. The repair call counts as one of the three planning calls.

### 5.4 The schema and the validator are independent

`plan_schema.py` generates the JSON Schema from the registry: `params` is a union keyed by a constant `tool` value. For the four AI-S1 tools it is about 5 KB and uses `$defs`, `$ref`, `anyOf`, `const`, `pattern` and `format`.

If the contract test shows that Ollama's grammar converter rejects one of these, only `plan_schema.py` changes, to the flat `params` object of ADR-0003. The validator already checks parameters per tool in step 7, so it accepts both forms and no other code changes. The schema helps the model produce good output. It is never the reason we trust that output.

---

## 6. Execution

### 6.1 Scope

```python
@dataclass(frozen=True)
class ToolContext:
    user: User
    company: Company
    branch: Branch | None       # None only when has_company_wide_access(user)
    today: date
    tz: ZoneInfo
    currency: str
```

`build_context(user)` is the only constructor. It takes a user and nothing else.

- **"Scope from the JWT" means the user the JWT identifies.** The token also carries `company_id` and `branch_id` claims (`CustomTokenObtainPairSerializer`). They are a copy made at login and stay valid for up to 60 minutes after a user is moved to another branch. `JWTAuthentication` loads the user from the database on every request, so the context uses `request.user` and **never** reads `request.auth` claims.
- **It fails closed.** A user who is not company-wide and has no branch gets no context (OI-23). `branch = None` can then only mean "company-wide", which removes the ambiguity behind F-20.
- Helper tools filter by `company` and apply `scope_queryset_to_user_branch(queryset, user, path)`. Report tools pass `company` and `branch` to the existing services.
- `currency` is read with a plain query, **not** with `SystemSetting.get_settings()`. That method inserts a row when none exists; inside a read-only transaction the insert fails.

The AIUser check uses `has_role(user, "AIUser")` and belongs to the endpoint (AI-S2). `has_role` is always true for `company_admin` and `system_admin` user types (F-15), so `admin@…` can ask without the AIUser group. We keep the ERP's rule and note it as the interpretation of FR-26.

### 6.2 Read-only transaction

`run_tool(ctx, call, deadline)` is the only way to run a tool. It wraps `tool.run()` in `read_only_transaction(deadline)`:

```sql
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SET LOCAL statement_timeout = <remaining ms>;   -- before every statement
```

Checked on PostgreSQL 16:

| Check | Result |
| --- | --- |
| ORM insert inside the transaction | `ReadOnlySqlTransaction` |
| Switch back to `READ WRITE` after a query | Refused by PostgreSQL |
| Deadline across several statements | Stopped at 1.00 s of a 1 s budget (SQLSTATE 57014) |
| Isolation level and timeout after the block | Back to their defaults |

- The block uses `atomic(durable=True)`, which raises if somebody wraps the agent in an outer transaction, for example by turning on `ATOMIC_REQUESTS`. The trace must be written in its own transaction.
- The deadline is `min(10 s, time left for the question)`. It is checked again after `run()`, because PostgreSQL cannot interrupt a Python loop over the rows a report service loads.
- No transaction is open during an LLM call. A connection held for 60 s would block vacuum and exhaust the pool.
- **In `TestCase`** the block is a savepoint, where PostgreSQL refuses to change the isolation level. There the executor sets `READ ONLY` only, which does work in a savepoint and ends with it. One `TransactionTestCase` covers the real path.
- The database role is the one the Postgres image creates from `POSTGRES_USER`, which is a superuser. Read-only transactions still bind it. A separate role with only `SELECT` rights would be stronger and is recommended for a real deployment, but it needs a second connection and is not in this release.

### 6.3 Facts

```json
{
  "tool": "sales_summary",
  "shape": "ranked",
  "scope": { "company": "…", "branch": null },
  "period": { "start_date": "2026-07-01", "end_date": "2026-09-30" },
  "unit": "SAR",
  "data": {
    "metric": "revenue", "group_by": "customer",
    "rows": [ { "key": "CUST-00004", "label": "Al Noor Trading", "value": "…" } ],
    "total": "…"
  },
  "row_count": 143,
  "truncated": true,
  "document_count": 812
}
```

(Values are illustrative.)

- `scope.branch` is the branch name, or `null` for "all branches". It is shown with the answer (OI-21).
- `row_count` is the number of groups before `top_n` or the 200-row limit.
- `document_count = 0` means "no posted documents in this period". The answer can then say so instead of reporting a total of 0.00 (SC-10).
- Decimals are strings with two places; counts are integers. `unit` is the currency, `quantity` or `count`.
- The SHA-256 is computed over canonical JSON: sorted keys, no spaces, UTF-8 without escapes.

The 200-row limit protects the trace, not the prompt: 200 rows would not fit in the 8192-token context. How facts are shortened for the explanation is decided in `ai-layer.md`.

---

## 7. The four tools

### 7.1 `lookup_entity`

Follows the catalog's normalization and tiers. PostgreSQL cannot apply our Arabic normalization in a plain ORM filter, so the tool loads `(id, code, name, is_active)` for the type and company and matches in Python. The largest list in the dataset is 240 customers. If a company reaches tens of thousands of entities, this needs a stored normalized column, which is a change to the ERP models.

Lookup covers the whole company, not the branch, as the catalog says. A branch user can therefore see that a customer of another branch exists, but not any figures for it. The existing partner list needs no branch either.

### 7.2 `sales_summary`

Base query: `SalesInvoiceItem` filtered by company, `invoice__status = "posted"`, period, and `scope_queryset_to_user_branch(…, "invoice__branch_id")`. Four traps, each with a test:

1. **Soft-deleted invoices.** `SalesInvoice.objects` hides them, but a query that starts from `SalesInvoiceItem` does not pass through that manager. `invoice__is_deleted = False` must be written out.
2. **`invoice_count` is not additive.** An invoice with three products is counted under each of them. For company A from 2026-01-01 to 2026-11-15 there are 2,722 invoices, but the per-product counts add up to 7,261. `total` is always a separate `COUNT(DISTINCT invoice)`, never the sum of the rows.
3. **Category means the top-level category** (S-05), at any depth. For `invoice_count`, leaf counts cannot be added up either, so products are mapped to their top-level category inside the query.
4. **Ranking** is by value descending, then code ascending, applied before `top_n`. `total` covers all groups, not only the ones shown.

`group_by = month` returns every month of the period, with `0.00` where there were no sales, so a trend line does not skip months.

### 7.3 `income_statement`

Calls `FinancialReportService.income_statement(company, start_date, end_date, branch)` and serializes with the existing `IncomeStatementSerializer`, so the facts equal the API response. Needs `accounting.reports.view` and a period (OI-24).

A branch-scoped accountant sees **no operating expenses**: expense entries are company-level and have no branch (F-02 decision). The branch "net profit" is therefore a gross figure. For 2026 to date, company A has 1,676,000.00 SAR of operating expenses (account 5002) that `acct.jed` does not see. The facts carry `note = "branch_excludes_company_expenses"`, and the answer must say it.

### 7.4 `warehouse_balances`

Calls `WarehouseBalanceReportService.rows(company, warehouse, product, low_stock, branch)`. The service takes objects, so the resolver supplies instances. Totals (`row_count`, `low_stock_count`, estimated value) are computed before the 200-row limit. The report has no period: it is always the current balance, and the facts say so.

---

## 8. Ollama client

```python
class LLMClient(Protocol):
    def plan(self, messages, schema, *, timeout_s: float) -> LLMReply: ...
```

| Setting | Value | Source |
| --- | --- | --- |
| Model, digest | `ANALYTICS_MODEL` (`qwen3:8b`), `ANALYTICS_MODEL_DIGEST` | ADR-0001 |
| `think` | `false` | ADR-0001 |
| `temperature`, `seed` | `0`, `ANALYTICS_SEED` (default 42) | ADR-0001 |
| `num_ctx` | `8192` | ADR-0001 |
| `num_predict` | `512` for plans | **New.** Without a limit, one bad generation can run until the 60 s timeout |
| `format` | Schema from §5.4 | ADR-0003 |
| `stream` | `false` | One reply, one timeout |
| `keep_alive` | `24h` | Avoids loading the model again between questions |
| Timeout | `min(60 s, time left)` | NFR-07 |

- Uses `ollama.Client(host=OLLAMA_HOST, timeout=…)` directly, not LangChain (ADR-0003). The HTTP timeout is an *inactivity* limit; because the reply is not streamed, it also acts as the limit for the whole call.
- `LLMReply` holds the raw text, model, digest, `done_reason`, prompt and output token counts, Ollama's own durations and our wall time.
- `done_reason = "length"` is reported as a truncated answer. When the prompt approaches `num_ctx` the client logs a warning, because an overlong prompt loses text without an error.
- **No automatic retry.** On CPU a retry would use up the question's time budget. The single repair call belongs to the validator's loop.
- Connection errors, timeouts and a missing model become `llm_unavailable`, `llm_timeout` and `llm_model_missing`. No exception of the library leaves this module.
- `FakeLLMClient` returns scripted replies. Every automated test uses it; CI never needs Ollama.
- Temperature 0 with a fixed seed makes runs repeatable on one machine. It does not promise identical output on GPU and CPU, so the benchmark records the hardware (D12).
- There is no cloud client in AI-S1. The code path that could send data outside does not exist yet.

---

## 9. Errors

Every path ends in one of the five outcomes of architecture §5.2. `error_code` says why.

| `error_code` | Outcome | Tool call status |
| --- | --- | --- |
| `invalid_plan` (still invalid after one repair) | `failed` | — |
| `budget_exceeded` | `failed` | — |
| `llm_unavailable`, `llm_timeout`, `llm_model_missing` | `failed` | — |
| `tool_timeout` | `failed` | `timeout` |
| `tool_error` | `failed` | `error` |
| `permission_denied`, `no_data_scope` | `refused` | `denied` |
| `missing_period`, `entity_not_found`, `entity_ambiguous` | `clarification` | — |
| `internal_error`, `trace_write_failed` | `failed` | — |

- Users see a fixed message per code, in the question's language. Exception text goes to the log and to `ToolCallRecord.error_message`, never to the user or the model.
- PostgreSQL SQLSTATE `57014` becomes `tool_timeout`. SQLSTATE `25006` (a write in a read-only transaction) becomes `tool_error` and is logged at `ERROR`: it means a tool is broken.
- **If the trace cannot be written, no numbers are returned.** The outcome becomes `failed` with `trace_write_failed`. FR-24 requires a trace for every question, and an answer nobody can audit breaks it.

---

## 10. Trace storage

Tables and fields as in ADR-0004 and the [ERD](diagrams/source/erd-traces.puml): `Conversation`, `AgentTurn`, `ToolCallRecord`; plain `models.Model` with UUID keys; `PROTECT` foreign keys. AI-S1 creates all fields now, with those of later slices nullable, because adding columns to an append-only table later complicates the exported evidence.

- `services/trace_writer.py` has one function, `write_turn(turn, calls)`. It opens its own transaction, locks the `Conversation` row to allocate `turn_index` (OI-15), and inserts everything once.
- The migration adds one trigger function and, per append-only table, a row trigger for `UPDATE` and `DELETE` and a statement trigger for `TRUNCATE`. The bypass is the session variable `wethaq.allow_trace_purge`.
- The SQL in the migration is constant, and the static check skips `migrations/`. The purge command sets the variable through a helper in `db.py`.
- `agent_version` comes from the `GIT_COMMIT` environment variable that the Dockerfile already sets. A build without the argument records `unknown`, which evaluation runs must refuse, as the generator does with `--freeze`.
- Removed scope keys and validation errors are stored in `validation_errors`.

**Effect on the dataset database.** The three tables must also exist in `wethaq_syn`. The fingerprint covers a fixed list of business tables, so it does not change. Restoring does need a change: the documented `pg_restore --clean --if-exists` **fails and leaves a half-dropped database** once tables outside the dump reference `core_company` (reproduced with one extra table). The runbook in `evaluation/datasets/README.md` must drop and recreate the database, restore, and then run `migrate`. This goes into the same pull request as the trace tables.

---

## 11. Testing

| Level | Where | What |
| --- | --- | --- |
| Unit | `analytics_agent/tests/`, CI | Every row of §5.2 and §9 has at least one negative test. Period table at 2026-11-15, 1 January and 29 February. Schema and registry checks |
| Tool | `analytics_agent/tests/`, CI | Small hand-made fixtures: posted, draft, cancelled and deleted invoices; two branches; two companies with a customer of the same name; a user without a branch |
| Read-only | CI | A fake tool that writes fails; a slow fake tool times out |
| Ground truth, small | `evaluation/tests/`, CI | The tools against the ground-truth files of a `ci`-profile dataset built inside the test |
| Ground truth, frozen | `manage.py verify_tools --dataset-id wethaq-syn-v1`, on the server | The tools against the committed `ground_truth/*.csv` on `wethaq_syn` |
| Contract | `manage.py check_llm_contract`, on the server | The real Ollama accepts the schema and settings, and `think: false` is respected |

### 11.1 `verify_tools`

Lives in `backend/evaluation/`. It first compares the database fingerprint with the manifest and stops if they differ; otherwise a mismatch could come from the data rather than the tool. It then runs each tool **through the executor**, as real users from `users.csv`, and compares exact decimals with no tolerance.

| Tool | Compared with | Users |
| --- | --- | --- |
| `lookup_entity` | GT-11 `entities.csv`; clusters SC-01..SC-05 | Owner of A, owner of B |
| `sales_summary` | GT-01, GT-02, GT-03: every month × metric × grouping | Company-wide and branch users of both companies |
| `income_statement` | GT-09, accounts 4xxx and 5xxx | `auditor`, `acct.jed`, `acct.ruh`; `sales.ruh` must be refused |
| `warehouse_balances` | GT-07; low stock per GT-10 | Owner, `inv.dmm`; `nobranch` must be refused |

**What the ground truth cannot check:** `invoice_count` by category (not additive, §7.2), and customer or product grouping for ranges that are not whole months (GT-02 and GT-03 are monthly). These use a small reference query written separately in `evaluation/`, as proposal §8.2 allows.

**Why this is not circular.** The sales, purchase, payment and stock files are computed from the generator's plan and confirmed by separate ORM queries (generator spec §14.4). Neither uses the agent. GT-09 is weaker: it is read from the ledger only. It can show that our tool reports the ledger correctly, not that the ledger itself is right.

### 11.2 Feasibility check

The queries of §7 were run as throwaway scripts against a locally generated copy of the dataset. The copy has the committed fingerprint (`896f86c2…`), which also reproduces the dataset a fourth time.

| Check | Comparisons | Mismatches |
| --- | --- | --- |
| Sales: 7 users × 36 months × 3 metrics × (total, by customer, by product) | 2,268 | 0 |
| Income statement net profit: 4 users × 36 months | 144 | 0 |
| Warehouse balances: quantity, low-stock flag and value, 3 users | 1,136 rows | 0 |

The slowest single-month sales query took 10 ms and the slowest income statement 51 ms, far below the 10 s limit. Not covered by this check: grouping by category, branch and month, and ranking. They are covered by `verify_tools`.

---

## 12. Delivery

A proposal, to be expanded into the implementation plan after approval. Each step is one pull request with its tests.

| PR | Content |
| --- | --- |
| Docs | This document; tool catalog v0.3 and architecture updates for the decisions in §2 |
| ERP | F-20 fix in the inventory report views (separate, not agent work) |
| 1 | App skeleton, settings, contracts, registry, `ToolContext`, read-only executor, static checks |
| 2 | Plan schema, validator, period resolver, `lookup_entity` and entity resolver |
| 3 | `sales_summary` and the `verify_tools` command |
| 4 | `income_statement`, `warehouse_balances` |
| 5 | Trace models, trigger, trace writer, purge command, generator reset fix (OI-27) |
| 6 | Ollama client, contract test, and one question end to end from the command line |

The contract test (OI-30 and the union question) can be run on the server at any time before PR 6 and is worth doing early, because it is the only remaining unknown.

### 12.1 As built (2026-12-25)

The app went further than this first slice: all 13 tools of the catalog, the explanation, the charts and the API are in one pull request. Differences from the text above:

| Topic | Built |
| --- | --- |
| Permissions | Every tool asks for the ERP's own view action of its data (tool catalog v0.3). API reading follows the role table since 2026-12-24, so "any company user" would have let a user ask for figures whose list is closed to them |
| `as_of`, `period` | `open_receivables`, `open_payables` and `balance_sheet` take `as_of` as a period and use its last day, never later than today. `trial_balance` may have no period. The other tools with dates require one |
| Named branch (OI-21) | A branch name in an entity parameter is turned into `group_by = branch` by the validator. The answer starts with the figure of the named branch. A user of one branch who names another is told that only the own branch is shown |
| Invented period | When neither the question nor the conversation has a word for a time, a period in the plan is dropped and the user is asked. In the plan trial the model did not invent one; this is the guard for when it does |
| Profit per product, future | The validator answers `not_available` when the question asks for them and the plan is a sales tool. The model made this mistake once in the trial (en08) |
| Chosen candidate | Its id replaces the open reference in the stored plan, and the plan runs without asking the model again. Only candidates of the turn before are accepted |
| Comparison | A total comes with the period before it: a finished period with the whole one before, a running one with the same days. Nothing to compare with means no percentage, not 0% |
| Ledger without account and partner | At most 31 days; otherwise a question back (`too_broad`) |
| Tables | The text of an answer that is a table is always the server's own. Notes and "shows 5 of 147" are added by the server to every text |
| Cloud client | Not written. There is no code that could send data outside; `ANALYTICS_ALLOW_CLOUD` is no longer a setting |

**Checked** on the frozen dataset with `manage.py verify_tools`: 138,991 figures for 7 scopes of both companies (36 months and 12 random ranges each), none different from the ground truth. The slowest call was `product_movements` over several years, 1.9 s.

**Not checked yet:** the prompt with 13 tools on the real model. The trial had 4 tools. Run `manage.py check_llm_contract` on the server.

---

## 13. Risks

| Risk | Handling |
| --- | --- |
| Ollama rejects unions in `format` | Flat schema; only `plan_schema.py` changes (§5.4) |
| The model invents a period or picks the wrong tool | Not preventable by validation. Shown in the resolved parameters and measured by the benchmark |
| A question about one branch gets the company total | Scope label and prompt rule (OI-21); benchmark items for this case |
| The branch income statement is read as net profit | Mandatory note (§7.3) |

---

## 14. Change log

| Version | Date | Changes |
| --- | --- | --- |
| 0.1 | 2026-12-23 | First draft for approval |
| 1.0 | 2026-12-25 | OI-20 to OI-24 decided as recommended; built; §12.1 records the differences |
