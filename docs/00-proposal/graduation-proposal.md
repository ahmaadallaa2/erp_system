# Graduation Project Proposal

## Wethaq (وثاق): AI-Powered ERP for Conversational Business Analytics and Automated Data Visualization

| Field | Value |
| --- | --- |
| Project type | Graduation project (team of 4) |
| Institution | Artificial Intelligence Engineering, New Mansoura University |
| Team members | Ahmed Alaa Mahmoud Abdeldayem — 222101400 (Team Leader)<br>Ahmed Tamer Eldeeb — 222101352<br>Abdelrahman Gamal Abdelmenam Ismail — 222101508<br>Amr Gabr Mohamed Ahmed — 222101406 |
| Supervisor | Dr. Hesham Elkady |
| Duration | 14 weeks (start date: Decision D1) |
| Base platform | Existing Wethaq ERP: Django REST Framework + PostgreSQL backend and React frontend (repository `erp_system`, tag `v0-prototype`) |
| Version | 2.1 |
| Date | 1 December 2026 |
| Status | Final — submitted for supervisor approval |

### Revision history

| Version | Date | Changes |
| --- | --- | --- |
| 1.0 | 28 October 2026 | First version. |
| 1.1 | 1 December 2026 | Product name fixed to Wethaq (the earlier "TRUST" name was retired in the repository). Repository evidence re-verified against the code; references to a repository assessment file that does not exist were replaced with code and documentation paths. The "API host hardcoded to localhost" risk was removed (now configurable). Arabic-first bilingual UX and the Saudi pilot context recorded. Product context section added (1.6). Resolved items removed from Section 15. |
| 2.0 | 1 December 2026 | Final version. All inline open markers replaced by a decisions table (Section 15) in which the team proposes an answer for each decision (D1–D12). Cover completed with team members, student IDs and supervisor. Cross-company isolation added to the evaluation. Reference formatting finalized. |
| 2.1 | 1 December 2026 | Corrected the branch-scoping risk in Section 10: the existing list and report endpoints are branch-scoped (verified in the code); the risk applies to new aggregate helpers. |

---

## Abstract

Enterprise Resource Planning (ERP) systems store rich transactional data across sales, purchases, inventory, and accounting, yet non-technical users often cannot obtain timely insights without specialized reporting skills. This project proposes an AI-powered conversational analytics layer on top of an already implemented modular ERP, Wethaq (Django REST Framework, PostgreSQL, and React).

The primary deliverables are:

1. **Natural-language (NL) business questions** answered from authorized, company-scoped ERP data via validated, read-only analytics tools that wrap existing report and dashboard APIs and, where necessary, tightly controlled parameterized query helpers — **not** unrestricted LLM-generated SQL.
2. **Automatic charts, tables, KPIs, and short explanations** that provide a Power BI–like conversational analytics experience inside the ERP, without claiming to replace a full enterprise BI platform.

Supporting deliverables include a synthetic demo dataset, a 40–60 question evaluation benchmark with independently validated expected answers, and a data profiling and cleaning protocol for synthetic data and, if explicitly authorized, real company Excel extracts.

Sales forecasting and anomaly detection are optional stretch goals, contingent on time, data sufficiency and quality, and feasible evaluation. The existing document-based RAG assistant is prior work and is not claimed as a graduation contribution. The gap addressed here is analysis of structured ERP transactional data, which the current RAG path does not perform.

Experimental results are pending until the evaluation protocol has been executed; this proposal does not report measured accuracy, latency, or related outcomes.

**Keywords:** ERP, conversational analytics, large language models, tool-augmented agents, natural language to visualization, Text-to-SQL safety, evaluation benchmark.

---

## 1. Introduction

### 1.1 Background

Modern SMEs and mid-market firms rely on ERP systems to record commercial and financial events. Value is unlocked when decision-makers can ask operational questions — for example revenue by period, stock risk, or receivables exposure — and receive trustworthy numbers with clear visualizations. Commercial BI tools (Power BI–class products) support analysts who can model data and author dashboards; they do not remove the barrier for conversational, on-demand exploration by everyday ERP users.

Large language models (LLMs) have revived interest in natural language interfaces to databases (NLIDBs / Text-to-SQL) and natural language to visualization (NL2VIS) (Katsogiannis-Meimarakis & Koutrika, 2023; Shen et al., 2023; Zhang et al., 2024). Unrestricted LLM-generated SQL against production schemas is unsafe: models may invent joins, ignore tenancy filters, or bypass authorization. A safer pattern is **tool-mediated analytics**: the LLM proposes intent and parameters; server-side tools execute only pre-validated, read-only operations under the authenticated user's JWT, company and branch scope (cf. ReAct-style reasoning and acting; Yao et al., 2023). Existing ERP authorization remains authoritative.

### 1.2 Existing system (prior work — not claimed as new)

A read-only inspection of the repository establishes the following baseline. These capabilities are inherited infrastructure, not graduation inventions. Evidence paths are listed in Appendix A.

| Area | Status (verified in the repository, 1 December 2026) |
| --- | --- |
| Backend | Django monolith with domain apps: `core`, `users`, `partners`, `inventory`, `sales`, `purchases`, `accounting`, `ai_assistant` |
| Frontend | React (Vite) SPA: dashboard, partners, inventory, sales and purchase invoices, payments, general ledger, document AI assistant |
| Authorization | JWT; company membership; role-based posting and report permissions |
| Business logic | Post/cancel services for sales, purchases, stock and payments; double-entry journals; payment allocation API |
| Reporting APIs | Dashboard summary; inventory reports; general ledger, trial balance, income statement, balance sheet |
| Existing AI | Document RAG only (PDF/DOCX → chunk → embeddings → local FAISS → optional local Ollama Q&A with citations) |
| Charting library | None in frontend dependencies; the dashboard uses custom KPI and bar widgets |
| Structured-data AI | Absent — document RAG does not query sales, inventory or ledger transactions |
| Production dataset | The development database is not assumed to contain a real business dataset suitable for experiments |

