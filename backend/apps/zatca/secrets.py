"""The private key and the tokens of a company are kept encrypted, and no endpoint returns them."""

import base64
import os

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from django.conf import settings


class SecretUnreadable(Exception):
    """The key that encrypted this is not the key of this server."""


def _box():
    # A key of its own when there is one: then changing SECRET_KEY does not lock the company out.
    root = os.getenv("ZATCA_ENCRYPTION_KEY") or settings.SECRET_KEY
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"wethaq.zatca").derive(root.encode())
    return Fernet(base64.urlsafe_b64encode(key))


def seal(text: str) -> str:
    return _box().encrypt(text.encode()).decode() if text else ""


def unseal(sealed: str) -> str:
    if not sealed:
        return ""
    try:
        return _box().decrypt(sealed.encode()).decode()
    except InvalidToken as exc:
        raise SecretUnreadable("The keys of ZATCA cannot be read with the encryption key of this server.") from exc
