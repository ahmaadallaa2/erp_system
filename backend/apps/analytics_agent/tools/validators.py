"""Server-side parameter validation for analytics tools."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.users.roles import has_company_wide_access, has_erp_action_permission

from .catalog import TOOL_CATALOG, get_tool_meta


def _parse_date(value, field_name):
    if value is None or value == "":
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, str):
        try:
            return date.fromisoformat(value[:10])
        except ValueError as exc:
            raise ValidationError({field_name: "Invalid date; use YYYY-MM-DD."}) from exc
    raise ValidationError({field_name: "Invalid date type."})


def _parse_uuid(value, field_name):
    if value is None or value == "":
        return None
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError) as exc:
        raise ValidationError({field_name: "Invalid UUID."}) from exc


def _parse_bool(value, field_name):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"1", "true", "yes", "on"}:
            return True
        if lowered in {"0", "false", "no", "off"}:
            return False
    raise ValidationError({field_name: "Expected a boolean."})


def _parse_int(value, field_name, *, minimum=None, maximum=None, default=None):
    if value is None or value == "":
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise ValidationError({field_name: "Expected an integer."}) from exc
    if minimum is not None and parsed < minimum:
        raise ValidationError({field_name: f"Must be >= {minimum}."})
    if maximum is not None and parsed > maximum:
        raise ValidationError({field_name: f"Must be <= {maximum}."})
    return parsed


def resolve_report_branch(user):
    """Mirror accounting report_views.report_branch."""
    if has_company_wide_access(user):
        return None
    if not user.branch_id:
        raise PermissionDenied(
            "A branch must be assigned to view branch-scoped analytics."
        )
    return user.branch


def validate_tool_call(user, tool_name: str, params: dict | None) -> dict:
    """
    Validate an untrusted tool proposal.

    Returns cleaned params. Company/branch always come from the JWT user,
    never from LLM-supplied parameters.
    """
    if not user or not user.is_authenticated or not user.company_id:
        raise PermissionDenied("Authenticated company membership is required.")

    meta = get_tool_meta(tool_name)
    if meta is None:
        raise ValidationError(
            {
                "tool": (
                    f"Unknown tool '{tool_name}'. "
                    f"Allowed: {', '.join(sorted(TOOL_CATALOG))}."
                )
            }
        )

    raw = dict(params or {})
    if any(key in raw for key in ("company_id", "company", "branch_id", "branch")):
        raise ValidationError(
            {
                "params": (
                    "company_id/branch_id cannot be supplied by the client or LLM; "
                    "scope is taken from the authenticated user."
                )
            }
        )

    if meta.get("requires_accounting_permission"):
        if not has_erp_action_permission(user, "accounting.reports.view"):
            raise PermissionDenied(
                "You do not have permission to view accounting reports."
            )

    cleaned = {}
    schema_props = meta["parameters"].get("properties", {})

    for key in raw:
        if key not in schema_props:
            raise ValidationError({"params": f"Unexpected parameter '{key}'."})

    for key, prop in schema_props.items():
        value = raw.get(key)
        prop_type = prop.get("type")
        prop_format = prop.get("format")
        enum = prop.get("enum")

        if prop_type == "string" and prop_format == "date":
            cleaned[key] = _parse_date(value, key)
        elif prop_type == "string" and prop_format == "uuid":
            cleaned[key] = _parse_uuid(value, key)
        elif prop_type == "boolean":
            cleaned[key] = _parse_bool(value, key)
        elif prop_type == "integer":
            cleaned[key] = _parse_int(
                value,
                key,
                minimum=prop.get("minimum"),
                maximum=prop.get("maximum"),
                default=prop.get("default"),
            )
        elif prop_type == "string":
            if value is None or value == "":
                cleaned[key] = None
            else:
                cleaned[key] = str(value)
                if enum and cleaned[key] not in enum:
                    raise ValidationError({key: f"Must be one of {enum}."})
        else:
            cleaned[key] = value

    start_date = cleaned.get("start_date")
    end_date = cleaned.get("end_date")
    if start_date and end_date and start_date > end_date:
        raise ValidationError(
            {"end_date": "End date must be greater than or equal to start date."}
        )

    # Drop Nones so executors can use **kwargs cleanly where optional.
    return {k: v for k, v in cleaned.items() if v is not None}


def decimal_default(obj):
    if isinstance(obj, Decimal):
        return str(obj)
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    if isinstance(obj, uuid.UUID):
        return str(obj)
    raise TypeError(f"Object of type {type(obj)!r} is not JSON serializable")
