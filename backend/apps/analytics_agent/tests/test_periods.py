from datetime import date

from django.test import SimpleTestCase

from apps.analytics_agent.tools.periods import previous_period, resolve_period


def d(text):
    return date.fromisoformat(text)


class ResolvePeriodTests(SimpleTestCase):
    def check(self, today, period, start, end):
        period = {"relative": period} if isinstance(period, str) else period
        with self.subTest(today=today, period=period):
            self.assertEqual(resolve_period(period, d(today)), (d(start), d(end)))

    def test_a_running_period_ends_today(self):
        self.check("2026-11-15", "this_month", "2026-11-01", "2026-11-15")
        self.check("2026-11-15", "this_quarter", "2026-10-01", "2026-11-15")
        self.check("2026-11-15", "this_year", "2026-01-01", "2026-11-15")

    def test_finished_periods_are_whole(self):
        self.check("2026-11-15", "last_month", "2026-10-01", "2026-10-31")
        self.check("2026-11-15", "last_quarter", "2026-07-01", "2026-09-30")
        self.check("2026-11-15", "last_year", "2025-01-01", "2025-12-31")
        self.check("2026-11-15", {"relative": "month", "month": "2026-02"}, "2026-02-01", "2026-02-28")

    def test_first_day_of_the_year(self):
        self.check("2027-01-01", "yesterday", "2026-12-31", "2026-12-31")
        self.check("2027-01-01", "this_year", "2027-01-01", "2027-01-01")
        self.check("2027-01-01", "last_month", "2026-12-01", "2026-12-31")
        self.check("2027-01-01", "last_quarter", "2026-10-01", "2026-12-31")

    def test_leap_day(self):
        self.check("2028-02-29", "this_month", "2028-02-01", "2028-02-29")
        self.check("2028-03-31", "last_month", "2028-02-01", "2028-02-29")
        self.check("2028-02-29", {"relative": "last_n_days", "n": 366}, "2027-03-01", "2028-02-29")

    def test_last_days_count_today(self):
        self.check("2026-11-15", {"relative": "last_n_days", "n": 1}, "2026-11-15", "2026-11-15")
        self.check("2026-11-15", {"relative": "last_n_days", "n": 30}, "2026-10-17", "2026-11-15")

    def test_explicit_dates_stay(self):
        self.check("2026-11-15", {"start_date": "2025-03-05", "end_date": "2025-04-06"}, "2025-03-05", "2025-04-06")


class PreviousPeriodTests(SimpleTestCase):
    def check(self, start, end, before_start, before_end, label):
        with self.subTest(start=start, end=end):
            self.assertEqual(previous_period(d(start), d(end)), (d(before_start), d(before_end), label))

    def test_whole_periods(self):
        self.check("2026-10-01", "2026-10-31", "2026-09-01", "2026-09-30", "month")
        self.check("2026-07-01", "2026-09-30", "2026-04-01", "2026-06-30", "quarter")
        self.check("2025-01-01", "2025-12-31", "2024-01-01", "2024-12-31", "year")

    def test_running_periods_use_the_same_days(self):
        self.check("2026-11-01", "2026-11-15", "2026-10-01", "2026-10-15", "month_days")
        self.check("2026-10-01", "2026-11-15", "2026-07-01", "2026-08-15", "quarter_days")
        self.check("2026-01-01", "2026-11-15", "2025-01-01", "2025-11-15", "year_days")
        self.check("2026-03-01", "2026-03-30", "2026-02-01", "2026-02-28", "month_days")

    def test_other_ranges_use_the_same_length(self):
        self.check("2026-11-14", "2026-11-14", "2026-11-13", "2026-11-13", "day")
        self.check("2026-10-17", "2026-11-15", "2026-09-17", "2026-10-16", "days")
