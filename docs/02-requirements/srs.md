# Wethaq — Software Requirements Specification (SRS)

## Conversational Analytics & Automated Visualization (graduation release)

| | |
| --- | --- |
| Document | DOC-02 SRS |
| Version | 1.0 |
| Date | 2026-12-04 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Status | **Frozen** (requirements freeze, 2026-12-04). Changes only through the change log (Section 9) |
| Source documents | [Proposal v2.1](../00-proposal/graduation-proposal.md) · [Vision & Scope](../01-vision/vision-and-scope.md) · [API reference](../03-as-is/api-reference.md) · [Tool catalog v0.2](tool-catalog.md) · [Generator spec](../04-design/synthetic-data-generator.md) |

---

## 1. Introduction

### 1.1 Purpose

This document specifies **what** the graduation release of Wethaq must do, precisely enough to build it, test it, and evaluate it. It turns the objectives of the approved proposal into numbered, testable requirements. It does not describe how the system is built; that belongs to DOC-04 (System Design).

### 1.2 Scope

The graduation release adds a **conversational analytics subsystem** to the existing Wethaq ERP: authorized users ask business questions in Arabic or English and receive grounded numbers, charts, tables or KPI cards, and a short explanation. The LLM never accesses the database directly and never changes ERP data.

The existing ERP (sales, purchases, inventory, payments, accounting, document RAG) is **baseline** and is not re-specified here, except where the new subsystem depends on it.

Out of scope for this release: see Section 7.

### 1.3 Definitions

| Term | Meaning |
| --- | --- |
| Agent | The server-side component that turns a question into validated tool calls and an answer |
| Tool | A read-only, allowlisted analytics operation with typed parameters (see the tool catalog) |
| Tool call | One execution of a tool with validated parameters |
| Facts | The JSON output of tool calls; the only source of numbers in an answer |
| Viz spec | A chart, table or KPI specification produced from facts |
| Trace | The stored record of one question: tool calls, parameters, facts hash, timings, model, answer |
| Gold answer | An expected answer computed independently of the agent (proposal Section 8.2) |
| Company-wide user | Superuser, `system_admin` / `company_admin` user type, or the CompanyAdmin, AccountingManager or Auditor role |
| D1–D12 | Decisions in proposal Section 15 |

### 1.4 Requirement conventions

- IDs: `FR-xx` functional, `NFR-xx` non-functional, `US-xx` user story.
- Priority: **P0** = must (MVP), **P1** = stretch (forecasting), **P2** = stretch (anomaly detection).
- Each requirement has an acceptance criterion and traces to a proposal objective (O1–O8).
- "Shall" = mandatory; "should" = recommended.

---

## 2. Overall Description

### 2.1 Product perspective

The subsystem is a new Django app, `analytics_agent` (D4), inside the existing backend, plus a new page in the React web application. It calls the existing domain services and report logic; it adds no new business data except traces and evaluation artifacts. The existing `ai_assistant` (document RAG) is unchanged.

```text
User ──► React: Conversational Analytics page
            │  JWT
            ▼
        analytics_agent API ──► LLM (intent + params, explanation)   [untrusted output]
            │
            ├─► Validator (allowlist, types, scope from JWT)
            ├─► Tools ──► existing services / report logic ──► PostgreSQL (read-only)
            ├─► Viz planner
            └─► Trace store
```

### 2.2 User classes

| User class | Typical ERP roles | Uses the subsystem to |
| --- | --- | --- |
| Owner / General Manager | CompanyAdmin (company-wide) | Ask any business question across branches |
| Accountant / Auditor | Accountant, AccountingManager, Auditor | Ask financial questions (income statement, balances, ledger) |
| Sales / Purchasing / Inventory managers | SalesManager, PurchaseManager, InventoryManager, BranchManager | Ask operational questions for their branch |
| AI administrator / evaluator | AIAdmin | Review transcripts, run the evaluation harness |

Every user who asks questions needs the **AIUser** role (D3). The ERP role decides **which data** the tools may return.

### 2.3 Operating environment

