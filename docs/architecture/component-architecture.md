# Component Architecture

## Backend components

```mermaid
flowchart TB
  subgraph Config["config/"]
    Settings["settings.py"]
    Urls["urls.py"]
    WSGI["wsgi.py / asgi.py"]
  end

  subgraph Apps["apps/"]
    Core["core"]
    Users["users"]
    Partners["partners"]
    Inv["inventory"]
    Sales["sales"]
    Purch["purchases"]
    Acct["accounting"]
    AI["ai_assistant"]
  end

  subgraph Cross["Shared services pattern"]
    Svc["*/services/*_service.py"]
    Perm["users.api.permissions"]
    Roles["users.roles"]
    MW["core.middleware.ThreadLocalMiddleware"]
  end

  Urls --> Core & Users & Partners & Inv & Sales & Purch & Acct & AI
  Sales --> Svc
  Purch --> Svc
  Inv --> Svc
  Acct --> Svc
  AI --> Svc
  Users --> Roles & Perm
  MW --> Core
```

### Service ownership (Implemented)

| Component | Key classes | Responsibility |
| --- | --- | --- |
| Sales | `SalesService` | Post/cancel invoice; stock OUT; AR journal; release allocations on cancel |
| Purchases | `PurchaseService` | Post/cancel; stock IN; AP journal; cost allocation of shipping/clearance into unit cost |
| Inventory | `StockService` | Create movements; post IN/OUT/TRANSFER; weighted average cost; balance updates |
| Accounting | `AccountingService`, `PaymentService`, `PaymentAllocationService`, report services | Journals, payments, allocate GFK, GL/TB/IS/BS |
| Users | `UserAdminService` | Create/update/deactivate users, role sync |
| AI | Extraction, Chunking, Embedding, FaissStore, QA, DocumentProcessing | RAG pipeline |

## Frontend components

| Area | Path | Role |
| --- | --- | --- |
| Shell | `src/app/`, `components/` | Layout, ProtectedRoute, sidebar, navbar |
| Auth store | `app/store/auth-store.ts` | Zustand + persist JWT |
| API client | `lib/api/axios.ts`, `endpoints.ts` | Bearer header; base URL from `VITE_API_BASE_URL` or `http://127.0.0.1:9000/api` |
| Features | `src/features/*` | One folder per operational screen |

See [frontend-architecture.md](./frontend-architecture.md) for route ↔ API matrix.

## External / runtime dependencies

| Dependency | Used for | Status |
| --- | --- | --- |
| PostgreSQL | Primary datastore | Implemented |
| Ollama (`llama3`) | Document Q&A | Implemented when local server available |
| HuggingFace sentence-transformers | Embeddings | Implemented (download on first use) |
| FAISS IndexFlatIP | Per-document vector index on disk | Implemented |
| Railway | Host backend | Implemented hooks in `railway.toml` |

## Proposed AI graduation components (NOT IMPLEMENTED)

Documented under [../ai/](../ai/). Do not treat as present in the running system:

- Conversational analytics tool layer over report APIs
- Auto-visualization in SPA
- Forecasting / anomaly detection (stretch)
