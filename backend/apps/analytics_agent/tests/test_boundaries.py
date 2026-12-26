"""Rules of the design that a review could miss."""

import csv
import json
import re
from pathlib import Path

from django.test import SimpleTestCase

from apps.analytics_agent import texts
from apps.analytics_agent.agent.plan_schema import plan_schema
from apps.analytics_agent.agent.prompts import EXAMPLES, planning_prompt
from apps.analytics_agent.checks import SCOPE_KEYS, tool_registry
from apps.analytics_agent.contracts.plan import Envelope
from apps.analytics_agent.tools.registry import TOOLS
from apps.analytics_agent.tools.text import normalize

APP = Path(__file__).resolve().parents[1]
BACKEND = APP.parents[1]


class BoundaryTests(SimpleTestCase):
    def sources(self):
        return [(p.relative_to(APP).as_posix(), p.read_text()) for p in APP.rglob("*.py") if "tests" not in p.parts]

    def test_the_agent_does_not_use_the_evaluation_or_the_document_assistant(self):
        for name, text in self.sources():
            self.assertIsNone(re.search(r"^\s*(from|import) (evaluation|apps\.ai_assistant)", text, re.M), name)

    def test_no_sql_outside_the_transaction_helper(self):
        for name, text in self.sources():
            if name != "db.py" and not name.startswith("migrations/"):
                self.assertIsNone(re.search(r"\.raw\(|\.extra\(|RawSQL|\.cursor\(", text), name)

    def test_tools_write_nothing(self):
        for name, text in self.sources():
            if name.startswith("tools/"):
                self.assertIsNone(re.search(r"\.(save|create|update|delete|bulk_create|get_or_create)\(", text), name)

    def test_registry_is_sound(self):
        self.assertEqual(tool_registry(None), [])
        self.assertEqual(len(TOOLS), 13)

    def test_the_schema_has_every_tool_and_no_scope(self):
        text = json.dumps(plan_schema())
        for name in TOOLS:
            self.assertIn(f'"{name}"', text)
        for key in SCOPE_KEYS:
            self.assertNotIn(f'"{key}":', text)

    def test_the_examples_of_the_prompt_are_valid_plans(self):
        for question, example in EXAMPLES:
            plan = Envelope.model_validate_json(json.dumps(example), strict=True)
            for call in plan.tool_calls:
                with self.subTest(question):
                    TOOLS[call["tool"]].llm_params.model_validate_json(json.dumps(call["params"]), strict=True)

    def test_the_prompt_leaves_room_in_the_context(self):
        """About 3 characters are one token for this mix of English and Arabic: the prompt must stay near half of 8192."""
        from datetime import date

        self.assertLess(len(planning_prompt(date(2026, 11, 15))) / 3, 4500)

    def test_every_word_has_two_languages(self):
        for name in ("MEASURES", "GROUPS", "SOURCES", "WORDS", "COMPARED_WITH", "NOTES", "CLARIFY"):
            for key, pair in getattr(texts, name).items():
                self.assertTrue(len(pair) == 2 and all(pair), (name, key))
        self.assertEqual(set(texts.SOURCES), set(TOOLS))
        for tool in TOOLS:
            self.assertTrue([key for key in texts.MEASURES if key[0] == tool], tool)

    def test_names_are_normalized_like_the_dataset(self):
        """The agent keeps its own copy of the rules; the dataset has the result of the other copy for 600 names."""
        path = BACKEND / "evaluation/datasets/wethaq-syn-v1/ground_truth/entities.csv"
        with path.open(encoding="utf-8-sig", newline="") as handle:
            rows = list(csv.DictReader(handle))
        self.assertGreater(len(rows), 500)
        for row in rows:
            self.assertEqual(normalize(row["name"]), row["normalized_name"])
