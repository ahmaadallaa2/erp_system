from contextlib import contextmanager

from django.core.exceptions import NON_FIELD_ERRORS
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.settings import api_settings
from rest_framework.views import exception_handler as drf_exception_handler

UNIQUE_VIOLATION = "23505"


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


def _is_twice(error):
    """Two requests saved the same record at one moment, and the database took only the first."""
    return getattr(error.__cause__, "pgcode", None) == UNIQUE_VIOLATION


def exception_handler(exc, context):
    """Answer 400 when a model refuses a record, and 409 when the same one was saved at the same moment.

    Models call full_clean() in save() and raise Django's ValidationError,
    which DRF does not handle: without this the client gets a 500.
    """
    if isinstance(exc, IntegrityError) and _is_twice(exc):
        exc = Conflict("Somebody else saved the same record at this moment.")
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
