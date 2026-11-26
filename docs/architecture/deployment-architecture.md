# Deployment Architecture

## Implemented path (Railway)

Evidence: `backend/railway.toml`, `config/wsgi.py`, WhiteNoise middleware, `GET /health/`.

```mermaid
flowchart LR
  Client --> Railway["Railway service"]
  Railway --> Gunicorn["gunicorn config.wsgi"]
  Gunicorn --> Django
  Django --> PG[(PostgreSQL)]
  Django --> Disk["Persistent volume?<br/>MEDIA / FAISS — Not Verified"]
  Pre["preDeploy: migrate + collectstatic"] --> Railway
```

| Step | Command / behavior |
| --- | --- |
| Pre-deploy | `python manage.py migrate && python manage.py collectstatic --noinput` |
| Start | `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` |
| Health | `healthcheckPath = "/health/"` → `{"status":"ok"}` |
| Static | WhiteNoise |

Frontend deploy target is **Unknown / Not Verified** in this repo (no frontend Railway config). SPA expects API base URL via `VITE_API_BASE_URL`.

## Local development (from README)

- Backend: Django runserver / Gunicorn against local PostgreSQL; `.env` from `.env.example`.
- Frontend: `vite` (default port 5173); CORS defaults allow `http://localhost:5173` when `DEBUG=True`.
- AI ask: local Ollama with `llama3`.

## Not implemented

- Docker / docker-compose
- Celery / Redis workers
- Horizontal AI index sharing strategy
- CI/CD workflows under `.github/`

## Environment variable names

See [security-architecture.md](./security-architecture.md). Never commit secret values.
