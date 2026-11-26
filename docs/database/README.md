# Database Documentation

| Document | Purpose |
| --- | --- |
| [django-models-inventory.md](./django-models-inventory.md) | Full field-level inventory (source-verified) |
| [erd-overview.md](./erd-overview.md) | Mermaid ERD overview |
| [relationships.md](./relationships.md) | FK / O2O / GFK catalog |
| [chart-of-accounts.md](./chart-of-accounts.md) | Seeded standard CoA codes |
| [indexing-and-constraints.md](./indexing-and-constraints.md) | Constraints observed in models |

**Concrete models:** 28 (+ 2 abstract bases).  
**Engine:** PostgreSQL (`psycopg2-binary`).  
**PKs:** UUID on `BaseModel` descendants; `DocumentChunk`, `AuditLog`, `Sequence` differ (see inventory).
