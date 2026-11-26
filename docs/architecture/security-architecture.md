# Security Architecture

Secrets are referenced by **environment variable names only**. No values appear in this documentation.

## Authentication

| Mechanism | Detail | Status |
| --- | --- | --- |
| API auth | SimpleJWT access + refresh; email as username | Implemented |
| Access lifetime | 60 minutes (`SIMPLE_JWT` in settings) | Implemented |
| Refresh lifetime | 7 days | Implemented |
| SPA storage | Zustand persist (tokens + user) | Implemented |
| Admin | Django session auth at `/admin/` | Implemented |
| Inactivity | Frontend 30-minute auto-logout hook | Implemented (does not read `SystemSetting.session_timeout_minutes`) |

Public API surfaces: `POST /api/auth/login/`, `POST /api/auth/refresh/` (`@login_not_required` + auth throttle). Health and landing are public. Schema/Swagger/ReDoc: public when `DEBUG=True`; staff-only otherwise; removable via `API_DOCS_ENABLED=False`.

## Authorization

1. **Default DRF:** `IsAuthenticated`.
2. **Company:** `IsCompanyMember` — user must have `company_id`; objects must match company.
3. **Branch:** `HasBranchAccess` + `scope_queryset_to_user_branch` — company-wide roles (`CompanyAdmin`, `AccountingManager`, `Auditor`) and admin user types skip branch filter.
4. **Actions:** `HasERPActionPermission` subclasses for post/cancel/allocate/reports (`users/roles.py` `ROLE_ACTIONS`).
5. **Users admin:** `CanManageUsers` — system admin or company admin with scoped rules.
6. **AI:** Document API uses `IsAuthenticated` + `IsCompanyMember` only. Groups `AIUser` / `AIAdmin` exist for admin/model ACL but are **not** wired as DRF permission classes on `DocumentViewSet` (**Partial**).

## Tenancy model

```mermaid
flowchart TD
  Company --> Branch
  Company --> User
  Branch --> User
  Company --> Partner & Product & Warehouse & Invoice & Payment & Document
  Branch --> Warehouse & Invoice & Payment
```

## Production hardening (`DEBUG=False`)

Required env var **names** (from `settings.py` / `.env.example`):

`SECRET_KEY`, `ALLOWED_HOSTS`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST` (and typically `DB_PORT`), plus CORS/CSRF/HSTS-related names as configured.

Additional names used: `APP_ENV`, `DEBUG`, `CORS_ALLOWED_ORIGINS`, `CORS_ALLOW_CREDENTIALS`, `CORS_ALLOW_ALL_ORIGINS`, `CSRF_TRUSTED_ORIGINS`, `SECURE_SSL_REDIRECT`, `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, `SECURE_HSTS_SECONDS`, `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD`, `USE_X_FORWARDED_PROTO`, `X_FRAME_OPTIONS`, `SECURE_CONTENT_TYPE_NOSNIFF`, `AUTH_THROTTLE_RATE`, `NUM_PROXIES`, `API_DOCS_ENABLED`, `AI_DOCUMENT_MAX_UPLOAD_MB`, `LOG_LEVEL`, `SKIP_DOTENV`.

Behaviors when `DEBUG=False`: weak/missing `SECRET_KEY` rejected; `CORS_ALLOW_ALL_ORIGINS` forbidden; SSL redirect default on (health exempt); HSTS defaults; proxy SSL header optional via `USE_X_FORWARDED_PROTO`.

## Threat notes (architecture-level)

| Risk | Notes |
| --- | --- |
| Hardcoded SPA API host fallback | `127.0.0.1:9000` breaks non-local unless `VITE_API_BASE_URL` set |
| Sync AI processing | Embedding/FAISS on web worker — timeout/OOM under load |
| FAISS on local disk | Multi-replica divergence if multiple app instances share no volume |
| Media in DEBUG | Static serving of uploads when `DEBUG=True` |
| LLM misuse (proposed analytics) | Future tools must stay read-only and company-scoped — see `docs/ai/` |

## Audit

`BaseModel.save` writes `AuditLog` CREATE/UPDATE via `ThreadLocalMiddleware` current user. Soft delete records `deleted_by` / `deleted_at`.
