from datetime import date
from decimal import Decimal
from uuid import uuid4

from django.test import SimpleTestCase

from apps.accounting.api.report_serializers import GeneralLedgerRowSerializer


class GeneralLedgerRowSerializerTestCase(SimpleTestCase):
    def test_running_balance_can_exceed_the_model_field_digits(self):
        row = {
            "date": date(2026, 11, 1),
            "journal_entry_id": uuid4(),
            "entry_number": "BNK-0001",
            "reference": "",
            "account_code": "1001",
            "account_name": "Bank",
            "partner": None,
            "debit": Decimal("0.00"),
            "credit": Decimal("0.00"),
            "running_balance": Decimal("10000000000.00"),
        }

        self.assertEqual(GeneralLedgerRowSerializer(row).data["running_balance"], "10000000000.00")
