# OpenAPI / Spectacular

| Item | Value |
| --- | --- |
| Package | `drf-spectacular` 0.27.2 |
| Schema | `GET /api/schema/` |
| Swagger UI | `GET /api/docs/` |
| ReDoc | `GET /api/redoc/` |
| Toggle | `API_DOCS_ENABLED` (default True) |
| DEBUG | Views wrapped `@login_not_required` |
| Production | Staff-only via Spectacular serve permissions |

This docs package is complementary narrative; prefer schema for exact request/response shapes when the server is running.
