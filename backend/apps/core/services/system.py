"""What the people who run the system set, and no company sets for itself. Rules and reasons: ADR-0019."""

from django.db import transaction

from apps.core.models import AuditLog, Branch, Sequence, SystemSetting
from apps.core.models.base import log_change

CURRENCIES = ("SAR", "EGP", "AED", "USD")
"""Currencies with two decimals: every amount of the system has two."""

# kind: (start of the key, prefix, digits), as the model of each document asks for its numbers.
NUMBERED = {
    "sales": ("sinv_branch", "SINV-", 5),
    "purchases": ("pinv_branch", "PINV-", 5),
    "receipts": ("receipt_branch", "REC-", 5),
    "payouts": ("payment_branch", "PAY-", 5),
}
HIGHEST = 99_999_999


def currency() -> str:
    """The currency of every amount. Read without SystemSetting.get_settings(), which inserts a missing row."""
    saved = SystemSetting.objects.values_list("default_currency", flat=True).first()
    return saved or SystemSetting._meta.get_field("default_currency").default


def set_currency(code) -> None:
    row = SystemSetting.objects.first() or SystemSetting()
    row.default_currency = code
    row.save()


def _text(prefix, padding, value) -> str:
    return f"{prefix}{str(value).zfill(padding)}"


def numbers_of(company) -> list[dict]:
    """The next number of each document in each branch, also of one that has no document yet."""
    branches = list(Branch.objects.filter(company=company, is_deleted=False).order_by("code"))
    used = {
        row.key: row
        for row in Sequence.objects.filter(
            key__in=[f"{start}_{branch.pk}" for branch in branches for start, _, _ in NUMBERED.values()]
        )
    }
    rows = []
    for branch in branches:
        for kind, (start, prefix, padding) in NUMBERED.items():
            row = used.get(f"{start}_{branch.pk}") or Sequence(prefix=prefix, padding=padding, current_value=0)
            following = row.current_value + 1
            rows.append(
                {
                    "branch": branch.pk,
                    "branch_name": branch.name,
                    "kind": kind,
                    "next": following,
                    "text": _text(row.prefix, row.padding, following),
                }
            )
    return rows


@transaction.atomic
def set_next_number(branch, kind, number) -> None:
    """
    The next document of this kind in this branch gets this number, and the others follow it. Never a lower number:
    that one may be on a document already.
    """
    start, prefix, padding = NUMBERED[kind]
    key = f"{start}_{branch.pk}"
    Sequence.objects.get_or_create(key=key, defaults={"prefix": prefix, "padding": padding})
    row = Sequence.objects.select_for_update().get(key=key)
    lowest = row.current_value + 1
    if number < lowest:
        raise ValueError(f"The next number must be {lowest} or higher.")
    if number == lowest:
        return
    row.current_value = number - 1
    row.save(update_fields=["current_value"])
    row.company_id = branch.company_id  # not a field: it tells the log whose number this is
    changes = {"old": _text(row.prefix, row.padding, lowest), "new": _text(row.prefix, row.padding, number)}
    log_change(row, AuditLog.ACTION_UPDATE, {"current_value": changes})
