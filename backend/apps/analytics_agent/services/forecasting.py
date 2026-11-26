"""
Sales forecasting stretch stub.

Week-11 gate (proposal §6.5 / §5.1 P1):
- Only unlock when ANALYTICS_FORECASTING_ENABLED=True AND posted monthly
  sales history meets ANALYTICS_FORECAST_MIN_MONTHS (default 12; prefer 24+).
- Method: seasonal-naïve when ≥12 months exist, else simple mean of history.
- NOT production-ready. Do not claim accuracy or ship as a graded forecast
  deliverable until the Week-11 gate is explicitly passed.
"""

from __future__ import annotations

from collections import defaultdict
from decimal import Decimal

from django.conf import settings
from django.db.models import Sum
from django.db.models.functions import TruncMonth

from apps.sales.models.sales_invoice import SalesInvoice
from apps.users.roles import scope_queryset_to_user_branch


class ForecastNotAvailable(Exception):
    """Raised when forecasting is disabled or data is insufficient."""

    def __init__(self, reason: str, *, code: str = "forecast_unavailable"):
        super().__init__(reason)
        self.reason = reason
        self.code = code


def forecasting_enabled() -> bool:
    return bool(getattr(settings, "ANALYTICS_FORECASTING_ENABLED", False))


def min_months_required() -> int:
    return int(getattr(settings, "ANALYTICS_FORECAST_MIN_MONTHS", 12))


def monthly_posted_sales(user) -> list[dict]:
    qs = SalesInvoice.objects.filter(
        company=user.company,
        status="posted",
        is_deleted=False,
    )
    qs = scope_queryset_to_user_branch(qs, user, "branch_id")
    rows = (
        qs.annotate(month=TruncMonth("date"))
        .values("month")
        .annotate(total=Sum("total_amount"))
        .order_by("month")
    )
    return [
        {
            "month": row["month"].date().isoformat() if row["month"] else None,
            "total": row["total"] or Decimal("0.00"),
        }
        for row in rows
        if row["month"] is not None
    ]


def check_data_sufficiency(history: list[dict]) -> tuple[bool, str]:
    required = min_months_required()
    n = len(history)
    if n < required:
        return (
            False,
            (
                f"Posted monthly sales history has {n} point(s); "
                f"need at least {required} for the Week-11 forecasting gate "
                f"(prefer 24+). Forecasting remains a stretch stub."
            ),
        )
    return True, f"{n} monthly points meet the minimum of {required}."


def baseline_forecast(history: list[dict], horizon_months: int = 3) -> dict:
    """
    Seasonal-naïve: forecast month m as the value from 12 months earlier
    when available; otherwise use the arithmetic mean of history.
    """
    if not history:
        raise ForecastNotAvailable("No posted monthly sales history.")

    totals = [Decimal(str(row["total"])) for row in history]
    mean = sum(totals) / Decimal(len(totals))

    method = "seasonal_naive" if len(history) >= 12 else "historical_mean"
    forecasts = []
    last_month = history[-1]["month"]
    year, month = int(last_month[:4]), int(last_month[5:7])

    by_month_index = defaultdict(list)
    for row in history:
        m = int(row["month"][5:7])
        by_month_index[m].append(Decimal(str(row["total"])))

    for step in range(1, horizon_months + 1):
        month += 1
        if month > 12:
            month = 1
            year += 1
        target = f"{year:04d}-{month:02d}-01"
        if method == "seasonal_naive" and by_month_index[month]:
            value = by_month_index[month][-1]
        else:
            value = mean
        forecasts.append({"month": target, "forecast_total": value, "method": method})

    return {
        "status": "stub",
        "production_ready": False,
        "week_11_gate": (
            "Unlocked only when ANALYTICS_FORECASTING_ENABLED and "
            f"≥{min_months_required()} monthly posted sales points. "
            "This baseline is for experimentation, not graded production claims."
        ),
        "method": method,
        "history": history,
        "forecasts": forecasts,
        "history_months": len(history),
    }


def run_sales_forecast(user, *, horizon_months: int = 3) -> dict:
    if not forecasting_enabled():
        raise ForecastNotAvailable(
            "Sales forecasting is disabled (ANALYTICS_FORECASTING_ENABLED=False). "
            "Week-11 gate: enable only after data-sufficiency review.",
            code="feature_disabled",
        )

    history = monthly_posted_sales(user)
    ok, message = check_data_sufficiency(history)
    if not ok:
        raise ForecastNotAvailable(message, code="insufficient_data")

    result = baseline_forecast(history, horizon_months=horizon_months)
    result["sufficiency"] = message
    return result
