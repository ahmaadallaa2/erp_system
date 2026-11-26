# Sequence — Payment Allocation

**Status:** Implemented in API + services; **Partial** in React (no allocate UX)

```mermaid
sequenceDiagram
  participant Client
  participant API as PaymentViewSet.allocate
  participant S as PaymentAllocationService
  participant DB as PostgreSQL

  Client->>API: POST /payments/{id}/allocate/<br/>invoice_id, invoice_type, amount
  API->>API: CanAllocatePayment
  API->>S: allocate(...)
  S->>S: Validate payment posted, amounts
  S->>DB: Create PaymentAllocation GFK
  S->>DB: Update invoice amount_paid / payment_status
  API-->>Client: allocation payload
```
