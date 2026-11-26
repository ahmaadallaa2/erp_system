# Auth & Permissions

## JWT

| Endpoint | Auth |
| --- | --- |
| `POST /api/auth/login/` | Public + `auth` throttle |
| `POST /api/auth/refresh/` | Public + `auth` throttle |
| `GET /api/auth/me/` | Authenticated |
| `GET /api/auth/context/` | Authenticated |
| `/api/auth/users/` | `CanManageUsers` |

Default: `JWTAuthentication` + `IsAuthenticated`.

## ERP action permissions

| Permission class | Action key | Roles (from `ROLE_ACTIONS`) |
| --- | --- | --- |
| CanPostSalesInvoice | sales.invoice.post | CompanyAdmin, SalesManager |
| CanCancelSalesInvoice | sales.invoice.cancel | CompanyAdmin, SalesManager, AccountingManager |
| CanPostPurchaseInvoice | purchases.invoice.post | CompanyAdmin, PurchaseManager |
| CanCancelPurchaseInvoice | purchases.invoice.cancel | CompanyAdmin, PurchaseManager, AccountingManager |
| CanPostPayment | accounting.payment.post | CompanyAdmin, Accountant, AccountingManager |
| CanCancelPayment | accounting.payment.cancel | CompanyAdmin, AccountingManager |
| CanAllocatePayment | accounting.payment.allocate | CompanyAdmin, Accountant, AccountingManager |
| CanPostStockTransaction | inventory.stock_transaction.post | CompanyAdmin, InventoryManager |
| CanViewAccountingReports | accounting.reports.view | CompanyAdmin, Accountant, AccountingManager, Auditor |

Superuser / elevated user types also pass via helpers in `roles.py`.

## Notable exceptions

- `UnitViewSet`: `IsAuthenticated` only (no `IsCompanyMember`) — units are global SoftDelete entities without company FK.
- AI documents: company member only; `AIUser`/`AIAdmin` unused at API layer.