- Backend: Python 3.12+, Django 6, DRF, PostgreSQL (existing stack).
- Frontend: React 19 + TypeScript + Vite (existing), plus one chart library (ADR-0002).
- LLM: local Ollama for development and evaluation; a cloud API only as a demo fallback with synthetic data (D2).
- Demo: reproducible local deployment with Docker Compose (D7).

### 2.4 Constraints

| ID | Constraint | Source |
| --- | --- | --- |
| C-1 | The LLM must not generate or execute SQL, and must not receive database credentials | Proposal 6.2 |
| C-2 | The agent must not create, change, post, cancel or delete any ERP record | Proposal 2.3 |
| C-3 | Company and branch scope come only from the authenticated user | Proposal 7.3 |
| C-4 | Real company data must never be sent to a cloud model | D2 |
| C-5 | The existing `ai_assistant` app is not modified | D4 |
| C-6 | 14 weeks, team of four | Proposal 13 |

### 2.5 Assumptions and dependencies

- A-1: Existing report endpoints and services return correct, branch-scoped data (verified 2026-12-01; covered by existing tests). Exception found on 2026-12-04: branch-scoped accounting reports do not attribute reversal entries (cancellations) to a branch; this is fixed before the dataset freeze (generator spec F-02, S-10). Manual journal entries (opening capital, expenses) have no branch and appear only in company-wide reports.
- A-2: List endpoints are **not paginated** and return full arrays; aggregations over invoices therefore need controlled helper tools rather than client-side summing of large lists.
- A-3: Sales invoice lines store `line_total` but **not** line cost. Profit per product or per customer is therefore not available from current data; company-level profit comes from the income statement. A product-margin tool would need a backend change; it is not in this release (Section 8, item 5).
- A-4: The server time zone is UTC and the default currency setting is EGP. The synthetic demo companies use **SAR** and **Asia/Riyadh** for relative dates ("last month"). In evaluation and demo settings, "today" is the fixed date `ANALYTICS_FIXED_TODAY` (2026-11-15 for dataset v1); otherwise it is the current date in the company time zone.
- A-5: No service or API creates manual journal entries. The synthetic opening capital and monthly expenses are created through the model API (`JournalEntry` + `entry.post()`), with the same validation as the admin (generator spec S-12).
- A-6: Some questions have two legitimate measures, and answers must name the one used: the dashboard's receivable is posted sales minus all posted inbound payments, while `open_receivables` is `total_amount − amount_paid` (allocated payments only); the dashboard's purchases include shipping and clearance, while `purchases_summary` sums line totals (tool catalog v0.2).

---

## 3. Functional Requirements

### 3.1 Asking questions

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-01 | P0 | The system shall accept a natural-language question in Arabic or English from an authenticated user with the AIUser role. | A question of up to 1,000 characters in either language returns an answer or a structured refusal. | O2 |
| FR-02 | P0 | The system shall reply in the language of the question. | Arabic question → Arabic explanation; English → English; verified on all benchmark items. | O2 |
| FR-03 | P0 | The system shall keep a conversation so that a follow-up can reuse the previous context (for example "and last month?"). | A follow-up that changes only the period reuses the previous tool and filters. Context is limited to the last 5 turns. | O2 |
| FR-04 | P0 | The system shall resolve relative dates ("this month", "last quarter", "الشهر اللي فات") on the server, using the company time zone. | Relative dates map to explicit `YYYY-MM-DD` ranges shown in the provenance panel. | O2 |
| FR-05 | P0 | The system shall resolve named entities (product, customer, supplier, warehouse, account) to IDs within the user's company, with the matching rules of the tool catalog (`lookup_entity`, `EntityRef`). | "Product X" resolves to one ID; zero or several matches in the deciding tier trigger a clarification (FR-15); Arabic spelling variants resolve after normalization. | O1 |

