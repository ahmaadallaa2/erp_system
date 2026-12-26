"""Rules of the design that a review could miss."""

import re
from pathlib import Path
from unittest import TestCase

APP = Path(__file__).resolve().parents[1]


class ServiceBoundaryTests(TestCase):
    def sources(self):
        skipped = {"tests", "backtest", "migrations"}
        return [(p.name, p.read_text()) for p in APP.rglob("*.py") if not skipped & set(p.relative_to(APP).parts)]

    def test_the_service_needs_neither_the_backtest_nor_the_evaluation(self):
        for name, text in self.sources():
            self.assertIsNone(re.search(r"^\s*(from|import) .*(backtest|evaluation)", text, re.M), name)

    def test_the_erp_is_only_read(self):
        """The one thing the app writes outside its own tables is the next number, through Sequence."""
        for name, text in self.sources():
            for model in re.findall(r"(\w+)\.objects\.(?:create|bulk_create|bulk_update|update|get_or_create)", text):
                self.assertIn(model, {"PurchaseDecision", "DecisionLine", "Proposal"}, name)
            self.assertNotIn(".delete(", text, name)
