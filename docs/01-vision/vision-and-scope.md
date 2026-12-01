# Wethaq (وثاق) — Vision & Scope

| | |
| --- | --- |
| Document | DOC-01 Vision & Scope |
| Version | 0.2 (draft) |
| Date | 2026-12-01 |
| Owner | Ahmed Abdeldayem |
| Status | Draft, pending team and supervisor review |

## 1. Problem Statement

Small and medium trading companies in Saudi Arabia buy, stock and sell goods every day, but most of them run on spreadsheets, disconnected tools or traditional ERPs. Traditional ERPs record transactions well, but they leave the owner with the same question every morning: *what is happening in my business, and what should I do next?* Getting that answer requires an accountant or a data analyst to pull reports, which small companies usually cannot afford.

Large ERPs such as SAP are too expensive and too complex for this segment. Local SME tools cover bookkeeping and e-invoicing compliance, but none of them treats AI as the core of the product.

The idea came from a real need in our family's trading company in Saudi Arabia, which needed one system to run the whole business.

## 2. Vision

**Wethaq is an AI-native ERP for trading companies: a system that runs the business and also understands it.**

Long term, Wethaq aims to grow into a full ERP platform for the region. It starts with one segment, trading SMEs in Saudi Arabia, and does that segment better than anyone, because the owner can talk to the business, see what is coming, and get analysis without hiring an analyst.

Vision statement:

> For owners and managers of small and medium trading companies in Saudi Arabia, who need to run and understand their business without a dedicated analyst, Wethaq is an Arabic-first, AI-native ERP that manages buying, stock, selling and accounting, and turns that data into answers, forecasts and insights. Unlike traditional ERPs that only record transactions, Wethaq tells the manager what is happening and what is likely to happen next.

## 3. Target Market

| | |
| --- | --- |
| Market | Saudi Arabia |
| Segment | Small and medium trading companies (buy, stock, sell) |
| Company size | Small to medium; one or a few branches and warehouses |
| Delivery | Online SaaS: web application plus mobile application |
| Pilot customer | Our family's trading company in Saudi Arabia |

The pilot customer is the first real user. It provides real workflows to validate against, real historical data for the AI layer, and real feedback.

## 4. Users

| Persona | Main needs | Main platform |
| --- | --- | --- |
| **Owner / General Manager** | Know the state of the business at any time, ask questions, see forecasts, approve key actions | Mobile + web |
| **Sales** | Create customer invoices quickly, check stock and prices, follow customer balances | Web |
| **Purchasing** | Record supplier invoices with landed costs, know what to reorder and when | Web |
| **Accountant** | Correct journals, payments and allocation, financial reports, VAT and ZATCA compliance | Web |
| **Warehouse Keeper** | Receive, issue and transfer stock, know balances per warehouse | Web |
| **Company Admin** | Manage users, roles, branches and settings | Web |

## 5. Product Pillars

### 5.1 ERP Core (the foundation)

Runs the full trading cycle and produces the clean, trusted data the AI layer depends on:

- Partners (customers and suppliers)
- Inventory: products, warehouses, stock movements, weighted average cost
- Purchasing, including landed costs (shipping, clearance)
- Sales invoicing
- Payments and allocation to invoices
- Double-entry accounting and financial reports
- Saudi compliance: 15% VAT and ZATCA e-invoicing
- Multi-branch users, roles and permissions

### 5.2 AI Layer (the differentiator)

In priority order:

1. **AI Assistant (Conversational Analytics).** The manager asks questions in Arabic or English ("What were my top 5 products by profit last month?") and gets an answer grounded in the company's live ERP data, with tables and charts when useful. Read-only: the assistant never changes ERP records.
2. **Forecasting.** Sales and demand forecasts per product, expected stock-out dates and reorder suggestions, and later cash-flow outlook.
3. **Auto Insights & Dashboards.** Dashboards and written insights that the system generates on its own: trends, anomalies, slow-moving stock, overdue receivables. This is the "data analyst" role.