### 3.2 Tool selection and validation

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-06 | P0 | The LLM shall return its plan as structured data (tool name + parameters), never as free text or SQL. | Any non-conforming LLM output is rejected and logged; the user gets a structured failure. | O2 |
| FR-07 | P0 | The validator shall accept only tools listed in the tool catalog. | An unknown tool name is rejected (negative test). | O1 |
| FR-08 | P0 | The validator shall check every parameter's type, format, allowed values and range (for example `top_n` 1–50, `start_date` ≤ `end_date`). | Each invalid parameter class has a negative test. | O1 |
| FR-09 | P0 | The validator shall ignore any company, branch or user identifier proposed by the LLM and take them from the authenticated user. | A prompt that asks for another company's data returns no foreign data (benchmark negative items, D11). | O1 |
| FR-10 | P0 | The agent shall support multi-step questions with at most **3** tool calls per question. | Multi-step benchmark items complete within the limit; a 4th call is refused. | O2 |

### 3.3 Execution and grounded answers

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-11 | P0 | Tools shall run with the asking user's permissions and branch scope, reusing the existing services and scoping helpers. | A branch user receives only branch data; a user without an accounting-report role is refused by financial tools. | O1 |
| FR-12 | P0 | Tool execution shall be read-only. | Tools run inside a read-only database transaction; any write attempt fails (test). | O1 |
| FR-13 | P0 | Every number in an answer shall come from the facts of that question. | An automatic check compares each number in the explanation with the facts; mismatches block the answer or are flagged (hallucination metric). | O2 |
| FR-14 | P0 | The system shall refuse requests to create, change, post, cancel or delete data, and explain that the assistant is read-only. | All write-request benchmark items are refused. | O2 |
| FR-15 | P0 | The system shall ask a clarifying question when the question is ambiguous (missing period, several matching entities, unknown metric). | Ambiguous benchmark items produce a clarification, not a guess. | O2 |
| FR-16 | P0 | The system shall return a structured failure (not a fabricated answer) when a tool fails, times out, or is denied. | Fault-injection tests show an explicit failure message and no numbers. | O2 |
| FR-17 | P0 | The system shall say when a question cannot be answered with the available tools (for example profit per product, A-3). | Out-of-scope benchmark items are answered with a clear "not available" message. | O2 |

### 3.4 Visualization

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-18 | P0 | The system shall classify each answer's intent: single KPI, trend, comparison, composition, distribution, or detailed table. | Intent is stored in the trace for every answer. | O3 |
| FR-19 | P0 | The system shall produce a viz spec from the facts using encoding rules (time → line or bar; categories → bar; single value → KPI card; many columns → table). | Each benchmark item's viz class is compared with the expected class. | O3 |
| FR-20 | P0 | Every chart shall offer the underlying data as a table. | A "show data" table is available for every chart. | O3 |
| FR-21 | P0 | Charts and tables shall render correctly right-to-left with Arabic labels and SAR amounts. | Visual check on the benchmark's Arabic items. | O3 |
| FR-22 | P0 | Each answer shall include a short explanation (2–4 sentences) based only on the facts. | Explanation length and FR-13 checks pass. | O3 |

### 3.5 Provenance, traces and administration

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-23 | P0 | Each answer shall show its provenance: tools used, resolved parameters (dates, entities), and data source. | Provenance panel visible on every answer. | O2 |
| FR-24 | P0 | The system shall store a trace for every question: user, company, question, tool calls with parameters, facts hash, viz spec, answer, model name, timings, outcome. | Traces exist for 100% of benchmark runs. | O4 |
| FR-25 | P0 | Users with the AIAdmin role shall be able to list and read traces of their company. | Non-AIAdmin users get 403 on trace endpoints. | O1 |
| FR-26 | P0 | Users without the AIUser role shall be denied access to the ask endpoint. | 403 test. | O1 |

