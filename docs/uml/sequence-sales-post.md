# Sequence — Post Sales Invoice

**Status:** Implemented (`SalesService.post_invoice`)

```mermaid
sequenceDiagram
  participant API as SalesInvoiceViewSet
  participant S as SalesService
  participant Stock as StockService
  participant Acct as AccountingService
  participant DB as PostgreSQL

  API->>API: CanPostSalesInvoice
  API->>S: post_invoice(invoice, user)
  S->>S: Validate draft, items, total > 0
  alt has non-service stock items
    S->>DB: Create StockTransaction OUT
    S->>Stock: create_movement + post_transaction
    Stock->>DB: Update StockBalance, average_cost
  end
  S->>Acct: create_sales_invoice_entry
  Acct->>DB: Balanced JournalEntry + Items
  S->>DB: invoice.status=posted, link JE
```

Cancel path (Implemented): reverse stock if needed, reverse journal, `PaymentAllocationService.release_for_invoice`, status `cancelled`.
