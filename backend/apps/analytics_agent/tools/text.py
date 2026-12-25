"""Name matching rules of the tool catalog (lookup_entity). evaluation/synthetic/text.py holds the same rules on purpose:
the agent may not import the evaluation, and a test compares the two on every name of the dataset."""

import re
import unicodedata

_DIACRITICS = re.compile("[\u064b-\u0652\u0670]")
_LETTERS = str.maketrans(
    {"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ة": "ه", "ى": "ي", "ـ": None}
    | {chr(0x0660 + d): str(d) for d in range(10)}
    | {chr(0x06F0 + d): str(d) for d in range(10)}
)


def normalize(value: str) -> str:
    text = _DIACRITICS.sub("", unicodedata.normalize("NFC", value or "")).translate(_LETTERS)
    return " ".join(text.casefold().split())
