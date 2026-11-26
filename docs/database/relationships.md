# Relationship Catalog

Counted from `ForeignKey`, `OneToOneField`, and `GenericForeignKey` declarations under `backend/apps/*/models/` (excluding abstract `created_by` / `updated_by` / `deleted_by` on bases, which apply to many concrete tables).

## Tenancy & org

| From | To | Type | Notes |
| --- | --- | --- | --- |
| Branch | Company | FK | |
| User | Company, Branch | FK | nullable branch |
| FiscalYear | Company | FK | |
| Partner | Company, User(responsible) | FK | |
| Category | Company, Category(parent) | FK | self |
| Product | Company, Category, Unit, Account×2 | FK | income/expense optional |
| Warehouse | Company, Branch, User(keeper) | FK | |
| Account | Company, Account(parent) | FK | self |
| Journal | Company, Account(default) | FK | |
| Document | Company, User(uploaded_by) | FK | |
| DocumentChunk | Document, Company | FK | |

## Inventory movements

| From | To | Type |
| --- | --- | --- |
| StockTransaction | Company, Warehouse×2, JournalEntry | FK / O2O |
| StockMovement | StockTransaction, Product | FK |
| StockBalance | Company, Product, Warehouse | FK |

## Commercial documents

| From | To | Type |
| --- | --- | --- |
| SalesInvoice | Company, Branch, Partner(customer), Warehouse, JournalEntry, User×2 | FK / O2O |
| SalesInvoiceItem | SalesInvoice, Product | FK |
| PurchaseInvoice | Company, Branch, Partner(supplier), Warehouse, JournalEntry, User×2 | FK / O2O |
| PurchaseInvoiceItem | PurchaseInvoice, Product | FK |
| Payment | Company, Branch, Partner, Account, JournalEntry, User×2 | FK / O2O |
| PaymentAllocation | Payment + GFK invoice | FK + GFK |
| JournalEntry | Company, Journal | FK |
| JournalItem | JournalEntry, Account, Partner | FK |

## Cross-cutting GFK

| Model | GFK target |
| --- | --- |
| Attachment | any content object |
| AuditLog | any content object |
| PaymentAllocation | SalesInvoice or PurchaseInvoice (by content type) |

## Counts (approximate)

| Category | Count |
| --- | --- |
| Concrete models | 28 |
| Explicit FK/O2O/GFK field declarations in model modules (incl. audit/soft-delete on bases) | ~70+ field declarations |
| Domain relationship edges listed above (business-meaningful) | **52** (org 18 + inventory 8 + commercial 26) |

No `ManyToManyField` and no `unique_together` under `apps/*/models/` (verified by inventory extract).
