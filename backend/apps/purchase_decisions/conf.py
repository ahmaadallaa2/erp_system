from datetime import date
from zoneinfo import ZoneInfo

from django.conf import settings
from django.utils import timezone


def today() -> date:
    """The business day. A server with frozen data has one fixed day, the same for Ask Wethaq and for decisions."""
    if settings.ANALYTICS_FIXED_TODAY:
        return date.fromisoformat(settings.ANALYTICS_FIXED_TODAY)
    return timezone.now().astimezone(ZoneInfo(settings.ANALYTICS_DEFAULT_TIMEZONE)).date()
