from datetime import date, datetime, timezone as dt_timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.accounting.models.account import Account
from apps.accounting.models.entry import JournalEntry
from apps.accounting.models.payment import Payment
from apps.accounting.services.payment_service import PaymentService
from apps.core.models.company import Branch, Company
from apps.partners.models import Partner
from evaluation.synthetic.clock import (
    MAX_TICKS_PER_DAY,
    ClockOverflow,
    SimulatedClock,
    simulated_clock,
)

RIYADH = ZoneInfo("Asia/Riyadh")


class SimulatedClockTests(SimpleTestCase):
    def test_starts_at_nine_riyadh_and_ticks_one_second(self):
        clock = SimulatedClock(date(2024, 2, 29))
        first, second = clock.now(), clock.now()

        self.assertEqual(first.tzinfo, dt_timezone.utc)
        self.assertEqual(first.astimezone(RIYADH), datetime(2024, 2, 29, 9, 0, tzinfo=RIYADH))
        self.assertEqual((second - first).total_seconds(), 1)

    def test_set_date_restarts_the_day(self):
        clock = SimulatedClock(date(2024, 1, 1))
        clock.now()
        clock.set_date(date(2024, 1, 2))
        self.assertEqual(clock.now().astimezone(RIYADH), datetime(2024, 1, 2, 9, 0, tzinfo=RIYADH))

    def test_utc_date_equals_the_business_date(self):
        # Services take timezone.now().date() (UTC); 09:00 Riyadh is 06:00 UTC, same day.
        clock = SimulatedClock(date(2025, 12, 31))
        self.assertEqual(clock.now().date(), date(2025, 12, 31))

    def test_overflow_is_an_error_not_a_wrong_date(self):
        clock = SimulatedClock(date(2024, 1, 1))
        clock._ticks = MAX_TICKS_PER_DAY
        with self.assertRaises(ClockOverflow):
            clock.now()

    def test_rejects_datetimes(self):
        with self.assertRaises(TypeError):
            SimulatedClock(datetime(2024, 1, 1))

    def test_patch_is_removed_after_the_block(self):
        with simulated_clock(date(2024, 1, 1)):
            self.assertEqual(timezone.now().date(), date(2024, 1, 1))
        self.assertGreater(timezone.now().year, 2025)


class ClockWithPostingServicesTests(TestCase):
    """The reason the clock exists (F-03): cancellations date their reversal with timezone.now()."""

    def setUp(self):
        with simulated_clock(date(2024, 3, 3)):
            self.company = Company.objects.create(name="Clock Test Co")
        self.branch = Branch.objects.create(company=self.company, name="Main")
        self.customer = Partner.objects.create(company=self.company, partner_type="customer", name="Customer")
        self.cash = Account.objects.get(company=self.company, code="1002")

    def test_auto_now_add_uses_the_business_date(self):
        self.assertEqual(self.company.created_at.astimezone(RIYADH).date(), date(2024, 3, 3))

    def test_payment_cancellation_reversal_is_dated_on_the_business_day(self):
        with simulated_clock(date(2024, 3, 10)) as clock:
            payment = Payment.objects.create(
                company=self.company,
                branch=self.branch,
                partner=self.customer,
                payment_type="inbound",
                payment_method="cash",
                account=self.cash,
                amount=Decimal("500.00"),
                date=date(2024, 3, 10),
            )
            PaymentService.post_payment(payment)

            clock.set_date(date(2024, 3, 12))
            reversal = PaymentService.cancel_payment(payment, reason="bounced")

        payment.refresh_from_db()
        self.assertEqual(payment.posted_at.astimezone(RIYADH).date(), date(2024, 3, 10))
        self.assertEqual(payment.cancelled_at.astimezone(RIYADH).date(), date(2024, 3, 12))
        self.assertEqual(reversal.date, date(2024, 3, 12))
        self.assertEqual(
            JournalEntry.objects.get(reference=f"REV-{payment.voucher_number}").date,
            date(2024, 3, 12),
        )