### 5.3 Platforms

- **Web application:** all daily operations for every persona.
- **Mobile application:** the manager's app — key indicators, the AI assistant, forecasts, alerts and quick approvals. It does not duplicate full ERP data entry.

## 6. Scope

Two scopes exist and must not be confused:

- **Graduation release** — what the team delivers for the graduation project. It is defined **only** by the proposal: [`docs/00-proposal/graduation-proposal.md`](../00-proposal/graduation-proposal.md). In short: the AI Assistant (conversational analytics over ERP data) with automatic visualization, a synthetic dataset, and an evaluation benchmark. Forecasting and anomaly detection are stretch goals behind a Week 11 gate.
- **Product roadmap** — everything else in this vision, delivered after the graduation release.

If this document and the proposal disagree about graduation scope, the proposal wins.

### Product roadmap (after the graduation release)

| Order | Item |
| --- | --- |
| 1 | Forecasting (if not delivered as a graduation stretch goal) and auto insights |
| 2 | Saudi compliance: 15% VAT and ZATCA e-invoicing (Phase 1 content and QR code, then Phase 2 integration) |
| 3 | Mobile manager app: indicators, assistant, forecasts, alerts, quick approvals |
| 4 | Consistent branch scoping, remaining frontend screens, Hijri dates, cash-flow forecast |
| 5 | Production SaaS hosting in line with PDPL, onboarding and billing |

Not planned: manufacturing, HR and payroll, CRM, point of sale, multi-currency.

## 7. Success Criteria

| Area | Criterion |
| --- | --- |
| ERP correctness | Every posted document produces a balanced journal; the trial balance is always balanced; automated tests cover the posting and cancellation workflows |
| Pilot validation | The pilot company runs a real trading cycle on Wethaq and its users confirm the workflows fit their work |
| AI Assistant | Measured on the proposal's 40–60 question benchmark (Section 8 of the proposal) and never returns data from another company |
| Forecasting (stretch / roadmap) | Beats a naive baseline (for example last-period or moving average) on the pilot company's historical data, measured with MAPE or similar |
| Compliance (product roadmap) | Invoices contain all ZATCA-required fields and a valid QR code |

## 8. Constraints and Assumptions

- Team of four students; the AI layer is the core of the academic evaluation.
- Saudi regulations apply: ZATCA e-invoicing, VAT, and the Personal Data Protection Law (PDPL), which affects where data is hosted.
- The existing code (tag `v0-prototype`) is a working backend prototype with a partial web frontend. It is the starting point, not a constraint; the gap analysis (DOC-05) decides what is kept, fixed or rebuilt.
- Forecasting assumes the pilot company can provide historical sales and purchase data.

## 9. Key Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Scope too large for four students | Nothing finished well | Graduation scope fixed by the proposal; everything else is roadmap |
| Not enough historical data | Weak forecasting | Collect pilot data early; synthetic data only for testing, clearly labelled |
| Assistant gives wrong numbers | Loss of trust | Answers computed from the database, not invented by the model; read-only access; company isolation; benchmark tests |
| ZATCA complexity | Pilot cannot legally issue invoices from Wethaq | Planned in the product roadmap, not the graduation release |
| Mobile app doubles the effort | Delays | Mobile limited to the manager's AI and dashboard features |
| Hosting and PDPL | Compliance problems | Decide hosting region in DOC-04 and record it as an ADR |

## 10. Open Questions

1. When is the graduation defence, and what are the intermediate deadlines? (also open in the proposal)
2. What historical data does the pilot company have, in what format, and covering how long?
3. How many users, branches and warehouses does the pilot company have?
4. Will the AI assistant use a local model (current prototype uses Ollama llama3) or a hosted model API? To be decided in DOC-04 and recorded as an ADR.
5. Mobile technology (React Native, Flutter or another option)? To be decided in DOC-04.
6. Which competitors to benchmark in detail (for example Qoyod, Daftra, Wafeq, Odoo, Zoho)? To be verified in a short market review.
