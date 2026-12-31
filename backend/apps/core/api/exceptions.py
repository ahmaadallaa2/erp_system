from contextlib import contextmanager

from django.core.exceptions import NON_FIELD_ERRORS
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.settings import api_settings
from rest_framework.views import exception_handler as drf_exception_handler



@contextmanager
def refused():
    """A service that refuses raises ValueError with the reason: the client gets it as a 400."""
    try:
        yield
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


class Conflict(APIException):
    """Somebody else took the step first: the client reads the record again."""

    status_code = 409
    default_detail = "The record changed meanwhile. Read it again."
    default_code = "conflict"


# What the database refuses when two requests come at one moment, and what the second one is told.
AT_ONE_MOMENT = {
    "23505": "Somebody else saved the same record at this moment.",
    "23503": "Somebody else deleted or used this record at this moment.",
}


def exception_handler(exc, context):
    """Answer 400 when a model refuses a record, and 409 when the same one was saved at the same moment.

    Models call full_clean() in save() and raise Django's ValidationError,
    which DRF does not handle: without this the client gets a 500.
    """
    if isinstance(exc, IntegrityError):
        told = AT_ONE_MOMENT.get(getattr(exc.__cause__, "pgcode", None))
        exc = Conflict(told) if told else exc
    if isinstance(exc, DjangoValidationError):
        if hasattr(exc, "error_dict"):
            detail = {
                api_settings.NON_FIELD_ERRORS_KEY if field == NON_FIELD_ERRORS else field: messages
                for field, messages in exc.message_dict.items()
            }
        else:
            detail = exc.messages
        exc = ValidationError(detail)

    return drf_exception_handler(exc, context)
