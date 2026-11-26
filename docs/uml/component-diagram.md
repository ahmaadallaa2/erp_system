# Component Diagram

```mermaid
flowchart TB
  subgraph Presentation
    SPA["React SPA<br/>features + Zustand"]
    Admin["Unfold Admin"]
    Landing["Landing HTML"]
  end

  subgraph API["Django REST API"]
    AuthAPI["users.api"]
    CoreAPI["core.api dashboard"]
    PartAPI["partners.api"]
    InvAPI["inventory.api"]
    SalesAPI["sales.api"]
    PurchAPI["purchases.api"]
    AcctAPI["accounting.api"]
    AIAPI["ai_assistant.api"]
  end

  subgraph Domain
    SalesSvc["SalesService"]
    PurchSvc["PurchaseService"]
    StockSvc["StockService"]
    PaySvc["PaymentService"]
    AllocSvc["PaymentAllocationService"]
    AcctSvc["AccountingService"]
    AIPipe["DocumentProcessing + QA"]
  end

  subgraph Data
    PG[(PostgreSQL)]
    FS["MEDIA_ROOT / FAISS"]
  end

  SPA --> AuthAPI & CoreAPI & PartAPI & InvAPI & SalesAPI & PurchAPI & AcctAPI & AIAPI
  Admin --> Domain
  SalesAPI --> SalesSvc --> StockSvc & AcctSvc
  PurchAPI --> PurchSvc --> StockSvc & AcctSvc
  InvAPI --> StockSvc
  AcctAPI --> PaySvc & AllocSvc & AcctSvc
  AIAPI --> AIPipe
  Domain --> PG
  AIPipe --> PG & FS
```
