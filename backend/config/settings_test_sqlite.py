"""Local/CI helper settings: run tests without PostgreSQL.

Usage:
  DEBUG=True SKIP_DOTENV=True python manage.py test apps.analytics_agent \\
    --settings=config.settings_test_sqlite
"""

import os

os.environ.setdefault("DEBUG", "True")
os.environ.setdefault("SKIP_DOTENV", "True")

from config.settings import *  # noqa: E402,F403

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
    }
}

# Avoid optional Ollama during unit tests unless a test opts in.
ANALYTICS_USE_OLLAMA_EXPLANATION = False
ANALYTICS_USE_OLLAMA_INTENT = False
ANALYTICS_FORECASTING_ENABLED = False
