# System Overview — وثاق | Wethaq ERP

**Status legend:** **Implemented** · **Partial** · **Planned / Not Implemented** · **Unknown / Not Verified**

## 1. What the system is

A **modular Django monolith** (business truth) plus a **React SPA** (operational UI) for multi-company, multi-branch commercial ERP. Brand in UI and README: **وثاق / Wethaq**. Backend landing page title: “Wethaq ERP”. Admin header (Unfold): Arabic “نظام الإدارة المتكامل”.

Evidence: `README.md`, `frontend/src/components/sidebar.tsx`, `apps/core/views.py`, `config/settings.py` `UNFOLD`.

## 2. Architectural style

| Layer | Pattern | Status | Evidence |
| --- | --- | --- | --- |
| Backend | Single Django process; domain apps; service classes for posting | Implemented | `backend/apps/*`, `*/services/*_service.py` |
| API | DRF ViewSets/APIViews, JWT default auth, company scoping | Implemented | `config/settings.py` `REST_FRAMEWORK`, `config/urls.py` |
| Admin | Django Unfold for master data | Implemented | `INSTALLED_APPS`, per-app `admin/` |
| Frontend | Feature folders, Axios, Zustand auth, inline MVP styles | Implemented | `frontend/package.json`, `src/features/*` |
| AI | Isolated document RAG (FAISS + local embeddings + Ollama) | Implemented (isolated) | `apps/ai_assistant/` |
| Messaging / workers | Celery, Redis, Kafka | **Not Implemented** | Absent from `requirements.txt` |
| Containers | Docker / Compose | **Not Implemented** | No Dockerfile in repo |
| CI | GitHub Actions | **Not Implemented** | No `.github/workflows` in checkout |

## 3. Runtime topology (as deployed / local)

```mermaid
flowchart LR
  Browser["React SPA<br/>Vite / React 19"]
  API["Django + DRF<br/>Gunicorn + WhiteNoise"]
  PG[(PostgreSQL)]
  Media["MEDIA_ROOT<br/>files + FAISS indexes"]
  Ollama["Local Ollama<br/>llama3"]
  Emb["sentence-transformers<br/>all-MiniLM-L6-v2"]

  Browser -->|"HTTPS/HTTP JWT Bearer<br/>/api/*"| API
  API --> PG
  API --> Media
  API -.->|"ask only"| Ollama
  API -.->|"process embeddings"| Emb
```

- **PostgreSQL** via `psycopg2-binary` (`DATABASES` in `config/settings.py`).
- **Ollama** required only for `ask`; upload/process use local embeddings + FAISS on disk.
- Railway: `backend/railway.toml` — migrate + collectstatic, then Gunicorn; health `GET /health/`.

## 4. Domain apps (backend)

| App | Responsibility | Status |
| --- | --- | --- |
| `core` | Company, Branch, Sequence, AuditLog, Attachment, FiscalYear, SystemSetting, dashboard | Implemented (fiscal year not enforced on post) |
| `users` | Custom User, JWT, roles, user admin API | Implemented (React users page placeholder) |
| `partners` | Customers / suppliers | Implemented API; React mostly list |
| `inventory` | Units, products, warehouses, stock tx/movements/balances, reports | Implemented; stock UI posting partial |
| `sales` | Sales invoices + post/cancel | Implemented |
| `purchases` | Purchase invoices + post/cancel | Implemented |
| `accounting` | CoA, journals, payments, allocation, financial reports | Implemented; TB/IS/BS UI missing |
| `ai_assistant` | Document RAG | Implemented; no ERP-data tools |

## 5. Cross-cutting principles (from code)

1. **Company tenancy:** almost all business rows FK to `Company`; APIs filter by `request.user.company`.
2. **Branch awareness:** documents carry `branch`; helpers `scope_queryset_to_user_branch` / `HasBranchAccess` — **Partial** historically on some surfaces.
3. **Document lifecycle:** `draft` → `posted` → `cancelled` for sales, purchases, stock, payments.
4. **Double-entry:** posting creates balanced `JournalEntry` / `JournalItem` via `AccountingService`.
5. **Soft delete + audit:** `SoftDeleteModel` / `BaseModel` + `AuditLog` on most business entities.
6. **Sequences:** human-readable codes (`Sequence` model) for invoices, vouchers, etc.

## 6. Explicit non-features (verified absent)

Manufacturing, HR, CRM, projects, multi-currency engine, VAT on invoices, cash/POS sales at invoice time, Celery queues, cloud LLM SDKs, managed vector DB, frontend charting library.

## 7. Confidence

Inventory of apps, mounts, and major services is **high** (code + tests). Live production data volume and Railway replica topology are **Not Verified** in this environment.
