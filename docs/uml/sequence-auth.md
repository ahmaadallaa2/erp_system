# Sequence — Login & Authenticated Request

**Status:** Implemented

```mermaid
sequenceDiagram
  actor U as User
  participant SPA as React SPA
  participant Auth as /api/auth
  participant API as Domain API
  participant DB as PostgreSQL

  U->>SPA: Submit email/password
  SPA->>Auth: POST /login/
  Auth->>DB: Authenticate User
  Auth-->>SPA: access, refresh, user
  SPA->>SPA: Zustand persist tokens

  U->>SPA: Navigate protected page
  SPA->>API: GET/POST with Authorization Bearer
  API->>API: JWTAuthentication + permissions
  API->>DB: Company/branch scoped query
  API-->>SPA: JSON
```
