"""Journal entries a person writes: opening balances, adjustments, what no document covers."""

from django.core.exceptions import ValidationError
from django.db import transaction

from apps.accounting.models import JournalEntry
from apps.accounting.services import cost_centers, entries
from apps.core.services.locks import lock_by_id


@transaction.atomic
def write(company, *, lines, **fields):
    return entries.write_entry(
        company=company,
        journal=entries.journal(company, "GEN"),
        lines=lines,
        post=False,
        is_manual=True,
        **fields,
    )


@transaction.atomic
def rewrite(pk, *, lines, **fields):
    entry = _draft(pk)
    for name, value in fields.items():
        setattr(entry, name, value)
    entry.save()
    entry.items.all().delete()
    entries.add_lines(entry, lines)
    return entry


@transaction.atomic
def post(pk):
    entry = _draft(pk)
    cost_centers.check(entry)
    entry.post()
    return entry


@transaction.atomic
def delete(pk):
    _draft(pk).delete()


@transaction.atomic
def reverse(pk, reason):
    entry = lock_by_id(JournalEntry, pk)
    if not entry.is_manual:
        raise ValidationError("This entry belongs to a document. Cancel the document instead.")
    if hasattr(entry, "reversed_by"):
        raise ValidationError("This entry is already reversed.")
    return entries.reverse_entry(
        entry,
        reference=f"REV-{entry.entry_number}",
        notes=reason or f"Reversal of {entry.entry_number}",
        is_manual=True,
        reversal_of=entry,
    )


def _draft(pk):
    entry = lock_by_id(JournalEntry, pk)
    if not entry.is_manual or entry.status != "draft":
        raise ValidationError("Only the draft of a manual entry can be changed.")
    return entry
