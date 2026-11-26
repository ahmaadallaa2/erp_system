# Conversational Analytics Agent (graduation P0)

**New work** for Wethaq ERP graduation: tool-mediated NL analytics over
**structured ERP data**. This is distinct from `apps.ai_assistant` document RAG
(prior work — do not claim as a new contribution).

## Safety model

1. No unrestricted LLM SQL.
2. Allowlisted read-only tools only (`tools/catalog.py`).
3. Server-side parameter validation; `company_id` / `branch` come from JWT.
4. Existing permission classes remain authoritative (e.g. accounting reports).
5. Explanations are grounded only in tool JSON; refuse when tools cannot answer.
6. Local Ollama is optional — structured fallback when Ollama is down.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/analytics/tools/` | Tool catalog |
| POST | `/api/analytics/ask/` | `{ "question": "..." }` → KPIs/chart/table + explanation |

## Sales forecasting (stretch / Week-11 gate)

`sales_forecast` is a **thin baseline stub**. It stays unavailable unless:

- `ANALYTICS_FORECASTING_ENABLED=True`
- Posted monthly sales history ≥ `ANALYTICS_FORECAST_MIN_MONTHS` (default 12; prefer 24+)

Do **not** claim production-ready forecasting until the Week-11 gate is passed.

## Synthetic demo + gold Q&A (WQ-9 start)

```bash
python manage.py seed_analytics_demo
```

Gold fixture starter (partial): `evals/gold_qa.json`.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ANALYTICS_FORECASTING_ENABLED` | `False` | Unlock forecast stub |
| `ANALYTICS_FORECAST_MIN_MONTHS` | `12` | Data-sufficiency gate |
| `ANALYTICS_USE_OLLAMA_EXPLANATION` | `True` | Try Ollama for narrative |
| `ANALYTICS_USE_OLLAMA_INTENT` | `False` | Optional LLM intent router |
| `ANALYTICS_OLLAMA_MODEL` | `llama3` | Local model name |
