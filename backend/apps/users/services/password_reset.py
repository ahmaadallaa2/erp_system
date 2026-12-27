"""A forgotten password: a link by e-mail that works once and for one hour (ADR-0017)."""

import logging
from threading import Thread

from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from apps.core.models import AuditLog
from apps.core.models.base import log_change
from apps.users.models import User

logger = logging.getLogger(__name__)

SUBJECT = {"ar": "إعادة تعيين كلمة المرور في وثاق", "en": "Reset your Wethaq password"}


def is_ready() -> bool:
    """Whether this server can send e-mail."""
    return bool(settings.EMAIL_HOST) or settings.EMAIL_BACKEND != "django.core.mail.backends.smtp.EmailBackend"


def link_for(user) -> str:
    """
    The secret is after the `#`, which a browser sends to no server, so it is in no log. The address comes from the
    settings and not from the request, which could name a server of someone else.
    """
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    return f"{settings.FRONTEND_URL.rstrip('/')}/reset-password#{uid}.{default_token_generator.make_token(user)}"


def ask(email, lang):
    """
    Sends the link when there is such a user. The caller learns nothing either way, also not from the time it takes:
    the message is sent beside the request.
    """
    user = User.objects.filter(email__iexact=email.strip(), is_active=True).first()
    if user is None:
        return
    context = {"name": user.full_name, "link": link_for(user), "lang": lang, "dir": "rtl" if lang == "ar" else "ltr"}
    message = EmailMultiAlternatives(SUBJECT[lang], render_to_string(f"users/password_reset_{lang}.txt", context), to=[user.email])
    message.attach_alternative(render_to_string("users/password_reset.html", context), "text/html")
    if settings.EMAIL_IN_BACKGROUND:
        Thread(target=_send, args=[message], daemon=True).start()
    else:
        _send(message)


def _send(message):
    try:
        message.send()
    except Exception:  # any fault of the mail server: the user sees no difference, the administrator reads the log
        logger.exception("The e-mail to reset a password could not be sent.")


def user_of(uid, token) -> User | None:
    """The user of a link, or None when it is wrong, used or too old."""
    try:
        user = User.objects.filter(pk=force_str(urlsafe_base64_decode(uid)), is_active=True).first()
    except (ValueError, OverflowError, ValidationError):  # not base64, or not an id
        return None
    return user if user and default_token_generator.check_token(user, token) else None


def set_password(user, password):
    """The user sets it: signed in, or with the link that only they were sent."""
    user.set_password(password)
    user.save(update_fields=["password"])
    log_change(user, AuditLog.ACTION_UPDATE, {"password": {"old": None, "new": None}}, user=user)