This proposal extends that platform. Invoice posting, financial report APIs, document RAG, and related modules must be cited as existing baseline.

### 1.3 Problem statement

Non-technical ERP users cannot conversationally query posted transactional data and obtain trustworthy, visualized answers. The current AI module answers questions about uploaded documents, not about structured ERP facts. Manual navigation of lists and a limited dashboard does not substitute for ad-hoc analytics. Unrestricted Text-to-SQL would be an unsafe default on multi-company accounting data.

Separately, any later use of real company Excel extracts requires profiling, cleaning, and confidentiality controls before experiments — none of which can be assumed ready, clean, representative, or approved today.

### 1.4 Motivation

- **Business:** faster operational decisions without waiting for a dedicated BI specialist for routine questions.
- **Technical:** existing report APIs already encode posting filters and permissions, which makes them suitable tool surfaces for grounded answers.
- **Academic:** combines NL interfaces, safe tool use, visualization recommendation, and empirical evaluation on a real ERP schema, with clear boundaries between prior and new work.
- **Feasibility:** four students, about 14 weeks; the MVP focuses on NL analytics and automated visualization; forecasting and anomaly detection remain stretch goals only.

### 1.5 Positioning relative to Power BI

The intended user experience is conversational analytics with automatic visuals: ask a business question, receive numbers, charts, tables or KPIs, and a short explanation — similar in purpose to interactive BI exploration. The project is **not** a complete Power BI or Tableau replacement: it does not aim to deliver enterprise semantic models, self-service dataflows, broad connector ecosystems, or full governance suites. The scope is a feasible MVP embedded in the existing ERP web application.

### 1.6 Product context (beyond the graduation scope)

Wethaq originated from a real need in a family-owned trading company in Saudi Arabia. The long-term product vision is an Arabic-first, AI-native ERP for small and medium trading companies in Saudi Arabia (see `docs/01-vision/vision-and-scope.md`). That vision includes items that are **outside this graduation project**, such as ZATCA e-invoicing, VAT, and a mobile manager application. They are mentioned here only to explain the product direction; this proposal does not commit to them.

The Saudi pilot company is the intended source of real Excel extracts for Phase B (Section 6.4), subject to the same authorization and confidentiality controls. Because the target users are Arabic speakers, the conversational analytics experience is **Arabic-first and bilingual (Arabic and English)**.

---

## 2. Aim and Objectives

### 2.1 Aim

To design, implement, and evaluate an AI-powered conversational analytics and automated visualization subsystem for the Wethaq ERP, enabling authorized users to ask natural-language business questions and receive grounded numerical answers with appropriate charts, tables or KPIs and brief explanations, **without** granting the LLM unrestricted database access or the ability to execute arbitrary SQL.

### 2.2 Measurable objectives

#### Primary (MVP — must complete)

1. **Tool catalog.** Document and implement a set of read-only analytics tools wrapping existing dashboard, report and list APIs and, if needed, a small number of controlled parameterized query helpers. Each tool must enforce company scope (and branch scope where applicable) using the authenticated user context, and must respect existing backend authorization.
2. **NL analytics pipeline.** Implement NL → intent and parameter proposal → server-side validation → tool execution → numeric result packaging → LLM explanation grounded only in tool outputs. The system must refuse or ask for clarification when tools cannot answer, and must not invent numerical results.
3. **Automatic visualization.** Given tool results and question intent, select and render a chart, table and/or KPI cards with a short textual explanation (Power BI–like purpose; not a full BI clone).
4. **Evaluation benchmark and harness.** Build about 40–60 representative business questions across defined analytical categories (Section 8), with expected answers, expected tools or data sources, and visualization expectations. Gold answers must be independently validated (Section 8.2) to avoid circular evaluation. Report correctness, tool selection, visualization, latency, and failure-handling metrics. Results remain pending until experiments are run.
5. **Data readiness track.** Deliver a written data profiling and cleaning protocol for synthetic seed data and for any future Excel import; produce at least one synthetic end-to-end demo dataset sufficient for MVP evaluation.
6. **Documentation.** Architecture description, LLM misuse threat notes, tool catalog, user-oriented demo guide, and an explicit prior-work vs contribution matrix.

#### Optional / stretch (lower priority — not mandatory for the MVP)

7. **Sales forecasting** — only if time-series length and quality meet predefined sufficiency criteria (Section 6.5); otherwise document why it was deferred.
8. **Anomaly detection** — only if a feasible labeled or synthetic evaluation protocol is agreed; otherwise document why it was deferred.

### 2.3 Non-goals (MVP)

- Training or fine-tuning a foundation LLM from scratch.
- Autonomous posting, cancelling, or changing of invoices, journals, payments, or stock by the LLM.
- Claiming the existing document RAG pipeline as a new deliverable. Hybrid "document + numbers" answers are out of MVP scope unless surplus time remains after P0.
- Full replacement of Power BI or Tableau.
- Unrestricted LLM-generated SQL against PostgreSQL.
- Mandatory delivery of forecasting or anomaly detection.
- Product-vision items outside this project: ZATCA e-invoicing, VAT, and the mobile application (Section 1.6).

### 2.4 Traceability (objectives → method → evaluation)

