# 0004. Trace storage and retention

Date: 2026-12-01
Status: Accepted · corrected and Amendment 1 (2026-12-04, see the end)
Deciders: Ahmed Alaa (Team Leader), for team review
Related: [SRS](../02-requirements/srs.md) open item 4 · FR-03, FR-13, FR-23–FR-25, FR-31 · NFR-02, NFR-05, NFR-10, NFR-11 · Proposal 8.2, 8.9, 11.8 · [Architecture](../04-design/architecture.md#9-data-model-adr-0004)

## Context

FR-24 requires a trace for every question: user, company, question, tool calls with parameters, facts hash, viz spec, answer, model name, timings and outcome. The traces serve four purposes:

1. **Audit**: AIAdmin users read their company's traces (FR-25); the traces are append-only (NFR-11).
2. **Evaluation**: the harness exports raw traces into the results package (FR-31); the grounding check (FR-13) and hallucination metric need the facts the answer was based on.
3. **Conversation context**: follow-ups reuse the last 5 turns (FR-03).
4. **Debugging**: rejected LLM outputs and failure reasons (FR-06, FR-16).

Options:

| Option | Notes |
| --- | --- |
| **A. PostgreSQL tables in `analytics_agent`** | Same database, migrations and tenancy model as the ERP; queryable per company; no new infrastructure |
| B. JSONL log files | Simple, but not tenant-scoped for FR-25, hard to query, and lost when the container is rebuilt |
| C. External LLM observability tool (Langfuse, LangSmith) | Good UI, but adds a service to Docker Compose or sends data to a third party (conflicts with C-4 for real data) |
| D. Store only the facts hash (literal FR-24) | Smallest, but the facts would have to be recomputed to verify an answer, and recomputing is not reproducible once data changes |

## Decision

1. **Option A** with three models (fields in the architecture, Section 9):
   - `Conversation`: company, user, created_at.
   - `AgentTurn` (the trace): question, language, outcome, intent, all raw LLM outputs, validation errors, viz spec, answer text, explanation source (`llm` or `template`), grounding result, model name and digest, LLM endpoint (`local` or `cloud`), prompt version, agent version (git SHA), timings, error code.
   - `ToolCallRecord`: sequence, tool name, proposed and resolved parameters, status, **facts as JSONB plus a SHA-256 of their canonical JSON**, row count, duration.
2. **Store the full facts, not only the hash.** Facts are bounded (`top_n` ≤ 50, ledger range limits), so they stay small, and they make every answer verifiable after the data changes. The hash detects accidental change of the stored facts; it does not prove that an export was not edited, because it sits in the same row (corrected 2026-12-04; tamper evidence comes from the export manifest in Amendment 1).
3. **Append-only, three layers** (NFR-11):
   - The models refuse `save()` on an existing row and refuse `delete()`.
   - The API has no update or delete endpoints for traces.
   - A PostgreSQL trigger (created in a `RunSQL` migration) raises on `UPDATE` or `DELETE` of `AgentTurn` and `ToolCallRecord`, unless the session variable `wethaq.allow_trace_purge` is set.
4. **Write once, at the end of the turn, in its own transaction**, separate from the read-only tool transactions (FR-12). The write is in a `finally` block, so failures and timeouts are traced too.
5. **Tenancy**: every row carries `company`. AIAdmin endpoints filter by the requesting user's company. Ordinary users only see their own conversations.
6. **What is never stored**: credentials, API keys, JWTs (NFR-02). The model endpoint is recorded so cloud usage can be audited (NFR-05). Prompts are stored by **version**, not in full; the template text lives in git.
7. **Retention**: traces are kept until the project is archived after the defence. The frozen results package is the permanent record of the evaluation. The only deletion path is `python manage.py purge_analytics_traces --before YYYY-MM-DD --confirm`, which sets the trigger bypass, logs what was deleted, and is run by an administrator.

## Consequences

**Positive**

- One database, one backup and one migration path; no extra service in Compose.
- Traces double as conversation memory, so FR-03 needs no extra store.
- Every answer can be re-checked against the exact facts it used.

**Negative / risks**

- The database grows with every benchmark run (about 60 items × runs × models). This is small at our scale. Add an index on `(company, created_at)`. Harness runs are identified by the `turn_id`s the harness records, not by a `run_id` (corrected 2026-12-04, Amendment 1).
- Facts contain company data. That is acceptable because it stays in the same database under the same access control, and is visible only to AIAdmin. For any real-data phase, revisit data minimization (proposal 11.8).
- The trigger makes test teardown and resets need the bypass. The test settings and the dataset reset command must set it.

## Amendment 1 (2026-12-04, DOC-05)

From the diagrams and their independent review ([architecture §16.1](../04-design/architecture.md#161-open-items-found-while-drawing-the-diagrams-doc-05), [erd-traces](../04-design/diagrams/source/erd-traces.puml)).

**Decided** (team leader, 2026-12-04, during DOC-05):

- **OI-03, harness and export.** The harness runs inside the backend container. It records the `turn_id` of every benchmark answer and exports those traces with a management command that writes a manifest of `(turn_id, facts_sha256)` into the results package. The manifest is committed with the package, which gives the tamper evidence the in-row hash cannot. `run_id` (column, index, API filter, request header) is removed.

**Decided** (team, 2026-12-04):

- **OI-07**: trace models are plain `models.Model` with a UUID key (like `DocumentChunk`), not `BaseModel`, which writes an `AuditLog` row and `updated_*` fields on every save.
- **OI-08**: trace FKs use `on_delete=PROTECT`. `User` is hard-deleted and `User.company` is `CASCADE`, so without it a delete would try to remove append-only rows and fail inside the trigger.
- **OI-09**: `AgentTurn.branch_id` records the branch scope actually used (null for company-wide users), because `User.branch` can change.
- **OI-10**: `UNIQUE (turn_id, seq)`; `ToolCallRecord.status` ∈ {ok, error, timeout, denied}.
- **OI-13**: `AgentTurn.derived` (the server-computed values the grounding check allows) and `AgentTurn.clarification` (text and candidates, needed by the next turn).
- **OI-15**: the trigger also fires `BEFORE TRUNCATE`; `turn_index` is allocated with `select_for_update` so concurrent questions in one conversation do not break the unique key inside `finally`. The purge variable protects against accidents, not against the application's own database role.
