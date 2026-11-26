# Class Diagram — Inventory / Sales / Purchases / Accounting

```mermaid
classDiagram
  class Product {
    +str product_type
    +Decimal average_cost
    +Decimal sale_price
  }
  class Warehouse {
    +str warehouse_type
  }
  class StockTransaction {
    +str transaction_type
    +str status
  }
  class StockMovement {
    +Decimal quantity
    +Decimal unit_cost
  }
  class StockBalance {
    +Decimal quantity
    +Decimal reserved_quantity
  }
  class SalesInvoice {
    +str status
    +Decimal total_amount
    +str payment_status
  }
  class SalesInvoiceItem {
    +Decimal quantity
    +Decimal unit_price
  }
  class PurchaseInvoice {
    +str status
    +Decimal shipping_cost
  }
  class PurchaseInvoiceItem
  class Account {
    +str code
    +str account_type
  }
  class Journal
  class JournalEntry {
    +str status
  }
  class JournalItem {
    +Decimal debit
    +Decimal credit
  }
  class Payment {
    +str payment_type
    +str status
  }
  class PaymentAllocation {
    +GFK invoice
    +Decimal amount
  }

  Product --> Warehouse : via balances
  StockTransaction "1" --> "*" StockMovement
  StockBalance --> Product
  StockBalance --> Warehouse
  SalesInvoice "1" --> "*" SalesInvoiceItem
  SalesInvoiceItem --> Product
  SalesInvoice --> Warehouse
  PurchaseInvoice "1" --> "*" PurchaseInvoiceItem
  JournalEntry "1" --> "*" JournalItem
  JournalEntry --> Journal
  JournalItem --> Account
  Payment --> Account
  Payment "1" --> "*" PaymentAllocation
  SalesInvoice --> JournalEntry : OneToOne optional
  PurchaseInvoice --> JournalEntry
  Payment --> JournalEntry
```

Notes from code:
- `PaymentAllocation.invoice` is a **GenericForeignKey** to sales or purchase invoice.
- `reserved_quantity` exists on `StockBalance` but no service writes it (**Partial** / unused).
- Product `income_account` / `expense_account` exist; posting uses fixed CoA codes (**Partial**).
