"""Business calendar and demand factors (spec §4 event calendar, §8.1).

Hijri-based dates follow the Umm al-Qura calendar (checked 2026-12-12, see
spec §4); the analytics only need the right weeks.
"""

from datetime import date, timedelta

RAMADAN = {
    2024: (date(2024, 3, 11), date(2024, 4, 9)),
    2025: (date(2025, 3, 1), date(2025, 3, 29)),
    2026: (date(2026, 2, 18), date(2026, 3, 19)),
}
EID_AL_FITR = {2024: date(2024, 4, 10), 2025: date(2025, 3, 30), 2026: date(2026, 3, 20)}
EID_AL_ADHA = {2024: date(2024, 6, 16), 2025: date(2025, 6, 6), 2026: date(2026, 5, 27)}
EIDS = sorted(list(EID_AL_FITR.values()) + list(EID_AL_ADHA.values()))

FRIDAY, SATURDAY, SUNDAY = 4, 5, 6  # date.weekday()

WEEKDAY_FACTOR = {
    "A": {FRIDAY: 0.35, SATURDAY: 0.75},
    "B": {FRIDAY: 0.10, SATURDAY: 0.50},
}

# Branch base rates (invoices per workday) before calibration (§8.1).
BRANCH_BASE = {"A:br:ruh": 4.0, "A:br:jed": 3.0, "A:br:dmm": 2.0, "B:br:ruh": 2.2, "B:br:bur": 1.4}

B_STEP_DOWN_ON = date(2025, 7, 1)  # SC-15


def in_ramadan(d: date) -> bool:
    span = RAMADAN.get(d.year)
    return bool(span and span[0] <= d <= span[1])


def pre_ramadan_peak(d: date) -> bool:
    """14 days before Ramadan to its 15th day."""
    span = RAMADAN.get(d.year)
    return bool(span and span[0] - timedelta(days=14) <= d <= span[0] + timedelta(days=14))


def pre_eid(d: date) -> bool:
    return any(eid - timedelta(days=7) <= d < eid for eid in EIDS)


def national_day_week(d: date) -> bool:
    return d.month == 9 and 17 <= d.day <= 23


def back_to_school(d: date) -> bool:
    return date(d.year, 8, 10) <= d <= date(d.year, 9, 15)


def weekday_factor(company: str, d: date) -> float:
    return WEEKDAY_FACTOR[company].get(d.weekday(), 1.0)


def trend(company: str, d: date, sales_start: date) -> float:
    years = (d - sales_start).days / 365.25
    if company == "A":
        return 1.18 ** years
    factor = 1.03 ** years
    return factor * (0.8 if d >= B_STEP_DOWN_ON else 1.0)


def category_factor(company: str, top_code: str, d: date) -> float:
    """Season × event multiplier of a top-level category on day d."""
    f = 1.0
    if company == "A":
        if top_code == "AC":
            f *= {6: 1.8, 7: 1.8, 4: 1.4, 5: 1.4, 8: 1.4, 12: 0.5, 1: 0.5, 2: 0.5}.get(d.month, 1.0)
        if top_code in ("KIT", "TVA") and pre_ramadan_peak(d):
            f *= 1.4
        if pre_eid(d):
            f *= 1.25
        if national_day_week(d):
            f *= 1.15
    else:
        if top_code == "OFF" and d.month == 12:
            f *= 1.2
        if top_code in ("SCH", "PAP") and back_to_school(d):
            f *= 1.6
        if in_ramadan(d):
            f *= 0.8
    return f


def month_end(d: date) -> date:
    first_next = (d.replace(day=28) + timedelta(days=4)).replace(day=1)
    return first_next - timedelta(days=1)


def is_quarter_start(d: date) -> bool:
    return d.day == 1 and d.month in (1, 4, 7, 10)
