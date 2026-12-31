"""
Locks for posting, cancelling and changing documents (ENG-01).

The order is always: open a transaction, lock the document, then check its status. A status that was read before the
lock may be old, because another request can post the document in between.
"""

from django.core.exceptions import ValidationError

DELETED = "This document was deleted."


def lock(document):
    """
    Locks a document until the transaction ends and reads it again into the same object. Changes of the object that
    were not saved are lost. The caller has already found it in the company and the branch of the user.

    A foreign key is checked when the transaction ends and shares the row it points to. `no_key` leaves room for that:
    a full lock would let two different documents wait for each other.
    """
    rows = type(document).objects.select_for_update(of=("self",), no_key=True)
    try:
        document.refresh_from_db(from_queryset=rows)
    except type(document).DoesNotExist as error:
        raise ValidationError(DELETED) from error
    # The activity log compares with what was loaded: what somebody else changed is not a change of this request.
    document._original_state = document._get_current_state()
    return document


def lock_by_id(model, pk):
    """The same for a service that gets the id of a document. The caller has already checked whose it is."""
    document = model.objects.select_for_update(of=("self",), no_key=True).filter(pk=pk).first()
    if document is None:
        raise ValidationError(DELETED)
    return document


def lock_line(line, field, target=None) -> dict:
    """
    Locks a line of a document and the document in `field`, and `target` too when the line moves to that one. Returns
    the documents by id. The caller checks their status.

    The line is read again: another request may have deleted it, and saving it would bring it back, or have moved it to
    a document that is not locked here.
    """
    documents = {document.pk: document for document in (getattr(line, field), target) if document}
    for pk in sorted(documents):
        lock(documents[pk])
    lock(line)
    if getattr(line, f"{field}_id") not in documents:
        raise ValidationError("This line was moved. Refresh the page.")
    return documents
