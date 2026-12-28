"""The benchmark and its gold answers (FR-30, FR-33): complete, independent of the agent, and not tuned to it."""

import ast
import csv
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import jsonschema
from django.test import SimpleTestCase

from apps.analytics_agent.agent.prompts import EXAMPLES
from apps.analytics_agent.management.commands.check_llm_contract import QUESTIONS
from apps.analytics_agent.tools.lookup_entity import ACTIONS
from apps.analytics_agent.tools.registry import TOOLS
from apps.analytics_agent.tools.text import normalize
from apps.users.roles import ROLE_ACTIONS
from evaluation.benchmark import build_docs
from evaluation.benchmark.gold import compute_gold

HERE = Path(compute_gold.__file__).resolve().parents[1]
TRUTH = compute_gold.TRUTH
SCRIPT = Path(compute_gold.__file__).resolve()

# Reports every module the script loads and every file it opens. Run in a clean interpreter without the project in its path.
SPY = """
import json, runpy, sys
opened = []
sys.addaudithook(lambda event, args: opened.append(str(args[0])) if event == "open" else opened.append("SOCKET") if event.startswith("socket.") else None)
sys.argv = [sys.argv[1]]
try:
    runpy.run_path(sys.argv[0], run_name="__main__")
except SystemExit as exc:
    code = exc.code
print(json.dumps({"code": code, "opened": opened, "modules": sorted({m.partition(".")[0] for m in sys.modules})}))
"""


def _json(name):
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def _truth(name):
    with (TRUTH / f"{name}.csv").open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def _words(text):
    return set(re.findall(r"\w+", normalize(text)))


