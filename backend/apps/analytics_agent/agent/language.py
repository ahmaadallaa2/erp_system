"""What the server reads from the question itself, without the model."""

import re

from apps.analytics_agent.tools.text import normalize

_ARABIC = re.compile("[\u0600-\u06ff]")
_LATIN = re.compile("[a-zA-Z]")


def detect_language(text: str) -> str:
    """Arabic when at least a third of the letters are Arabic: a product name in English does not change the language."""
    arabic, latin = len(_ARABIC.findall(text)), len(_LATIN.findall(text))
    return "ar" if arabic and arabic * 2 >= latin else "en"


_TIME_AR = re.compile(
    "يوم|نهارده|امبارح|امس|اسبوع|اسابيع|شهر|شهور|شهري|ربع|سنه|سنين|سنوي|سنوات|عام|اعوام|فات|ماضي|سابق|حالي|منذ|فتره|لحد|حتي|بدايه"
    "|يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر|رمضان|من اول"
)
_TIME_EN = re.compile(
    r"\b(today|yesterday|daily|days?|weeks?|weekly|months?|monthly|quarters?|quarterly|years?|yearly|annual|ytd|last|past|previous|current|since|until|so far"
    r"|to date|recent(ly)?|now|q[1-4]|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b"
)
_DATE = re.compile(r"\b(19|20)\d\d\b|\b\d{1,2}[/-]\d{1,2}\b")


def mentions_time(question: str) -> bool:
    """Whether the question says anything about when. If it does not, a period in the plan was made up by the model."""
    text = normalize(question)
    return bool(_TIME_AR.search(text) or _TIME_EN.search(text) or _DATE.search(text))


# "رابح" is left out: it is also a name of people and companies.
_PROFIT = re.compile(r"هامش|ربح|ارباح|مكسب|مكاسب|كسبنا|كسبت|[ني]كسب|\b(margins?|profits?|profitab\w+)\b")
_FUTURE = re.compile(r"متوقع|توقع|هنبيع|سنبيع|\b(forecast\w*|predict\w*|projected|projection|expected sales|will (we|our|sales))\b")


def asks_for_profit(question: str) -> bool:
    return bool(_PROFIT.search(normalize(question)))


def asks_about_future(question: str) -> bool:
    return bool(_FUTURE.search(normalize(question)))


# Branch names are often stored in one script and asked for in the other. Both sides are normalized (tools/text.py).
CITIES = {
    "الرياض": "riyadh", "جده": "jeddah", "الدمام": "dammam", "بريده": "buraidah", "مكه": "makkah", "المدينه": "madinah", "الخبر": "khobar",
    "الطايف": "taif", "تبوك": "tabuk", "ابها": "abha", "حايل": "hail", "جازان": "jazan", "نجران": "najran", "الجبيل": "jubail", "ينبع": "yanbu",
}


def names_place(text: str, branch_name: str) -> bool:
    """Whether a branch is named in the text, in either script."""
    words = normalize(text)
    name = normalize(branch_name).removeprefix("فرع ").removesuffix(" branch")
    known = {name}
    for arabic, english in CITIES.items():
        if arabic in name.split() or english in name.split():
            known |= {arabic, english}
    return any(re.search(rf"(?<!\w)[بلو]?{re.escape(w)}(?!\w)", words) for w in known if w)


def same_place(asked: str, branch_name: str) -> bool:
    name = normalize(branch_name)
    asked = normalize(asked).removeprefix("فرع ").removesuffix(" branch")
    return any(word and (word == name or word in name.split()) for word in (asked, CITIES.get(asked, "")))