| Objective | Implementation plan | Evaluation |
| --- | --- | --- |
| 1 Tool catalog | Sections 6.2, 7.2 | Tool-selection accuracy; authorization and negative tests |
| 2 NL pipeline | Sections 6.2, 7.1, 7.3 | Numeric correctness; hallucination and abstention rates |
| 3 Automatic visualization | Section 6.3 | Visualization suitability rubric |
| 4 Benchmark | Section 8 | Full metric suite; reproducible procedure |
| 5 Data readiness | Section 6.4; Appendix B | Dataset documentation; profiling checklist completion |
| 6 Documentation | Sections 12–14 | Supervisor review of deliverables |
| 7–8 Stretch | Section 6.5 | Sections 8.7–8.8, only if unlocked |

---

## 3. Research Questions

- **RQ1.** How accurately can an LLM-mediated, tool-constrained assistant answer ERP operational questions relative to independently validated gold answers on a controlled synthetic dataset?
- **RQ2.** How often does an automatic visualization layer select a suitable chart, table or KPI encoding for the returned data and question type (rubric, human raters)?
- **RQ3.** Which failure modes dominate (wrong tool, wrong parameters, tenancy-leak attempts, hallucinated numbers, ambiguous NL), and how well does the system abstain or ask for clarification?
- **RQ4 (stretch).** If sales history is sufficient, how do simple forecasting baselines (for example seasonal naïve and exponential smoothing) perform on held-out periods under standard error metrics?
- **RQ5 (stretch).** If anomaly evaluation is feasible, how well do unsupervised detectors surface injected or expert-labeled anomalies at acceptable precision and recall?

---

## 4. Related Work

### 4.1 Natural language interfaces to databases

Text-to-SQL surveys document decades of NLIDB research and the recent deep learning and LLM wave (Katsogiannis-Meimarakis & Koutrika, 2023; Shi et al., 2025; Liu et al., 2025). Benchmarks such as Spider emphasize complex schemas, but execution accuracy alone does not equal enterprise safety: production ERPs require row-level tenancy, soft-delete awareness, and "posted vs draft" semantics. This project therefore prefers API and tool grounding over open SQL generation, while situating the work in the NLIDB literature.

**Distinction:** we do not propose a new general Text-to-SQL model. We propose a domain-constrained agent over an existing ERP's authorized report surfaces.

### 4.2 Natural language and automated visualization

NL2VIS and visualization-oriented NL interfaces map utterances to visual encodings or visualization grammars (Shen et al., 2023; Luo et al., 2021; Narechania et al., 2021). LLM-era systems can propose chart specifications from tabular results (for example Chat2VIS; Maddigan & Sušnjak, 2023). Zhang et al. (2024) survey NL interfaces for tabular querying and visualization jointly.

**Distinction:** our contribution is applied — recommend and render visualizations for ERP tool outputs inside an existing operational web application, with suitability evaluation — not a new general NL2VIS benchmark or commercial BI suite.

### 4.3 Retrieval-augmented generation vs structured analytics

RAG (Lewis et al., 2020) grounds generation in retrieved text passages. The existing ERP module already implements a document RAG path (prior work). Structured analytics requires deterministic retrieval of facts from transactional systems, which RAG over PDFs does not provide. Hybrid architectures may be future work; the MVP focuses on structured grounding.

### 4.4 LLM agents and tool use

ReAct (Yao et al., 2023) interleaves reasoning with actions against external tools, reducing hallucination when observations are injected. Function and tool calling in modern LLM stacks is the engineering counterpart. We adopt this pattern with ERP-specific tools and strict server-side validation. The safeguards described in Sections 6–7 are proposed design requirements, not claims that they are already implemented in the repository.

### 4.5 Forecasting and anomaly detection (stretch context only)

Classical forecasting practice emphasizes exploratory analysis, baselines, and error metrics such as MAE, RMSE and MAPE before complex models (Hyndman & Athanasopoulos, 2021). Isolation Forest is a standard unsupervised anomaly detection method (Liu, Ting, & Zhou, 2008). Both remain conditional in this proposal.

### 4.6 Commercial BI and ERP AI

Power BI–class tools emphasize curated semantic models and interactive visuals. ERP vendors increasingly market AI copilots. Academic positioning: a feasible student MVP on a real codebase, with safety-first tool mediation and measurable evaluation, rather than a commercial feature checklist.

---

## 5. Proposed Scope and MVP Recommendation

### 5.1 Priority tiers

| Priority | Capability | Status in plan |
| --- | --- | --- |
| P0 — MVP | NL business analytics grounded in authorized ERP data | Mandatory |
| P0 — MVP | Automatic charts, tables, KPIs and short explanations | Mandatory |
| P0 — MVP | Synthetic demo dataset + 40–60 question benchmark + evaluation harness | Mandatory |
| P0 — MVP | Profiling and cleaning protocol (synthetic; Excel if approved) | Mandatory |
| P1 — Stretch | Sales forecasting | Optional; Week 11 gate |
| P2 — Stretch | Anomaly detection | Optional; after or instead of P1, only if feasible |

### 5.2 Recommended MVP (14 weeks, 4 students)

**Will implement (new work):**

1. **Analytics agent backend** (a new Django app, `analytics_agent`, next to the existing `ai_assistant`; Decision D4): tool registry, validators, audit trace of tool calls, grounded answer assembly.
2. **Frontend conversational analytics page:** chat, result panel (KPIs, table, chart), and provenance of the tools and data sources used. Arabic-first, right-to-left, bilingual.
3. **Visualization engine:** map result schemas to a chosen React chart library (none is present today); rule and LLM hybrid for chart-type selection, with a table fallback.
4. **Synthetic demo company dataset** via management commands or fixtures, with documented ground-truth aggregates.
5. **Offline evaluation harness** with independently validated gold answers and visualization rubrics.
6. **Security and privacy documentation:** no unrestricted SQL; prompt-injection mitigations; Excel handling procedure.

