# Wethaq ERP — Diagram Index

Student-friendly catalog of **code-derived** diagrams for the graduation system-design package.  
Sources live in [`source/`](./source/); rendered files in [`exported/`](./exported/) (SVG + PNG).  
Re-export: `MMDC=/path/to/mmdc ./docs/diagrams/export.sh` (requires Chrome + PlantUML + rsvg-convert).

**Legend:** **Implemented** · **Partial** · **NOT IMPLEMENTED** (proposed only)

| Faculty need | Diagram | Status | Purpose |
| --- | --- | --- | --- |
| Context | [system-context](./exported/system-context.svg) ([png](./exported/system-context.png) · [src](./source/system-context.mmd)) | Implemented | SPA, Django API, PostgreSQL, MEDIA/FAISS, Ollama at a glance |
| Architecture | [component-architecture](./exported/component-architecture.svg) ([png](./exported/component-architecture.png) · [src](./source/component-architecture.mmd)) | Implemented | Presentation → API apps → services → data stores |
| Deployment | [deployment](./exported/deployment.svg) ([png](./exported/deployment.png) · [src](./source/deployment.mmd)) | Implemented (Railway) | Gunicorn deploy path from `railway.toml`; Docker/CI absent |
| ERD | [erd-overview](./exported/erd-overview.svg) ([png](./exported/erd-overview.png) · [src](./source/erd-overview.mmd)) | Implemented | Company-scoped entity relationships from Django models |
| Class (core) | [class-core](./exported/class-core.svg) ([png](./exported/class-core.png) · [src](./source/class-core.mmd)) | Implemented | Core/users/partners/AI document classes |
| Class (commercial) | [class-commercial](./exported/class-commercial.svg) ([png](./exported/class-commercial.png) · [src](./source/class-commercial.mmd)) | Implemented | Inventory, invoices, journals, payments |
| Use case | [use-cases](./exported/use-cases.svg) ([png](./exported/use-cases.png) · [src](./source/use-cases.mmd)) | Mixed | Actors vs wired API/SPA surfaces (Partial called out) |
| Sequence — auth | [auth-sequence](./exported/auth-sequence.svg) ([png](./exported/auth-sequence.png) · [src](./source/auth-sequence.mmd)) | Implemented | JWT login + Bearer request |
| Sequence — sales post | [sales-post-sequence](./exported/sales-post-sequence.svg) ([png](./exported/sales-post-sequence.png) · [src](./source/sales-post-sequence.mmd)) | Implemented | `SalesService.post_invoice` stock + journal |
| Sequence — allocate | [payment-allocate-sequence](./exported/payment-allocate-sequence.svg) ([png](./exported/payment-allocate-sequence.png) · [src](./source/payment-allocate-sequence.mmd)) | Partial UI | Payment GFK allocation API |
| Sequence — AI ask | [ai-ask-sequence](./exported/ai-ask-sequence.svg) ([png](./exported/ai-ask-sequence.png) · [src](./source/ai-ask-sequence.mmd)) | Implemented | Document process + FAISS + Ollama ask |
| Activity | [activity-sales-post](./exported/activity-sales-post.svg) ([png](./exported/activity-sales-post.png) · [src](./source/activity-sales-post.mmd)) | Implemented | Decision flow for posting a sales invoice |
| State — documents | [state-document-lifecycle](./exported/state-document-lifecycle.svg) ([png](./exported/state-document-lifecycle.png) · [src](./source/state-document-lifecycle.mmd)) · [PlantUML](./exported/document-lifecycle.svg) ([png](./exported/document-lifecycle.png) · [src](./source/document-lifecycle.puml)) | Implemented | draft → posted → cancelled |
| State — AI doc | [state-ai-document](./exported/state-ai-document.svg) ([png](./exported/state-ai-document.png) · [src](./source/state-ai-document.mmd)) | Implemented | uploaded → processing → ready/failed |
| DFD context | [dfd-context](./exported/dfd-context.svg) ([png](./exported/dfd-context.png) · [src](./source/dfd-context.mmd)) | Implemented | External entities vs ERP process + datastores |
| DFD level-1 | [dfd-level1](./exported/dfd-level1.svg) ([png](./exported/dfd-level1.png) · [src](./source/dfd-level1.mmd)) | Implemented | Auth, ops, payments, GL, RAG processes |
| Data flow | [request-lifecycle](./exported/request-lifecycle.svg) ([png](./exported/request-lifecycle.png) · [src](./source/request-lifecycle.mmd)) | Implemented | Middleware → JWT → permissions → services |
| Posting effects | [posting-side-effects](./exported/posting-side-effects.svg) ([png](./exported/posting-side-effects.png) · [src](./source/posting-side-effects.mmd)) | Mostly Implemented | Stock/journal side-effects on post/cancel |
| Auth / tenancy | [tenancy-auth](./exported/tenancy-auth.svg) ([png](./exported/tenancy-auth.png) · [src](./source/tenancy-auth.mmd)) | Implemented | Company/branch graph + permission layers |
| AI / RAG | [ai-rag-flow](./exported/ai-rag-flow.svg) ([png](./exported/ai-rag-flow.png) · [src](./source/ai-rag-flow.mmd)) | Implemented | Isolated document RAG (not ERP SQL tools) |
| Proposed AI | [proposed-analytics-NOT-IMPLEMENTED](./exported/proposed-analytics-NOT-IMPLEMENTED.svg) ([png](./exported/proposed-analytics-NOT-IMPLEMENTED.png) · [src](./source/proposed-analytics-NOT-IMPLEMENTED.mmd)) | **NOT IMPLEMENTED** | Future read-only conversational analytics |

Narrative companions (same content, prose): `docs/architecture/`, `docs/uml/`, `docs/database/`, `docs/data_flow/`, `docs/ai/`, master report `docs/SYSTEM_DESIGN_REPORT.md`.

## Coverage checklist

| Need | Covered? |
| --- | --- |
| Context | Yes |
| Architecture | Yes |
| ERD | Yes |
| Use case | Yes |
| Sequence | Yes (auth, sales, allocate, AI) |
| Activity | Yes (sales post) |
| State | Yes (business docs + AI document) |
| DFD | Yes (context + level-1) |
| AI / RAG | Yes (+ proposed labeled NOT IMPLEMENTED) |
| Auth | Yes (sequence + tenancy) |
| Deployment | Yes |
