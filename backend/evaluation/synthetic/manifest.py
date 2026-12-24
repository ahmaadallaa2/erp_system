"""manifest.json (spec §14.2): identity of a generated dataset."""

import json
import platform
from datetime import datetime, timezone as dt_timezone
from pathlib import Path

import django
from django.db import connection

from .config import CURRENCY, TIMEZONE, RunConfig

SCHEMA_VERSION = "1.0"
MANIFEST = "manifest.json"


def _postgres_version() -> str:
    version = connection.pg_version  # e.g. 160004
    return f"{version // 10000}.{version % 100}"


def build_manifest(config: RunConfig, *, generator_commit: str, plan_sha256: str, snapshots: dict, fingerprint: str) -> dict:
    p = config.profile
    return {
        "dataset_id": config.dataset_id,
        "schema_version": SCHEMA_VERSION,
        "seed": config.seed,
        "profile": p.name,
        "generator_commit": generator_commit,
        "fixed_today": config.fixed_today.isoformat(),
        "timezone": TIMEZONE,
        "currency": CURRENCY,
        "window": {
            "preopen_start": p.preopen_start.isoformat(),
            "sales_start": p.sales_start.isoformat(),
            "end": config.fixed_today.isoformat(),
        },
        "versions": {
            "python": platform.python_version(),
            "django": django.get_version(),
            "postgres": _postgres_version(),
        },
        "plan_sha256": plan_sha256,
        "fingerprint_sha256": fingerprint,
        "snapshots": {name: {"sha256": s["sha256"], "rows": len(s["rows"])} for name, s in snapshots.items()},
        "files": [],
        "generated_at": datetime.now(dt_timezone.utc).replace(microsecond=0).isoformat(),
    }


def write_manifest(directory: Path, manifest: dict) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / MANIFEST
    path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path


def read_manifest(directory: Path) -> dict:
    return json.loads((directory / MANIFEST).read_text(encoding="utf-8"))