**Already provided by the existing ERP (baseline):** domain modules, JWT and authorization, posting services, report and dashboard APIs, document RAG, operational React pages.

**Excluded from the MVP:** forecasting UI and models; anomaly dashboards; document RAG upgrades as a graded deliverable; full trial balance, income statement and balance sheet React pages (the APIs already exist; equivalent human-facing pages are nice to have if chat tools cover them); autonomous write actions.

### 5.3 What is new vs what already exists

| Existing (do not claim as new) | New (graduation contribution) |
| --- | --- |
| Sales, purchases, inventory and accounting APIs and posting services | NL → validated tool orchestration over those APIs |
| Dashboard and financial report endpoints | Conversational access and explanations grounded in their responses |
| Document RAG (FAISS + Ollama) | Structured analytics path (a distinct pipeline) |
| Custom dashboard bars | General automatic visualization for analytical result shapes |
| Role and JWT infrastructure | AI analytics tools that reuse that authorization and enforce the existing AIUser and AIAdmin roles (Decision D3) |

---

## 6. Methodology

### 6.1 Overall approach

Applied research in a design-science style: build → measure → refine on the fixed ERP codebase, with an evaluation protocol defined before claiming success. No fabricated experimental results are reported in this proposal; metrics will be collected during the project and documented in a results package.

### 6.2 Safe NL → analytics design (core method)

```text
User utterance (natural language)
  → LLM proposes intent + candidate tool(s) + parameters        [untrusted]
  → Server validator:
       • allowlisted tools only
       • type and range checks
       • company and branch scope from the JWT (never from the LLM)
       • existing permission checks remain authoritative
       • read-only enforcement; writes denied
  → Execute tool → JSON facts                                    [trusted]
  → Visualization planner (rules ± LLM) → chart/table/KPI specification
  → LLM explanation constrained to the JSON facts + visualization summary
  → Persist transcript + tool trace (for audit and evaluation)
```

**Design safeguards** (proposed requirements for the graduation implementation; not claimed as already shipped):

1. **No unrestricted LLM SQL.** The LLM must not receive raw database credentials or execute arbitrary SQL. Optional controlled query helpers, if introduced, must use parameterized ORM or query builders, fixed join graphs, a mandatory company from the authenticated user, and deny lists for write operations.
2. **Prefer existing report APIs** (dashboard, inventory reports, general ledger, trial balance, income statement, balance sheet, invoice and payment list filters) as first-class tools.
3. **Answers that lack tool evidence must refuse or ask clarifying questions** — never invent KPIs or financial figures.
4. **Mutations** (post invoice, allocate payment, adjust stock, etc.) are out of scope for the agent.
5. **Results shown to users are traceable** to the tool(s) and, where practical, the key filter parameters.
6. **Secrets** (database passwords, API keys) remain in environment configuration and are never placed in prompts.
7. **Errors** (tool failure, timeout, permission denied) produce structured failure responses rather than fabricated numbers.

### 6.3 Visualization method

- Classify analytical intent: trend, comparison, composition, distribution, single KPI, detailed table.
- Apply encoding guidelines (for example time → line or bar; categorical comparison → bar).
- Always offer a data table fallback.
- Attach a short explanation (typically 2–4 sentences) that references only the returned numeric facts, in the user's language (Arabic or English).

### 6.4 Dataset and data preparation strategy

**Phase A — Synthetic (default for development and MVP evaluation).** Generate multi-month posted sales, purchases, stock, and payments for one demo company, with known aggregates published in a dataset card so that gold answers can be computed independently. Profile the synthetic data (completeness, date coverage, distributions) before freezing the benchmark.

**Phase B — Real Excel extracts from the pilot company (optional, only if explicitly authorized).** Before any import or model fitting:

1. Written permission and purpose limitation.
2. Profiling: schema mapping, missing values, duplicates, date validity, currency and units, outliers, personal data columns.
3. Cleaning and normalization plan; raw files stored outside the git repository under access control.
4. Anonymization or aggregation where required.
5. Representativeness statement: Excel extracts may be incomplete compared with a live ERP; results are labeled accordingly.
6. Do not assume that company data will arrive, be clean, be representative, or be approved within the 14 weeks.

### 6.5 Stretch methods (conditional)

- **Forecasting:** only if there are at least N periods of stable posted sales (N is confirmed after profiling; proposed: at least 24 monthly points, Decision D10). Start with seasonal naïve and simple exponential smoothing; report MAE, RMSE and MAPE (or sMAPE if zeros appear) on a held-out horizon (Hyndman & Athanasopoulos, 2021).
- **Anomaly detection:** prefer injected synthetic anomalies or expert labels; Isolation Forest or residual-based rules on sales and payment features (Liu, Ting, & Zhou, 2008). Proceed only if precision and recall can be estimated honestly.

### 6.6 Team methodology

Weekly milestones, a shared backlog, and code review. Suggested roles (with rotating reviews):

| Member | Role |
| --- | --- |
| A | Agent and backend tools |
| B | Frontend chat and visualization |
| C | Data and evaluation |
| D | Integration, security and documentation |

Timeline in Section 13.

---

## 7. System Architecture

### 7.1 Logical architecture

