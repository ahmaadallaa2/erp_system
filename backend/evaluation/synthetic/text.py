"""Name normalization (tool catalog v0.2, `lookup_entity` matching rules, step 1).

The generator uses it to guarantee that planted name clusters (SC-01..SC-05)
behave exactly as designed under the catalog's matching rules, and that no
other names collide with them. The analytics agent implements the same rules
in its lookup helper; the dataset card records normalized names so the two can
be cross-checked.
"""

import re
import unicodedata

_DIACRITICS = re.compile("[ً-ْٰ]")  # tanween, harakat, shadda, sukun, dagger alif
_TATWEEL = "ـ"
_LETTER_MAP = str.maketrans(
    {
        "أ": "ا",  # أ → ا
        "إ": "ا",  # إ → ا
        "آ": "ا",  # آ → ا
        "ٱ": "ا",  # ٱ → ا
        "ة": "ه",  # ة → ه
        "ى": "ي",  # ى → ي
        **{chr(0x0660 + d): str(d) for d in range(10)},  # Arabic-Indic digits
        **{chr(0x06F0 + d): str(d) for d in range(10)},  # Extended (Persian) digits
    }
)
_SPACES = re.compile(r"\s+")


def normalize_name(value: str) -> str:
    text = unicodedata.normalize("NFC", value or "")
    text = _DIACRITICS.sub("", text).replace(_TATWEEL, "")
    text = text.translate(_LETTER_MAP).casefold()
    return _SPACES.sub(" ", text).strip()


def match_names(names, query):
    """Apply the catalog's name tiers 2 and 3 to `names` (tier 1, codes, needs the database).

    Returns (tier, matches): tier 2 when the normalized query equals one or more
    names, tier 3 when it is a substring of one or more, (None, []) otherwise.
    The first tier with any match decides.
    """
    q = normalize_name(query)
    if not q:
        return None, []
    exact = [name for name in names if normalize_name(name) == q]
    if exact:
        return 2, exact
    partial = [name for name in names if q in normalize_name(name)]
    if partial:
        return 3, partial
    return None, []
