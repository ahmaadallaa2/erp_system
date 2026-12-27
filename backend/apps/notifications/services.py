"""Telling people that something waits for them, or was decided (ADR-0017)."""

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from apps.users.models import User
from apps.users.roles import COMPANY_WIDE_ROLES, ROLE_ACTIONS

from .models import Notification

Kind = Notification.Kind
KEPT = timedelta(days=90)


def people_who_may(company, action, branch_id=None):
    """
    The active users of the company with this permission. With a branch: only those who work in it, or in all of them.
    A user always has the group of each role (UserAdminService), so the groups tell it.
    """
    people = User.objects.filter(company=company, is_active=True)
    able = people.filter(groups__name__in=ROLE_ACTIONS[action])
    if branch_id is not None:
        everywhere = people.filter(Q(groups__name__in=COMPANY_WIDE_ROLES) | Q(user_type="company_admin"))
        able = able.filter(Q(branch_id=branch_id) | Q(pk__in=everywhere.values("pk")))
    return able.distinct()


def tell(people, kind, record, *, actor=None, detail=""):
    """One message for each person, but not for the one who did it."""
    now = timezone.now()
    ids = {person.pk for person in people if person is not None and person.is_active}
    if actor is not None:
        ids.discard(actor.pk)
    # The last message about the same record is the one that counts: a payroll that was sent twice waits once.
    Notification.objects.filter(user__in=ids, kind=kind, record_id=record.pk, read_at=None).delete()
    Notification.objects.bulk_create(
        Notification(user_id=pk, kind=kind, actor=actor, record_id=record.pk, number=record.number, detail=str(detail)[:300])
        for pk in ids
    )
    Notification.objects.filter(user__in=ids, created_at__lt=now - KEPT).delete()


def settled(record, *kinds):
    """The decision was taken, so nobody has to be reminded of it."""
    Notification.objects.filter(record_id=record.pk, kind__in=kinds, read_at=None).update(read_at=timezone.now())


def forget(record):
    """The record is about to be deleted: a message that opens nothing helps nobody."""
    Notification.objects.filter(record_id=record.pk).delete()