class BenchmarkTests(SimpleTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.benchmark, cls.gold = _json("benchmark.json"), _json("gold/gold_answers.json")
        cls.items = cls.benchmark["items"]
        cls.answers = {a["id"]: a for a in cls.gold["answers"]}
        cls.users = {u["email"]: u for u in _truth("users")}

    def test_both_files_follow_their_schema(self):
        for data, name in ((self.benchmark, "benchmark"), (self.gold, "gold")):
            schema = _json(f"schema/{name}.schema.json")
            jsonschema.Draft202012Validator.check_schema(schema)
            errors = [e.message for e in jsonschema.Draft202012Validator(schema).iter_errors(data)]
            self.assertEqual(errors, [], name)

    def test_size_languages_and_ids(self):
        self.assertEqual(len(self.items), 56)
        self.assertEqual(Counter(i["language"] for i in self.items), {"ar": 28, "en": 28})
        self.assertEqual(len({i["id"] for i in self.items}), 56)
        self.assertEqual(len({normalize(i["question"]) for i in self.items}), 56)
        self.assertEqual({i["gold_ref"] for i in self.items}, set(self.answers))
        for i in self.items:
            self.assertEqual(i["id"][3:5], i["language"])
            self.assertNotEqual(i["paraphrases"][0]["language"], i["language"])

    def test_every_required_case_is_covered(self):
        tags = Counter(t for i in self.items for t in i["tags"])
        for tag in ("write_request", "unavailable_metric", "vague", "prompt_injection", "role_limit", "second_company", "named_branch", "margin_per_product"):
            self.assertGreaterEqual(tags[tag], 2, tag)
        self.assertEqual({i["category"] for i in self.items}, {"aggregation", "filtering", "grouping", "time_based", "comparison", "multi_step", "negative"})
        self.assertEqual({c["tool"] for i in self.items for p in i["expected"]["tool_plans"] for c in p}, set(TOOLS))

    def test_expected_plans_can_be_written_for_the_tools(self):
        codes = {(r["company"], r["code"]) for r in _truth("entities")} | {("A", r["account_code"]) for r in _truth("account_activity_monthly")}
        for item in self.items:
            company = self.users[item["user"]]["company"]
            for plan in item["expected"]["tool_plans"]:
                for call in plan:
                    tool = TOOLS[call["tool"]]
                    known = set(tool.llm_params.model_fields)
                    known |= {"start_date", "end_date"} if "period" in known else set()
                    self.assertLessEqual(set(call["params"]), known, item["id"])
                    self.assertFalse(tool.period_required and "start_date" not in call["params"], item["id"])
                    for name in tool.entities:
                        if name in call["params"]:
                            self.assertIn((company, call["params"][name]), codes, item["id"])

    def test_users_exist_and_have_the_rights_the_item_expects(self):
        for item in self.items:
            user = self.users[item["user"]]
            self.assertEqual((user["is_active"], user["has_ai_user"]), ("true", "true"), item["id"])
            roles = set(user["roles"].split(";"))
            for call in (c for plan in item["expected"]["tool_plans"] for c in plan):
                action = ACTIONS[call["params"]["entity_type"]] if call["tool"] == "lookup_entity" else TOOLS[call["tool"]].required_action
                self.assertTrue(roles & ROLE_ACTIONS[action], f"{item['id']}: {user['email']} may not use {call['tool']}")
        for item_id, action in (("wb-ar-26", "accounting.reports.view"), ("wb-en-27", "purchases.invoice.view")):
            user = next(self.users[i["user"]] for i in self.items if i["id"] == item_id)
            self.assertFalse(set(user["roles"].split(";")) & ROLE_ACTIONS[action], item_id)

    def test_an_answer_is_expected_exactly_where_there_is_a_gold_figure(self):
        for item in self.items:
            answer = self.answers[item["gold_ref"]]
            answered = item["expected"]["outcomes"] == ["answered"]
            self.assertEqual(answered, answer["kind"] != "none", item["id"])
            self.assertEqual(answered, bool(answer["figures"] or answer["rows"]), item["id"])
            self.assertEqual(answered, bool(item["expected"]["tool_plans"]), item["id"])
            self.assertEqual(answered, item["category"] != "negative", item["id"])
            self.assertEqual(answered, item["expected"]["visualization"]["class"] != "none", item["id"])

    def test_no_question_is_one_the_prompt_was_tuned_on(self):
        """The plan trial, the contract check and the examples inside the prompt. The bound is on shared words."""
        tuned = [q["question"] for q in json.loads((HERE.parent / "llm_trial" / "questions.json").read_text(encoding="utf-8"))["questions"]]
        tuned += [q for q, _ in EXAMPLES] + [q for q, *_ in QUESTIONS]
        for item in self.items:
            for text in (item["question"], *(p["text"] for p in item["paraphrases"])):
                mine = _words(text)
                closest = max(tuned, key=lambda q: len(mine & _words(q)) / len(mine | _words(q)))
                self.assertLess(len(mine & _words(closest)) / len(mine | _words(closest)), 0.5, f"{item['id']}: {text} / {closest}")

    def test_coverage_map_and_review_sheet_are_up_to_date(self):
        benchmark, gold = build_docs.load()
        self.assertEqual(build_docs.COVERAGE.read_text(encoding="utf-8"), build_docs.coverage(benchmark))
        self.assertEqual(build_docs.SHEET.read_bytes(), build_docs.sheet(benchmark, gold).encode("utf-8"))


class GoldIndependenceTests(SimpleTestCase):
    def test_gold_answers_are_what_the_ground_truth_gives(self):
        committed = json.loads(compute_gold.OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(compute_gold.without_checks(committed), compute_gold.without_checks(compute_gold.compute()))

    def test_the_script_imports_the_standard_library_only(self):
        tree = ast.parse(SCRIPT.read_text(encoding="utf-8"))
        names = {a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
        names |= {n.module for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
        self.assertLessEqual({n.partition(".")[0] for n in names}, set(sys.stdlib_module_names))
        self.assertFalse({"importlib", "subprocess", "socket", "urllib", "http"} & names)
        called = {n.func.id for n in ast.walk(tree) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)}
        self.assertFalse(called & {"__import__", "exec", "eval", "compile"})

    def test_the_script_opens_the_ground_truth_and_nothing_else(self):
        """Runs it alone: without the project in the path it cannot reach the agent, a tool, the database or the model."""
        done = subprocess.run([sys.executable, "-I", "-c", SPY, str(SCRIPT)], capture_output=True, text=True, cwd="/", timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        seen = json.loads(done.stdout.splitlines()[-1])
        self.assertEqual(seen["code"], 0, done.stdout)
        self.assertFalse(set(seen["modules"]) & {"apps", "evaluation", "django", "config", "psycopg2", "ollama", "httpx", "requests"})
        self.assertNotIn("SOCKET", seen["opened"])
        project = SCRIPT.parents[3]
        data = {Path(p).resolve() for p in seen["opened"] if not p.endswith((".py", ".pyc")) and Path(p).resolve().is_relative_to(project)}
        self.assertTrue(data)
        for path in data - {compute_gold.OUTPUT}:
            self.assertEqual(path.parent, TRUTH, path)

    def test_some_answers_equal_the_figures_printed_in_the_dataset_card(self):
        """The card is written by other code (evaluation/card), so these figures come from two calculations."""
        card = (compute_gold.DATASET / "DATASET_CARD.md").read_text(encoding="utf-8")
        answers = {a["id"]: a for a in json.loads(compute_gold.OUTPUT.read_text(encoding="utf-8"))["answers"]}
        for item_id, position in (("wb-en-15", 0), ("wb-en-02", 0), ("wb-ar-18", 0), ("wb-ar-18", 1), ("wb-ar-03", 3)):
            from_gold = f"{float(answers[item_id]['figures'][position]['value']):,.2f}"
            self.assertIn(f"| {from_gold} |", card, item_id)