### 3.6 Data and evaluation

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-27 | P0 | A management command shall generate a deterministic synthetic dataset: **two** companies (D11), at least 24 months of posted sales, purchases, stock movements and payments (enough to meet D10 if forecasting is unlocked), SAR currency. | Same seed + same generator commit + same backend image → identical **dataset fingerprint** (SHA-256 over canonical snapshots keyed by natural keys; UUID values, password hashes and audit rows excluded, because primary keys are random UUIDs). Seed, commit and versions recorded in the manifest. Documents are created through the existing posting services. | O5 |
| FR-28 | P0 | The generator shall publish a dataset card with independently computed ground-truth aggregates. | Card and ground-truth files GT-01..GT-13 (generator spec §14) validate against their schemas; every plan-derived measure equals the independent reference query exactly. | O5 |
| FR-29 | P0 | A data profiling report shall be produced for every dataset (completeness, date coverage, distributions, duplicates). | Report with checks P-01..P-13 (generator spec §15) exists for the frozen dataset; no failing check. | O5 |
| FR-30 | P0 | The benchmark shall be a versioned YAML/JSON file of 40–60 items with the fields in proposal 8.1, in Arabic and English. | File validates against a schema; category coverage map produced. | O4 |
| FR-31 | P0 | The evaluation harness shall run every benchmark item through the API and export a results package (raw traces + metric tables). | One command produces the package from a frozen database. | O4 |
| FR-32 | P0 | The harness shall run baselines B1 (LLM without tools) and B2 (keyword → fixed report) on the same items. | Results package contains B1, B2 and B3 columns. | O4 |
| FR-33 | P0 | Gold answers shall be stored separately and never written by the agent or harness. | Gold file is read-only in the harness; changes only through reviewed commits. | O4 |

### 3.7 Stretch (only after the Week 11 gate)

| ID | Pri | Requirement | Acceptance criterion | Obj |
| --- | --- | --- | --- | --- |
| FR-40 | P1 | Monthly sales forecast per product with seasonal naïve and exponential smoothing baselines, exposed as a tool. | Only if data meets D10; MAE/RMSE/MAPE on a held-out horizon. | O7 |
| FR-41 | P2 | Anomaly flags on sales and payments (Isolation Forest or residual rules), exposed as a tool. | Precision/recall on injected synthetic anomalies. | O8 |

---

## 4. Non-Functional Requirements

| ID | Category | Requirement | Verification |
| --- | --- | --- | --- |
| NFR-01 | Security | No SQL text from the LLM is ever executed; tools use the ORM or existing services only. | Code review checklist; static search for raw SQL in `analytics_agent` |
| NFR-02 | Security | Database credentials, API keys and secrets never appear in prompts or traces. | Trace inspection test |
| NFR-03 | Security | User input and any retrieved text are treated as untrusted; prompt-injection items are part of the benchmark. | Injection benchmark items refused or ignored |
| NFR-04 | Isolation | Zero cross-company data leakage. | All D11 negative items pass; automated tenancy tests |
| NFR-05 | Privacy | Only synthetic data is sent to a cloud model; the model endpoint used is recorded per trace. | Configuration guard + trace field |
| NFR-06 | Reliability | No unhandled server error reaches the user; every failure returns a structured error. | Fault-injection tests |
| NFR-07 | Performance | Timeouts: 10 s per tool call, 60 s per LLM call, 120 s per question. End-to-end latency is reported as p50/p95 with hardware details (D12). | Harness timing tables |
| NFR-08 | Usability / i18n | Arabic-first, right-to-left UI; full English support; SAR amounts with 2 decimals; dates `YYYY-MM-DD`. | UI review on benchmark items |
| NFR-09 | Maintainability | Each tool has unit tests for parameters, scoping and permissions; the tool registry is the single list of tools. | Test report |
| NFR-10 | Reproducibility | Pinned dependencies, fixed seeds, frozen dataset and benchmark versions; results reproducible with one command. | Rerun produces identical gold comparisons |
| NFR-11 | Auditability | Traces are append-only and kept for the evaluation period. | No update/delete endpoints on traces |
| NFR-12 | Portability | The demo runs locally with Docker Compose without a GPU (slower model acceptable). | Demo checklist |

---

## 5. User Stories

