from datetime import date

from django.conf import settings
from django.utils import timezone


def dashboard_today():
    """Today, or the fixed day of a server that shows a frozen dataset, as for Ask Wethaq."""
    fixed = settings.ANALYTICS_FIXED_TODAY
    return date.fromisoformat(fixed) if fixed else timezone.localdate()
