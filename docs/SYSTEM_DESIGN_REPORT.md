# SYSTEM DESIGN REPORT — وثاق | Wethaq ERP

| Field | Value |
| --- | --- |
| Document type | Reverse-engineered system design package |
| Repository | `erp_system` (Django + React) |
| Method | Source-code inspection only |
| Application code modified | **None** |
| Secrets | Env var **names** only |
| Companion assessment (hint) | Project store `docs/erp-repository-assessment.md` — verified against code |

---

## 1. Executive summary

Wethaq ERP is a **modular Django monolith** with a **React SPA**. The backend owns multi-company tenancy, JWT APIs, draft→post→cancel document workflows, inventory effects, double-entry journals, payment allocation, financial report APIs, Unfold admin, and an **isolated document RAG** assistant (FAISS + local embeddings + optional Ollama). The frontend covers the wired operational flows (dashboard, invoices, payments, GL, inventory lists/reports, AI page) and leaves several backend capabilities as **Partial** UI (users admin, payment allocate, TB/IS/BS, master-data CRUD).

**AI graduation ideas** (conversational analytics over report APIs, auto-visualization, optional forecasting) are **NOT IMPLEMENTED**; only document RAG exists today.

---

## 2. Architecture summary

- **Style:** Modular monolith + SPA; service-layer posting; no Celery/Redis/Docker/CI in repo.
- **Runtime:** PostgreSQL; Gunicorn + WhiteNoise; Railway preDeploy migrate/collectstatic; local Ollama for ask.
- **Tenancy:** `Company` / `Branch` FKs; role-based company-wide vs branch scope.
- **Security:** SimpleJWT; DRF permissions; production env hardening when `DEBUG=False`.

Details: [architecture/](./architecture/).

---

## 3. Domain model summary

| App | Concrete models |
| --- | --- |
| core | Company, Branch, FiscalYear, Attachment, AuditLog, Sequence, SystemSetting |
| users | User |
| partners | Partner |
| inventory | Category, Unit, Product, Warehouse, StockTransaction, StockMovement, StockBalance |
| sales | SalesInvoice, SalesInvoiceItem |
| purchases | PurchaseInvoice, PurchaseInvoiceItem |
| accounting | Account, Journal, JournalEntry, JournalItem, Payment, PaymentAllocation |
| ai_assistant | Document, DocumentChunk |

**Totals:** 28 concrete models + 2 abstract bases (`BaseModel`, `SoftDeleteModel`).

Full inventory: [database/django-models-inventory.md](./database/django-models-inventory.md).  
ERD: [database/erd-overview.md](./database/erd-overview.md).  
Relationships: [database/relationships.md](./database/relationships.md) (~52 business FK/O2O/GFK edges catalogued).

---

## 4. API summary

Mounts under `/api/` for core, auth, partners, inventory, sales, purchases, accounting, ai-assistant; plus `/health/`, `/admin/`, optional Spectacular docs.

**Endpoint rows (method×path):** ~87 API rows across domains (see inventory count table) + infrastructure routes.

Inventory: [api/endpoint-inventory.md](./api/endpoint-inventory.md).

---

## 5. Key workflows

| Workflow | Status |
| --- | --- |
| Auth JWT | Implemented |
| Sales/purchase post & cancel | Implemented |
| Stock post IN/OUT/TRANSFER | Implemented (no cancel service) |
| Payment post/cancel/allocate | Implemented (allocate UI missing) |
| Financial reports GL/TB/IS/BS | Implemented API |
| Document RAG process/ask | Implemented |
| Fiscal year enforcement | Not Implemented |
| VAT on invoices | Not Implemented |
| Conversational ERP analytics | **NOT IMPLEMENTED** (proposed) |

Details: [data_flow/](./data_flow/), [uml/](./uml/).

---

## 6. Frontend summary

React 19 + Vite + TypeScript + React Router 7 + Axios + Zustand. Brand **وثاق**. Routes cover dashboard through AI; users page placeholder; TB/IS/BS marked قريباً.

[architecture/frontend-architecture.md](./architecture/frontend-architecture.md).

---

## 7. AI summary

| Capability | Status |
| --- | --- |
| Document RAG | Implemented (prior work) |
| ERP tool-calling analytics | NOT IMPLEMENTED |
| Auto visualization library | NOT IMPLEMENTED |
| Forecasting / anomalies | NOT IMPLEMENTED |

[ai/](./ai/).

---

## 8. Diagrams

Editable sources: [diagrams/source/](./diagrams/source/). Embedded Mermaid throughout architecture/uml/database/data_flow/ai. PlantUML: document lifecycle.

---

## 9. Gaps & risks (verified)

1. SPA API base URL must be configured for non-local deploys (`VITE_API_BASE_URL`).
2. Sync AI processing + disk FAISS — multi-instance and timeout risk.
3. AI role groups unused at API layer.
4. Partial UI for allocate, users admin, TB/IS/BS, master-data CRUD, stock posting.
5. Product GL account fields unused by posting; commission not ledgered.
6. No Docker/CI in checkout.
7. Dashboard AR/AP formulas are operational KPIs, not full aging subledgers.

---

## 10. Verification checklist

- [x] Architecture docs created under `docs/architecture/`
- [x] UML / sequence / state / use-case docs under `docs/uml/`
- [x] Database inventory + ERD + relationships under `docs/database/`
- [x] Data-flow / workflow docs under `docs/data_flow/`
- [x] API inventory under `docs/api/`
- [x] AI existing + proposed under `docs/ai/`
- [x] Diagram sources under `docs/diagrams/source/`
- [x] This master report `docs/SYSTEM_DESIGN_REPORT.md`
- [x] No application code changes
- [x] No secret values documented
- [x] Proposed AI clearly labeled NOT IMPLEMENTED
- [x] Assessment used as hint only; code re-checked (e.g. users API exists; payment allocation exists; brand is Wethaq)

---

## 11. Coverage counts

| Metric | Count |
| --- | --- |
| Backend Django apps (project) | **8** (`core`, `users`, `partners`, `inventory`, `sales`, `purchases`, `accounting`, `ai_assistant`) |
| Concrete models | **28** |
| Abstract bases | **2** |
| Business relationship edges (catalog) | **52** |
| API endpoint rows (method×path, domain inventory) | **~87** |
| Mermaid/PlantUML source files in `diagrams/source/` | **22** |
| Exported SVG diagrams | **22** |
| Exported PNG diagrams | **22** |
| Markdown files under `docs/` | **42+** (includes diagram index) |
| Major workflows documented | **10+** (auth, sales post/cancel, purchase post/cancel, stock post, payment post/cancel/allocate, reports, RAG process/ask, dashboard) |
| Proposed AI components documented | **4** (analytics pipeline, tool catalog, forecasting, guardrails) — all NOT IMPLEMENTED |

---

## 12. Document tree

```text
docs/
  README.md
  SYSTEM_DESIGN_REPORT.md
  architecture/
  uml/
  database/
  data_flow/
  api/
  ai/
  diagrams/
    source/
    exported/
```

---

*End of system design report. Generated for academic / engineering reverse-engineering deliverable.*
