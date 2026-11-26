# Use Cases (from implemented surfaces)

| Actor | Use case | Backend | Frontend | Status |
| --- | --- | --- | --- | --- |
| Any company member | Login / refresh / me | Yes | Yes | Implemented |
| Company/system admin | Manage users | Yes | Placeholder page | Partial |
| Ops user | View dashboard KPIs | Yes | Yes | Implemented |
| Ops user | List partners | Yes | List only | Partial |
| Ops user | CRUD partners | Yes | No create/edit UI | Partial |
| Ops user | List products/warehouses | Yes | List | Partial |
| Ops user | Stock tx create/post | Yes | List mostly | Partial |
| Sales role | Create/post/cancel sales invoice | Yes | Yes | Implemented |
| Purchase role | Create/post/cancel purchase invoice | Yes | Yes | Implemented |
| Accountant | Payments post/cancel | Yes | Yes | Implemented |
| Accountant | Allocate payment | Yes | No | Partial |
| Accountant | GL / TB / IS / BS | Yes | GL only | Partial |
| Company member | AI document Q&A | Yes | Yes | Implemented |
| Admin user | Master data via Unfold | Yes | N/A | Implemented |

Actors map loosely to Django groups in `users/roles.py`, not separate IAM products.
