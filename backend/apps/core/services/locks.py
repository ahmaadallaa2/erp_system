"""
Locks for posting, cancelling and changing documents (ENG-01).

The order is always: open a transaction, lock the document, then check its status. A status that was read before the
lock may be old, because another request can post the document in between.
"""

from django.core.exceptions import ValidationError


def lock(document):
    """
    Locks a document until the transaction ends and reads it again into the same object. Changes of the object that
    were not saved are lost.

    A foreign key is checked when the transaction ends and shares the row it points to. `no_key` leaves room for that:
    a full lock would let two different documents wait for each other.
    """
    rows = type(document).objects.select_for_update(of=("self",), no_key=True)
    try:
        document.refresh_from_db(from_queryset=rows)
    except type(document).DoesNotExist as error:
        raise ValidationError("This document was deleted.") from error
    # The activity log compares with what was loaded: what somebody else changed is not a change of this request.
    document._original_state = document._get_current_state()
    return document


def lock_documents_of(serializer, field):
    """
    The document of a line that is being changed and, when the line moves to another one, that one too. The line is
    read again as well: saving one that was deleted meanwhile would bring it back.
    """
    documents = [getattr(serializer.instance, field), serializer.validated_data.get(field)]
    locked = [lock(document) for document in sorted(filter(None, documents), key=lambda document: document.pk)]
    lock(serializer.instance)
    return locked
