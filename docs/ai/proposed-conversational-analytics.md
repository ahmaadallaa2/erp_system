# Proposed: ERP Conversational Analytics

**Status: NOT IMPLEMENTED**

Aligned with graduation proposal (store `docs/graduation-project-proposal.md`) — design intent only.

## Goal

Natural-language questions answered from **authorized, company-scoped ERP data** via **read-only tools** wrapping existing dashboard/report/list APIs — **not** unrestricted Text-to-SQL.

## Proposed pipeline (future)

```mermaid
flowchart LR
  Q[NL question] --> Intent[LLM intent + params]
  Intent --> Val[Server-side validation]
  Val --> Tools[Read-only tools]
  Tools --> APIs[Existing report APIs]
  APIs --> Pack[Numeric package]
  Pack --> Viz[Auto chart/table/KPI]
  Pack --> Explain[LLM explanation grounded in tool output]
```

## Non-goals

- Autonomous posting/mutation
- Claiming document RAG as graduation novelty
- Full Power BI replacement
- Mandatory forecasting (stretch)

## Prerequisite surfaces already Implemented

Dashboard summary; inventory reports; GL/TB/IS/BS; invoice and payment list/retrieve.
