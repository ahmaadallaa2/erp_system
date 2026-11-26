"""JSON helpers for packaging tool results."""

from __future__ import annotations

import json
import uuid
from datetime import date, datetime
from decimal import Decimal


def json_safe(value):
    """Recursively convert ORM/report values into JSON-serializable forms."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    return str(value)


def dumps_facts(value) -> str:
    return json.dumps(json_safe(value), ensure_ascii=False, indent=2)
