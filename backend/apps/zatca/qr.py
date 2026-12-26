"""The QR code of an invoice: tag, length and value, one after another, in base64."""

import base64

import segno


def encode(*values) -> str:
    """The first value is tag 1. Text is UTF-8; bytes go in as they are."""
    out = bytearray()
    for tag, value in enumerate(values, start=1):
        data = value if isinstance(value, bytes) else str(value).encode("utf-8")
        if len(data) > 255:
            raise ValueError(f"Tag {tag} of the QR code is longer than 255 bytes.")
        out += bytes((tag, len(data))) + data
    return base64.b64encode(bytes(out)).decode()


def decode(text: str) -> dict:
    data, tags, at = base64.b64decode(text), {}, 0
    while at < len(data):
        tag, length = data[at], data[at + 1]
        tags[tag] = data[at + 2 : at + 2 + length]
        at += 2 + length
    return tags


def image(text: str) -> str:
    """The code as an SVG picture in a data URI, to put in an <img>."""
    return segno.make(text, error="m", micro=False).svg_data_uri(border=2, scale=4)
