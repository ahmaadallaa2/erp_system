"""
What has to be looked at once a day: batches that expire, and later cheques and documents that are due.

There is no scheduler on the servers of our clients that we may count on. So the first request of the day that asks for
notifications does it, and `manage.py daily_checks` does the same for a server that has one.
"""

import logging

from django.db import IntegrityError, transaction
from django.utils.module_loading import import_string

from apps.core.services.clock import dashboard_today

from .models import DailyCheck

logger = logging.getLogger(__name__)

# Each is called with the company and the day. A step that was told about is not told about again: that is its own work.
STEPS = ["apps.inventory.services.lots.tell_what_expires"]


def run(company, today=None) -> bool:
    """Does the steps of the day, once. A step that fails is logged and stops neither the others nor the request."""
    today = today or dashboard_today()
    if not _claim(company, today):
        return False
    for step in STEPS:
        try:
            with transaction.atomic():
                import_string(step)(company, today)
        except Exception:
            logger.exception("A daily step failed: %s", step)
    return True


def _claim(company, today) -> bool:
    if DailyCheck.objects.filter(company=company, day__gte=today).exists():
        return False
    try:
        with transaction.atomic():
            row, made = DailyCheck.objects.get_or_create(company=company, defaults={"day": today})
    except IntegrityError:
        return False
    return made or bool(DailyCheck.objects.filter(company=company, day__lt=today).update(day=today))
