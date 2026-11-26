# Frontend ↔ API Coverage

Derived from `frontend/src` feature API modules and `lib/api/endpoints.ts` (see also `docs/architecture/frontend-architecture.md`).

| Domain | Backend | SPA usage |
| --- | --- | --- |
| Auth login/me | Yes | Wired |
| Users admin | Yes | Placeholder — **not wired** |
| Dashboard summary | Yes | Wired |
| Partners list | Yes | List/search |
| Partners CRUD | Yes | Create/edit via admin |
| Products/warehouses | Yes | List |
| Stock balances/movements | Yes | List |
| Stock post | Yes | Partial / admin |
| Inventory reports | Yes | Wired |
| Sales invoices + post/cancel | Yes | Wired |
| Purchase invoices + post/cancel | Yes | Wired |
| Payments post/cancel | Yes | Wired |
| Payment allocate | Yes | **Missing UI** |
| General ledger | Yes | Wired |
| Trial balance / IS / BS | Yes | Sidebar “قريباً” |
| Journal entry retrieve | Yes | Drill-down |
| AI documents | Yes | Wired |

**Status:** Partial overall for master-data and reporting UI completeness.
