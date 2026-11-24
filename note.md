# Local Setup Note (SQLite Database Toggle)

## Why This Change Was Made
- Running Django database commands initially failed with:
  `psycopg2.OperationalError: connection to server at "localhost" (::1), port 5432 failed: FATAL: password authentication failed for user "postgres"`
- A local PostgreSQL database was not set up on this machine, while `backend/db.sqlite3` was already present with the migrated schema and none of the apps in `backend/apps/` use PostgreSQL-only features (`django.contrib.postgres`, `ArrayField`, `SearchVector`, etc.).
- To run the project locally without breaking PostgreSQL for teammates or production (`DEBUG=False`), an opt-in `USE_SQLITE` flag was added so SQLite is only used when both `USE_SQLITE=True` and `DEBUG=True`.

---

## What Changed

### 1. `backend/config/settings.py`

**Previously:**
`DATABASES` was hardcoded to always use PostgreSQL:
```python
LOCAL_DB_DEFAULTS = {
    "DB_NAME": "erp_db",
    "DB_USER": "postgres",
    "DB_PASSWORD": "",
    "DB_HOST": "localhost",
}
if not DEBUG:
    missing_db_vars = [name for name in LOCAL_DB_DEFAULTS if not os.getenv(name)]
    if missing_db_vars:
        raise RuntimeError(
            "Database environment variables are required when DEBUG=False: "
            + ", ".join(missing_db_vars)
        )

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.getenv("DB_NAME", LOCAL_DB_DEFAULTS["DB_NAME"]),
        "USER": os.getenv("DB_USER", LOCAL_DB_DEFAULTS["DB_USER"]),
        "PASSWORD": os.getenv("DB_PASSWORD", LOCAL_DB_DEFAULTS["DB_PASSWORD"]),
        "HOST": os.getenv("DB_HOST", LOCAL_DB_DEFAULTS["DB_HOST"]),
        "PORT": os.getenv("DB_PORT", "5432"),
    }
}
```

**Now:**
Added `USE_SQLITE = env_bool("USE_SQLITE", default=False)`. When `USE_SQLITE and DEBUG` are both `True`, `DATABASES["default"]` points to `django.db.backends.sqlite3` (`BASE_DIR / "db.sqlite3"`). Otherwise, it falls back to the exact same PostgreSQL configuration as before.

### 2. `backend/.env` (gitignored, local only)

**Previously:**
Only had the PostgreSQL `DB_*` variables (`DB_NAME=erp_db`, `DB_USER=postgres`, `DB_PASSWORD="testtest"`, `DB_HOST=localhost`, `DB_PORT=5432`).

**Now:**
Added:
```env
# Local development without PostgreSQL (only takes effect when DEBUG=True).
USE_SQLITE=True
```

---

## How to Switch Back to PostgreSQL Later
1. Set `USE_SQLITE=False` (or remove that line) in `backend/.env`.
2. Update `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, and `DB_PORT` in `backend/.env` to match your PostgreSQL instance.
3. Run `python manage.py migrate`.
