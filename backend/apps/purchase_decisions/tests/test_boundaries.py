"""Rules of the design that a review could miss."""

import ast
import re
import sys
from pathlib import Path
from unittest import TestCase

APP = Path(__file__).resolve().parents[1]
ENGINE = APP / "engine"


class EngineBoundaryTests(TestCase):
    def test_the_engine_uses_only_the_standard_library_and_itself(self):
        files = sorted(ENGINE.glob("**/*.py"))
        self.assertGreater(len(files), 4)
        for path in files:
            for node in ast.walk(ast.parse(path.read_text())):
                if isinstance(node, ast.ImportFrom) and node.level:
                    self.assertEqual(node.level, 1, path.name)  # never out of engine/
                    continue
                names = [node.module] if isinstance(node, ast.ImportFrom) else []
                names += [alias.name for alias in node.names] if isinstance(node, ast.Import) else []
                for name in names:
                    self.assertIn(name.split(".")[0], sys.stdlib_module_names, path.name)


class AppBoundaryTests(TestCase):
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
