# ERD Overview

```mermaid
erDiagram
  COMPANY ||--o{ BRANCH : has
  COMPANY ||--o{ USER : employs
  BRANCH ||--o{ USER : locates
  COMPANY ||--o{ PARTNER : owns
  COMPANY ||--o{ PRODUCT : owns
  COMPANY ||--o{ WAREHOUSE : owns
  BRANCH ||--o{ WAREHOUSE : has
  PRODUCT ||--o{ STOCK_BALANCE : stocked_as
  WAREHOUSE ||--o{ STOCK_BALANCE : holds
  STOCK_TRANSACTION ||--o{ STOCK_MOVEMENT : lines
  COMPANY ||--o{ SALES_INVOICE : owns
  SALES_INVOICE ||--o{ SALES_INVOICE_ITEM : lines
  COMPANY ||--o{ PURCHASE_INVOICE : owns
  PURCHASE_INVOICE ||--o{ PURCHASE_INVOICE_ITEM : lines
  COMPANY ||--o{ ACCOUNT : chart
  JOURNAL ||--o{ JOURNAL_ENTRY : contains
  JOURNAL_ENTRY ||--o{ JOURNAL_ITEM : lines
  COMPANY ||--o{ PAYMENT : owns
  PAYMENT ||--o{ PAYMENT_ALLOCATION : allocates
  COMPANY ||--o{ DOCUMENT : uploads
  DOCUMENT ||--o{ DOCUMENT_CHUNK : chunks
  SALES_INVOICE ||--o| JOURNAL_ENTRY : posts_to
  PURCHASE_INVOICE ||--o| JOURNAL_ENTRY : posts_to
  PAYMENT ||--o| JOURNAL_ENTRY : posts_to
```

Detailed attributes: [django-models-inventory.md](./django-models-inventory.md).