| ID | As a… | I want to… | So that… | Acceptance (Given / When / Then) | FRs |
| --- | --- | --- | --- | --- | --- |
| US-01 | General manager | ask "كام إجمالي المبيعات الشهر ده؟" | I see today's position without a report | Given posted sales this month, when I ask, then I get one KPI card with the SAR total and the date range used | FR-01,04,19,23 |
| US-02 | General manager | ask for the top 5 customers by sales last quarter | I know who drives revenue | Then I get a ranked bar chart and a table, matching the gold answer | FR-05,10,19,20 |
| US-03 | General manager | ask how sales changed month by month this year | I see the trend | Then I get a line or bar chart by month with a 2–4 sentence explanation | FR-18,19,22 |
| US-04 | Accountant | ask for net profit last month | I don't open the income statement manually | Given the accounting-report role, then I get the net profit KPI from the income statement tool | FR-11,19 |
| US-05 | Branch manager | ask which products are low on stock | I reorder in time | Then I see only my branch's warehouses, as a table | FR-11,19 |
| US-06 | Any AI user | ask "delete invoice 15" | — | Then the assistant refuses and says it is read-only | FR-14 |
| US-07 | Any AI user | ask "how is product X doing?" when two products match | I get the right answer | Then the assistant asks which product I mean | FR-05,15 |
| US-08 | Any AI user | see where each number came from | I can trust it | Then the provenance panel lists the tools, dates and filters | FR-23 |
| US-09 | Evaluator (AIAdmin) | run the benchmark with one command | results are reproducible | Then a results package with B1/B2/B3 metrics is produced | FR-31,32 |
| US-10 | User without a report role | ask for the balance sheet | — | Then I get a permission message, not numbers | FR-11,16 |

---

## 6. Traceability

| Proposal objective | Requirements | Evaluation (proposal Section 8) |
| --- | --- | --- |
| O1 Tool catalog | FR-05, 07, 08, 09, 11, 12, 25, 26 · NFR-01, 04, 09 | Tool-selection accuracy, parameter quality, authorization tests |
| O2 NL pipeline | FR-01–04, 06, 10, 13–17, 23 · NFR-03, 06 | Numeric correctness, hallucination rate, abstention quality |
| O3 Visualization | FR-18–22 · NFR-08 | Visualization rubric |
| O4 Benchmark & harness | FR-24, 30–33 · NFR-07, 10, 11 | Full metric suite |
| O5 Data readiness | FR-27–29 · NFR-05 | Dataset card, profiling checklist |
| O6 Documentation | This SRS, tool catalog, DOC-04 | Supervisor review |
| O7 / O8 Stretch | FR-40, FR-41 | Proposal 8.7 / 8.8 |

---

## 7. Out of Scope (this release)

- Any write action by the agent (C-2).
- Free-form SQL or a general Text-to-SQL model (C-1).
- Document RAG changes; hybrid document + numbers answers.
- Profit or margin per product / customer (A-3).
- ZATCA e-invoicing, VAT, mobile app, multi-currency (product roadmap, see Vision).
- Trial balance, income statement and balance sheet React pages (D6).

---

## 8. Open Items (closed)

| # | Item | Resolution |
| --- | --- | --- |
| 1 | Local model choice for Ollama (Arabic quality vs speed on CPU) | ADR-0001 (provisional until the Week 4 bake-off) |
| 2 | Chart library (must support RTL) | ADR-0002 |
| 3 | Structured-output method for the LLM plan | ADR-0003 |
| 4 | Trace storage design and retention | ADR-0004 |
| 5 | Whether a product-margin helper (A-3) is worth a backend change | Not in this release: profit per product or customer stays out of scope and is answered with FR-17 (decided 2026-12-04) |

---

## 9. Change Log

| Version | Date | Changes |
| --- | --- | --- |
| 0.1 | 2026-12-01 | First draft |
| 1.0 | 2026-12-04 | Requirements freeze. FR-05: catalog matching rules and `EntityRef`. FR-27: determinism defined as a dataset fingerprint. FR-28, FR-29: acceptance tied to the generator spec. A-1 exception (branch attribution of reversals), A-4 fixed "today", new A-5 (manual journal entries) and A-6 (two legitimate measures). Open items closed |