```text
┌────────────────────────────────────────────────────────────┐
│ React SPA                                                  │
│ Existing ERP pages  |  NEW: Conversational Analytics UI     │
│                     |  chat + charts / tables / KPIs        │
└──────────────┬────────────────────────────┬────────────────┘
               │ JWT                        │ JWT
┌──────────────▼────────────────────────────▼────────────────┐
│ Django REST                                                │
│ Existing domain APIs (sales, inventory, accounting, …)     │
│ NEW: Analytics Agent API (ask, tools, transcripts)         │
│      ├─ Tool registry + validators                         │
│      ├─ LLM client (local Ollama; cloud fallback — D2)     │
│      └─ Visualization spec builder                         │
│ Existing: ai_assistant document RAG (prior work)           │
└──────────────┬─────────────────────────────────────────────┘
               │
       ┌───────▼────────┐
       │ PostgreSQL     │   posted transactional data
       └────────────────┘
```

### 7.2 Tool surface (initial catalog — illustrative)

| Tool | Backing (existing API or controlled helper) | Example NL question |
| --- | --- | --- |
| `dashboard_summary` | `GET /api/dashboard/summary/` | "How are sales and stock looking this month?" |
| `inventory_warehouse_balances` | `GET /api/inventory/reports/warehouse-balances/` | "Which warehouse is low on product X?" |
| `inventory_product_movements` | `GET /api/inventory/reports/product-movements/` | "Show movements for SKU … in the last 30 days" |
| `sales_invoices_query` | Sales invoice list with filters (± controlled aggregate helper) | "Top customers by posted sales in Q1" |
| `financial_income_statement` | `GET /api/accounting/reports/income-statement/` | "What was net income last month?" |
| `financial_trial_balance` | `GET /api/accounting/reports/trial-balance/` | "Trial balance as of …" |
| `financial_balance_sheet` | `GET /api/accounting/reports/balance-sheet/` | "Balance sheet snapshot" |
| `general_ledger` | `GET /api/accounting/reports/general-ledger/` | "Entries for account … in March" |

Some aggregations may require thin controlled helpers where list APIs are page-oriented. Helpers remain parameterized and scoped, not free SQL. Endpoint parameter contracts are documented in `docs/03-as-is/api-reference.md` and must be re-checked against the live OpenAPI schema (`/api/schema/`) during implementation.

### 7.3 Trust boundaries

- LLM output is untrusted input to the validators.
- Database credentials are never exposed to the model.
- Company identity always comes from the authentication context.
- Existing backend permission classes remain authoritative for the underlying APIs.
- The new analytics endpoints require the AIUser role; transcript and evaluation endpoints require AIAdmin (Decision D3). These roles already exist in `backend/apps/users/roles.py` but are not enforced on the document RAG API today, which only requires an authenticated user.
- When a cloud model is used (Decision D2), only synthetic data is sent to it; real company data never leaves the local environment.

---

## 8. Evaluation Plan

Evaluation criteria are defined before claiming success. All experimental outcomes are pending until the harness is executed and the results are documented. This section does not invent accuracy percentages, latency figures, or user-study outcomes.

### 8.1 Benchmark design (about 40–60 questions)

Each item records at minimum:

- Natural-language question (and an optional set of paraphrases, in Arabic and English).
- Analytical category (below).
- Domain (dashboard, sales, purchases, inventory, partners, accounting).
- Expected tool(s) or data source(s).
- Expected answer (scalar, set, ranked list, or structured table summary) with tolerance rules.
- Expected visualization class (KPI, bar, line, table, none).
- Difficulty (single-step or multi-step).
- Gold provenance (how the expected answer was independently obtained).

**Category targets** (illustrative mix; exact counts are finalized when the synthetic dataset is frozen):

| Category | Example intent |
| --- | --- |
| Aggregation | Totals, sums, averages, counts over posted documents |
| Filtering | Date ranges; customer, product or warehouse filters; status = posted |
| Grouping | By customer, product, warehouse, branch, period |
| Time-based | Month-over-month, quarter totals, trends over N periods |
| Comparison | A vs B (products, warehouses, periods) |
| Multi-step | Retrieve then compare or rank; combine inventory and sales context |
| Negative / out of scope | Ambiguous questions; requests that require writes; unavailable metrics |

Include a minority of adversarial and refusal items (permission boundaries, write requests, underspecified dates) to measure failure handling. The synthetic database contains a second company, and negative items attempt to read its data, to show that no cross-company leakage occurs (Decision D11).

### 8.2 Avoiding circular evaluation (independent gold validation)

**Problem to avoid:** scoring the system only against expected answers produced by the same agent, the same LLM prompts, or an unchecked call to the same tool wrappers under test would make the evaluation circular.

**Required gold-construction method:**

1. Freeze a versioned synthetic database (seed + generator commit hash).
2. For each benchmark item, derive the expected answer by at least one of:
   - manual calculation from the published synthetic aggregates or exported CSV snapshots; or
   - independent reference queries written separately (for example reviewed ORM or SQL scripts, or direct calls to stable existing report service functions), executed outside the agent loop and cross-checked by a second team member.
3. Store gold answers in a JSON or YAML file that the agent implementation does not write during evaluation.
4. The system under test may call the same underlying ERP services, but gold labels must be authored and verified independently of the NL agent's outputs.
5. Document disagreements and their resolutions; do not silently overwrite gold answers after failed agent runs.

Optional sanity check: spot-compare a sample of gold values against Django admin or spreadsheet pivots on the same synthetic export.

### 8.3 Answer correctness and related metrics (primary)

