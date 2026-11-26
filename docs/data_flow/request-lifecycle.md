# Request Lifecycle

```mermaid
flowchart TD
  A[HTTP request] --> B[Security / WhiteNoise / CORS]
  B --> C[Session / Common / CSRF]
  C --> D[AuthenticationMiddleware]
  D --> E[ThreadLocalMiddleware]
  E --> F[URL → ViewSet/APIView]
  F --> G[JWTAuthentication]
  G --> H[Permission classes]
  H --> I{Mutating business action?}
  I -->|yes| J[Service @transaction.atomic]
  I -->|no| K[Serializer + queryset]
  J --> L[(PostgreSQL)]
  K --> L
  J --> M[Optional FAISS/Ollama]
```

Evidence: `config/settings.py` `MIDDLEWARE`, DRF defaults, service `@transaction.atomic` decorators.
