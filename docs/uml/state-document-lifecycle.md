# State Diagram — Business Documents

Applies to `SalesInvoice`, `PurchaseInvoice`, `Payment`, `StockTransaction` (stock has no cancel service — cancel N/A).

```mermaid
stateDiagram-v2
  [*] --> draft: create
  draft --> posted: post_* service
  posted --> cancelled: cancel_* service
  draft --> [*]: delete draft (API)
  cancelled --> [*]

  note right of posted
    Side effects: stock + journal
    (varies by document type)
  end note
```

### AI Document statuses (`Document.Status`)

```mermaid
stateDiagram-v2
  [*] --> uploaded
  uploaded --> processing: process()
  processing --> ready: success
  processing --> failed: exception
  note right of failed
    @transaction.atomic may roll back
    FAILED persistence — see workflows doc
  end note
```