| Metric | Definition |
| --- | --- |
| Numeric / exact match | Key figures match the gold answer within tolerance ε (for example 0.01 currency units; configurable per field) |
| Soft correctness | Human rubric: correct / partially correct / incorrect / correctly abstained |
| Tool-selection accuracy | Fraction of items where the chosen tool set matches the gold tool set (exact or graded overlap) |
| Parameter quality | Date ranges, IDs and filters match the gold constraints (rubric or structured comparison) |
| Abstention quality | Appropriate refusals on out-of-scope, underspecified or unauthorized items |
| Hallucination rate | Answers that assert numbers not present in the tool JSON or trusted facts |
| End-to-end success | Soft-correct and no hallucination on that item |

**Baselines** (for interpretation, not fabricated scores): (B1) LLM without tools; (B2) keyword → single fixed report; (B3) full tool agent (the proposed system).

### 8.4 Visualization suitability (primary)

Rubric (1–5) on chart-type appropriateness for the question category, axis and label clarity, avoidance of misleading encodings, and adequacy of the table fallback. Report the mean score and the percentage of items scoring 4 or more. Prefer dual rating on a subset with an agreement measure (for example Cohen's κ) when two raters are available.

### 8.5 Latency and failure handling (secondary, required to report)

| Metric | Definition |
| --- | --- |
| End-to-end latency | Wall-clock time from request to final response (p50 / p95) |
| Tool latency | Time spent in validated tool execution |
| LLM latency | Time spent in model calls (intent + explanation), if separable |
| Error rate | Fraction of runs ending in a structured failure vs a crash |
| Timeout and refusal behavior | Whether failures are explicit and free of hallucinated numbers |

Hardware and runtime (CPU or GPU, Ollama or cloud) must be recorded with the results. No absolute latency target is proposed (Decision D12); reporting distributions matters more than an arbitrary service-level claim.

### 8.6 System and UX (optional, secondary)

Small moderated demos (for example with peers and the supervisor): task success and simple Likert items. Not a large user study.

### 8.7 Forecasting metrics (only if the stretch goal is included)

MAE, RMSE, MAPE (or sMAPE); compare with seasonal naïve; document the data span and the train/test split. If the sufficiency check fails, report "not evaluated" with evidence.

### 8.8 Anomaly detection metrics (only if the stretch goal is included)

Precision, recall, F1; ROC-AUC if scores are available; confusion matrix on synthetic injections. Qualitative review of false positives.

### 8.9 Reproducible test procedure

1. Reset and load the frozen synthetic database.
2. Run the evaluation harness in a fixed environment (pinned dependencies).
3. For each item: submit the NL question via the analytics API; capture the tool trace, answer, visualization specification and timings.
4. Score automatically where possible; apply human rubrics where required.
5. Export a results package (raw traces + summary tables).
6. State clearly that results are pending until this procedure has been executed.

---

## 9. Tools and Technologies

| Layer | Planned stack | Notes |
| --- | --- | --- |
| Existing backend | Django 6, DRF, PostgreSQL, SimpleJWT | Preserved; verified in the repository |
| Existing frontend | React 19, TypeScript, Vite, Axios, Zustand | Preserved; no chart library today |
| LLM runtime | Local Ollama (already used by the document RAG) and/or a cloud API | Cloud fallback per Decision D2 |
| Agent pattern | Tool / function calling; ReAct-style traces | Server-side validation mandatory |
| Charts | One of Vega-Lite, Recharts or Chart.js (to be selected) | New dependency; must support right-to-left layouts |
| Evaluation | Pytest (or equivalent) harness + versioned gold JSON | |
| Stretch ML | statsmodels / scikit-learn | Only if P1 / P2 are unlocked |
| Privacy | Access-controlled storage for any real Excel files; access log | Procedure in Section 11 |

---

## 10. Risks, Limitations, and Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| No real dataset, or thin synthetic data | Weak demos and metrics | Early synthetic generator; real Excel optional only |
| Late or dirty Excel data | Schedule slip; confidentiality incidents | Profiling gate; refuse to load without approval |
| Temptation to use unrestricted SQL | Security failure | Architecture ban; code-review checklist |
| Ollama unstable, or no GPU on examiner machines | Demo failure | Deterministic tool path; recorded traces; optional cloud model (Decision D2) |
| Branch-scoping errors in new aggregate helpers | Wrong figures for branch users | Reuse the existing scoping helpers (`scope_queryset_to_user_branch`, `has_company_wide_access`) and tested report services; add authorization tests per tool |
| Over-scoping (forecasting + anomalies + RAG + full BI) | Incomplete MVP | Hard P0 freeze at Week 6; stretch gate at Week 11 |
| Misrepresenting prior ERP work | Academic integrity issue | Contribution matrix in the report and demos |
| LLM hallucinated explanations | Loss of user trust | Bind prose to tool JSON; show provenance |
| Circular evaluation | Invalid claims | Independent gold validation (Section 8.2) |
| Arabic phrasing and mixed-language questions | Lower intent accuracy | Arabic and English paraphrases in the benchmark; report per-language results |

---

## 11. Ethical and Privacy Safeguards

1. **Authorization:** analytics tools inherit ERP permissions; no cross-company leakage by design.
2. **Least privilege:** read-only agent tools; no autonomous posting.
3. **Confidential Excel data:** written permission; minimize personal data; store raw files outside the application repository; retention limit; named people with access only.
4. **Transparency:** the UI shows tool traces and data sources for each answer.
5. **Human oversight:** financial figures are advisory; users should verify them before external decisions.
6. **Prompt injection:** treat chat input (and any uploaded content) as untrusted; never execute SQL strings suggested by the model.
7. **Academic honesty:** document reuse of existing modules; do not present inherited ERP or document RAG features as new.
8. **Data minimization:** log only what evaluation and audit require; avoid unnecessary personal data in prompts.
9. **Cloud models:** if a cloud model is used (Decision D2), it receives synthetic data only.

These safeguards are requirements for the proposed system. Except where the existing ERP already enforces JWT and company permissions on its APIs, they must not be described as already implemented for the conversational analytics path.

---

## 12. Expected Contributions

1. A working conversational analytics MVP on a real ERP codebase with safe tool mediation.
2. An automated visualization layer for ERP analytical results, with suitability evaluation.
3. A versioned evaluation benchmark (about 40–60 items) and harness with independently validated gold answers on synthetic ERP data.
4. A reproducible data profiling and cleaning protocol for synthetic data and future Excel experiments.
5. An evidence-based decision on whether forecasting and anomaly detection are warranted (implemented or rigorously deferred).
6. Design knowledge: practical trade-offs between unrestricted Text-to-SQL and API-tool agents in multi-tenant accounting systems.

---

## 13. Work Plan (14 Weeks) — Team of 4

Week 1 starts on the date agreed in Decision D1.

| Week | Focus | Exit criteria |
| --- | --- | --- |
| 1 | Requirements freeze; contribution matrix; tool catalog draft; ethics and Excel procedure draft | P0 scope agreed with the supervisor |
| 2 | Synthetic data generator v1; gold question skeleton (≥ 20) with an independent calculation plan | Loadable demo company |
| 3 | Tool wrappers for dashboard, inventory and one financial report; authorization tests | Authenticated tool tests pass |
| 4 | Agent loop (validate → execute → answer); refusal paths | End-to-end API demo without visualization |
| 5 | Frontend chat MVP; provenance panel | Usable internal demo |
| 6 | **P0 checkpoint**; chart library integration; chart-type rules | Charts for at least 3 result shapes |
| 7 | Expand tools; gold set → 40–60 items with category coverage; second-person gold check | Coverage map by category and domain |
| 8 | Explanation quality; ambiguity handling; logging and transcripts; harness v1 | Harness runs end to end (scores may still be draft) |
| 9 | Latency measurement; visualization rubric ratings; bug fixing | Metric tables populated from real runs only |
| 10 | Harden authorization; injection and negative tests; documentation; optional Excel profiling if authorized data has arrived | Security checklist signed off |
| 11 | **Stretch gate:** forecasting, or polish the MVP | Written go / no-go decision |
| 12 | Stretch implementation, or deeper evaluation and UX polish | Feature-complete freeze |
| 13 | Full evaluation run; thesis chapters; demo script | Reproducible results package |
| 14 | Buffer, rehearsal, submission | Final demo + proposal fulfillment check |

**Stretch rule:** forecasting and anomaly work start only after the Week 11 go / no-go decision; otherwise the time goes to evaluation depth and UX polish. Stretch items must not displace incomplete P0 work.

---

## 14. Deliverables

- Source code for the analytics agent and the conversational analytics UI (on an agreed branch).
- Tool catalog and architecture document.
- Synthetic dataset, generation scripts and dataset card.
- Evaluation benchmark, harness, and post-experiment results report (pending until executed).
- Privacy and Excel handling procedure.
- Final report (thesis chapters) and presentation demo.
- This proposal, kept under version control at `docs/00-proposal/graduation-proposal.md`.

---

## 15. Decisions Requested from the Supervisor

Already decided by the team: the product name is **Wethaq (وثاق)**, and the AI experience is **Arabic-first and bilingual (Arabic and English)**.

For each remaining decision the team proposes an answer. Unless the supervisor decides otherwise, the project proceeds with the team proposal.

| ID | Decision | Team proposal |
| --- | --- | --- |
| D1 | Start date and defence date | Week 1 starts on the first teaching week after this proposal is approved; the defence date follows the faculty calendar |
| D2 | LLM hosting | Local Ollama for development and all evaluation runs. A cloud API is allowed only as a demo fallback and only with synthetic data. The model and runtime are recorded with every result |
| D3 | Role enforcement for AI features | Yes: AIUser to ask questions; AIAdmin for transcript and evaluation endpoints. Both roles already exist |
| D4 | Code boundary | A new Django app, `analytics_agent`. The existing `ai_assistant` (prior work) stays unchanged, which keeps the contribution boundary clear |
| D5 | Grading emphasis | Evaluation rigor first, then demo quality. No novel ML model is claimed |
| D6 | Trial balance, income statement, balance sheet and payment allocation React pages | Not required for grading; the chat tools cover these reports. Built only if time remains after P0 |
| D7 | Deployment | A reproducible local demo using Docker Compose; a hosted deployment is optional |
| D8 | If real Excel data never arrives | Synthetic-only evaluation is accepted and stated in the report |
| D9 | Formatting and plagiarism | Follow the faculty template once provided; the final report is checked with the faculty's plagiarism tool |
| D10 | Data sufficiency for forecasting | At least 24 monthly (or 104 weekly) points of posted sales, confirmed after profiling |
| D11 | Multi-company isolation in evaluation | Yes: a second synthetic company and negative tests that prove no cross-company leakage |
| D12 | Latency targets | No fixed target; report p50 and p95 latency with hardware and runtime details |

---

## 16. References

- Hyndman, R. J., & Athanasopoulos, G. (2021). *Forecasting: Principles and practice* (3rd ed.). OTexts. https://otexts.com/fpp3/
- Katsogiannis-Meimarakis, G., & Koutrika, G. (2023). A survey on deep learning approaches for text-to-SQL. *The VLDB Journal, 32*(4), 905–936. https://doi.org/10.1007/s00778-022-00776-8
- Lewis, P., Perez, E., Piktus, A., Petroni, F., Karpukhin, V., Goyal, N., Küttler, H., Lewis, M., Yih, W., Rocktäschel, T., Riedel, S., & Kiela, D. (2020). Retrieval-augmented generation for knowledge-intensive NLP tasks. In *Advances in Neural Information Processing Systems, 33*.
- Liu, F. T., Ting, K. M., & Zhou, Z.-H. (2008). Isolation forest. In *2008 Eighth IEEE International Conference on Data Mining* (pp. 413–422). IEEE. https://doi.org/10.1109/ICDM.2008.17
- Liu, X., Shen, S., Li, B., Ma, P., Jiang, R., Zhang, Y., Fan, J., Li, G., Tang, N., & Luo, Y. (2025). A survey of Text-to-SQL in the era of LLMs: Where are we, and where are we going? *IEEE Transactions on Knowledge and Data Engineering*. https://doi.org/10.1109/TKDE.2025.3592032 (also available as arXiv:2408.05109)
- Luo, Y., Tang, N., Li, G., Chai, C., Li, W., & Qin, X. (2021). Synthesizing natural language to visualization (NL2VIS) benchmarks from NL2SQL benchmarks. In *Proceedings of the 2021 International Conference on Management of Data (SIGMOD)* (pp. 1235–1247). ACM. https://doi.org/10.1145/3448016.3457261
- Maddigan, P., & Sušnjak, T. (2023). Chat2VIS: Generating data visualizations via natural language using ChatGPT, Codex and GPT-3 large language models. *IEEE Access, 11*, 45181–45193. https://doi.org/10.1109/ACCESS.2023.3274199
- Narechania, A., Srinivasan, A., & Stasko, J. (2021). NL4DV: A toolkit for generating analytic specifications for data visualization from natural language queries. *IEEE Transactions on Visualization and Computer Graphics, 27*(2), 369–379. https://doi.org/10.1109/TVCG.2020.3030378
- Shen, L., Shen, E., Luo, Y., Yang, X., Hu, X., Zhang, X., Tai, Z., & Wang, J. (2023). Towards natural language interfaces for data visualization: A survey. *IEEE Transactions on Visualization and Computer Graphics, 29*(6), 3121–3144. https://doi.org/10.1109/TVCG.2022.3148007
- Shi, L., Tang, Z., Zhang, N., Zhang, X., & Yang, Z. (2025). A survey on employing large language models for Text-to-SQL tasks. *ACM Computing Surveys, 58*(2), Article 54, 1–37. https://doi.org/10.1145/3737873
- Yao, S., Zhao, J., Yu, D., Du, N., Shafran, I., Narasimhan, K., & Cao, Y. (2023). ReAct: Synergizing reasoning and acting in language models. In *Proceedings of the 11th International Conference on Learning Representations (ICLR 2023)*. https://doi.org/10.48550/arXiv.2210.03629
- Zhang, W., Wang, Y., Song, Y., Wei, V. J., Tian, Y., Qi, Y., Chan, J. H., Wong, R. C.-W., & Yang, H. (2024). Natural language interfaces for tabular data querying and visualization: A survey. *IEEE Transactions on Knowledge and Data Engineering, 36*(11), 6699–6718. https://doi.org/10.1109/TKDE.2024.3400824

---

## Appendix A — Mapping proposal claims to repository evidence

Verified against the repository on 1 December 2026.

| Proposal claim | Evidence in the repository |
| --- | --- |
| DRF + PostgreSQL + React ERP exists | `README.md`; `backend/requirements.txt`; `frontend/package.json` |
| Sales, purchases, inventory and accounting with reports exist | Domain apps under `backend/apps/`; `backend/apps/accounting/api/urls.py` (general ledger, trial balance, income statement, balance sheet) |
| Payment allocation exists | `backend/apps/accounting/services/payment_allocation_service.py`; `tests/test_payment_allocation.py` |
| Document RAG exists; no structured ERP analytics | `backend/apps/ai_assistant/README.md`; `backend/apps/ai_assistant/services/qa_service.py` (Ollama `llama3`) |
| No chart library | `frontend/package.json` (no chart dependency) |
| No real business dataset assumed for experiments | Development database only; no dataset or seed data for analytics in the repository |
| Report APIs are natural tools | Dashboard, inventory report and accounting report endpoints in `docs/03-as-is/api-reference.md` |
| AIUser and AIAdmin roles not enforced on the document API | Defined in `backend/apps/users/roles.py`; `backend/apps/ai_assistant/api/views.py` uses `IsAuthenticated` only |
| Frontend API host is configurable | `frontend/src/lib/api/axios.ts` reads `VITE_API_BASE_URL` (default `http://127.0.0.1:9000/api`) |

## Appendix B — Excel intake checklist (summary)

1. Written permission and purpose limitation.
2. Inventory of sheets and columns; classify personal data.
3. Profile nulls, types, ranges, duplicates, and referential integrity to ERP entities.
4. Mapping document → ERP models (Partner, Product, Invoice, …).
5. Versioned cleaning scripts; raw and clean data kept separate.
6. Load only into an isolated demo database; never commit raw company files to git.
7. Re-run the evaluation after loading; disclose distribution shift compared with the synthetic data.

## Appendix C — Status of experimental results

| Item | Status |
| --- | --- |
| Benchmark question set (40–60) | To be constructed |
| Gold answer validation | To be performed |
| Correctness, visualization and latency metrics | Pending experiments |
| Forecasting and anomaly metrics | Not applicable unless the stretch goals are unlocked |

*End of proposal. No experimental results are claimed in this document; evaluation metrics will be reported after the experiments are conducted.*
