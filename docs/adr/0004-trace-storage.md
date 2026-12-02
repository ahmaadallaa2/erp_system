# 0004. Trace storage and retention

Date: 2026-12-01
Status: Accepted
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
2. **Store the full facts, not only the hash.** Facts are bounded (`top_n` ≤ 50, ledger range limits), so they stay small, and they make every answer verifiable after the data changes. The hash proves a later export was not edited.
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

- The database grows with every benchmark run (about 60 items × runs × models). This is small at our scale. Add an index on `(company, created_at)` and filter by `run_id` for harness runs.
- Facts contain company data. That is acceptable because it stays in the same database under the same access control, and is visible only to AIAdmin. For any real-data phase, revisit data minimization (proposal 11.8).
- The trigger makes test teardown and resets need the bypass. The test settings and the dataset reset command must set it.
