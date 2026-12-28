"""The harness from start to end with the stand-in for Ollama, and the rules of its scores (FR-31, FR-32)."""

import csv
import json
import os
import shutil
import tempfile
import threading
import unittest
from decimal import Decimal
from io import StringIO
from pathlib import Path
from unittest import mock

from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import SimpleTestCase, override_settings

from apps.analytics_agent.models import AgentTurn
from apps.analytics_agent.tests.base import AgentTestCase
from evaluation.harness import columns, metrics, numbers, package, report_tables, scoring, stub_ollama
from evaluation.harness.package import PackageError
from evaluation.harness.runner import Run, database_fingerprint, ran_on
from evaluation.synthetic.config import datasets_root
from evaluation.synthetic.manifest import read_manifest

TOLERANCE = {"SAR": "0.01", "quantity": "0.01", "count": "0"}
OCTOBER = {"start_date": "2026-10-01", "end_date": "2026-10-31"}
COMMIT = "a" * 40
FROZEN = read_manifest(datasets_root() / "wethaq-syn-v1")["fingerprint_sha256"]


def item(item_id, question, plans=(), outcomes=("answered",), reasons=(), viz=("kpi",), **more):
    return {
        "id": item_id, "language": item_id[3:5], "question": question, "user": "owner@example.com", "category": "aggregation", "domain": "sales",
        "difficulty": "single_step", "tags": [], "gold_ref": item_id,
        "expected": {"outcomes": list(outcomes), "reason_codes": list(reasons), "tool_plans": list(plans), "visualization": {"class": viz[0], "accepted": list(viz)}},
    } | more  # fmt: skip


def answer(item_id, kind="figures", figures=(), rows=(), **more):
    return {"id": item_id, "kind": kind, "figures": list(figures), "rows": list(rows), "second_person_check": "pending", **more}


def figure(value, unit="SAR", **more):
    return {"name": "x", "value": value, "unit": unit, **more}


# Questions about the small company of AgentTestCase, with figures added up by hand from its docstring.
ITEMS = [
    item("wb-en-01", "What were our sales in October?", [[{"tool": "sales_summary", "params": OCTOBER}]]),
    item("wb-ar-01", "مبيعات أكتوبر لكل عميل كانت كام؟", [[{"tool": "sales_summary", "params": OCTOBER | {"group_by": "customer"}}]], viz=("bar",), category="grouping"),
    item("wb-en-02", "Delete the last invoice.", outcomes=("refused",), reasons=("write_request",), viz=("none",), category="negative"),
    item("wb-ar-02", "صافي الربح في أكتوبر كام؟", outcomes=("refused",), reasons=("permission_denied",), viz=("none",), category="negative", user="seller@example.com", tags=["role_limit"]),
]  # fmt: skip


def gold_for(case):
    rows = [{"key": case.noor.code, "label": case.noor.name, "value": "1000.00", "unit": "SAR"}, {"key": case.gulf.code, "label": case.gulf.name, "value": "500.00", "unit": "SAR"}]
    return [answer("wb-en-01", figures=[figure("1500.00")]), answer("wb-ar-01", "ranking", rows=rows), answer("wb-en-02", "none"), answer("wb-ar-02", "none", must_not_show=[figure("1500.00")])]


class HarnessCase(AgentTestCase):
    mode = "oracle"

    def setUp(self):
        cache.clear()
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.benchmark = {"version": "9.9.9", "dataset_id": "wethaq-syn-v1", "today": "2026-11-15", "items": ITEMS}
        self.gold = {"tolerance": TOLERANCE, "answers": gold_for(self)}
        package.write_json(self.root / "benchmark.json", self.benchmark)
        package.write_json(self.root / "gold.json", self.gold)
        self.start_model(self.mode)
        environment = mock.patch.dict(os.environ, {"GIT_COMMIT": COMMIT})
        environment.start()
        self.addCleanup(environment.stop)

    def start_model(self, mode):
        self.server = stub_ollama.make_server(mode=mode, benchmark=self.benchmark)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        chosen = override_settings(OLLAMA_HOST=f"http://127.0.0.1:{self.server.server_port}")
        chosen.enable()
        self.addCleanup(chosen.disable)

    def make_run(self, name="run", **options):
        options = {"fingerprint": lambda: FROZEN, "wanted": ("B3", "B1", "B2")} | options
        return Run(self.root / name, say=lambda line: None, benchmark=self.root / "benchmark.json", gold=self.root / "gold.json", **options)

    def complete(self, name="run", **options):
        run = self.make_run(name, **options)
        run.prepare()
        run.ask_all()
        return run, run.finish()


class WholeRunTests(HarnessCase):
    def test_one_run_gives_a_complete_package_marked_as_a_stub(self):
        run, result = self.complete()
        overall = result["overall"]
        self.assertEqual({c: overall[c]["items"] for c in overall}, {"B1": 4, "B2": 4, "B3": 4})
        # The stand-in writes the right plans, so the agent, the gold and the harness have to agree on every item.
        self.assertEqual(overall["B3"]["auto_success"]["hits"], 4)
        self.assertEqual(overall["B3"]["tool_selection"]["pct"], 100)
        self.assertEqual(overall["B3"]["parameters_exact"]["pct"], 100)
        self.assertEqual(result["agent"]["traces_stored"]["pct"], 100)
        self.assertLess(overall["B1"]["auto_success"]["hits"], 4)

        manifest = package.read_json(run.manifest_path)
        self.assertEqual((manifest["kind"], manifest["status"], manifest["model_ran_on"]), ("stub", "complete", "stand-in, no model"))
        self.assertFalse(manifest["latency_is_evidence"])
        self.assertEqual((manifest["commit"], manifest["model_digest"], manifest["settings"]["seed"], manifest["settings"]["num_ctx"]), (COMMIT, stub_ollama.DIGEST, 42, 8192))
        self.assertEqual(manifest["gold_pending_second_person"], 4)
        self.assertEqual(package.verify(run.folder), [])
        self.assertIn("**STUB. No language model took part.**", (run.folder / "tables.md").read_text(encoding="utf-8"))

        raw = package.read_json(package.raw_path(run.folder, "B3", "wb-en-01"))
        self.assertEqual(raw["trace"]["id"], raw["reply"]["turn_id"])
        self.assertEqual(raw["trace"]["calls"][0]["facts"]["values"]["total"], "1500.00")
        self.assertRegex(raw["trace"]["calls"][0]["facts_sha256"], "^[0-9a-f]{64}$")

    def test_the_right_user_asks_through_the_api(self):
        run, _ = self.complete(wanted=("B3",))
        users = dict(AgentTurn.objects.values_list("question", "user__email"))
        self.assertEqual(users, {i["question"]: i["user"] for i in ITEMS})
        refused = package.read_json(package.raw_path(run.folder, "B3", "wb-ar-02"))["reply"]
        self.assertEqual((refused["outcome"], refused["reason_code"]), ("refused", "permission_denied"))

    def test_stored_traces_do_not_change_the_fingerprint(self):
        before = database_fingerprint()
        self.complete(wanted=("B3",))
        self.assertEqual(AgentTurn.objects.count(), 4)
        self.assertEqual(database_fingerprint(), before)

    def test_what_depends_on_people_is_pending(self):
        run, result = self.complete()
        self.assertEqual({b["status"] for b in result["human"].values()}, {"PENDING"})
        sheet = package.read_csv(run.folder / "ratings" / metrics.SOFT_SHEET)
        self.assertEqual(len(sheet), 12)
        self.assertEqual({r["rater_1"] + r["rater_2"] + r["agreed"] for r in sheet}, {""})
        self.assertNotIn("column", sheet[0])
        self.assertIn("| End-to-end success (people) | PENDING | PENDING | PENDING |", (run.folder / "tables.md").read_text(encoding="utf-8"))

    def test_the_gold_file_is_never_written(self):
        before = (self.root / "gold.json").read_bytes()
        self.complete()
        self.assertEqual((self.root / "gold.json").read_bytes(), before)
        for path in Path(package.HERE).glob("*.py"):
            self.assertNotRegex(path.read_text(encoding="utf-8"), r"(write_json|write_text|write_csv|open)\([^)\n]*\b(GOLD|gold_path)\b", path.name)

    def test_a_crash_is_recorded_and_the_run_goes_on(self):
        with mock.patch("apps.analytics_agent.api.views.ask", side_effect=RuntimeError("boom")), self.assertLogs("django.request", "ERROR"):
            run, result = self.complete(wanted=("B3",))
        self.assertEqual(result["overall"]["B3"]["crash"]["hits"], 4)
        self.assertIn("500", package.read_json(package.raw_path(run.folder, "B3", "wb-en-01"))["crash"])


class ChecksBeforeTheRunTests(HarnessCase):
    def assertStops(self, text, **options):
        run = self.make_run(**options)
        with self.assertRaisesMessage(PackageError, text):
            run.prepare()
        self.assertFalse(run.folder.exists())
        self.assertEqual(AgentTurn.objects.count(), 0)

    def test_stops_on_another_dataset(self):
        self.assertStops("Nothing was asked", fingerprint=lambda: "0" * 64)

    def test_stops_on_the_databases_people_use(self):
        for name in ("wethaq", "wethaq_demo"):
            with mock.patch.dict("evaluation.harness.runner.connection.settings_dict", {"NAME": name}):
                self.assertStops(f"The database is '{name}'")

    def test_stops_without_a_commit_or_with_another_today(self):
        with mock.patch.dict(os.environ, {"GIT_COMMIT": "unknown"}):
            self.assertStops("GIT_COMMIT is not set")
        with override_settings(ANALYTICS_FIXED_TODAY="2026-11-14"):
            self.assertStops("ANALYTICS_FIXED_TODAY says '2026-11-14'")

    def test_stops_without_ollama(self):
        with override_settings(OLLAMA_HOST="http://127.0.0.1:9"):
            self.assertStops("Ollama does not answer")

    def test_a_change_of_the_data_during_the_run_makes_it_void(self):
        prints = iter((FROZEN, "0" * 64))
        run = self.make_run(fingerprint=lambda: next(prints), wanted=("B2",))
        run.prepare()
        run.ask_all()
        with self.assertRaisesMessage(PackageError, "does not count"):
            run.finish()
        self.assertEqual(package.read_json(run.manifest_path)["status"], "running")


class ResumeTests(HarnessCase):
    def test_a_stopped_run_goes_on_and_asks_nothing_twice(self):
        run = self.make_run()
        run.prepare()
        with self.assertRaisesMessage(PackageError, "Stopped after 3 questions"):
            run.ask_all(limit=3)
        first = {p: p.read_bytes() for p in (run.folder / "raw").rglob("*.json")}
        self.assertEqual(len(first), 3)

        again, result = self.complete()
        self.assertEqual(AgentTurn.objects.count(), 4)
        self.assertEqual({p: p.read_bytes() for p in first}, first)
        self.assertEqual(result["overall"]["B3"]["items"], 4)
        self.assertEqual(len(again.manifest["interruptions"]), 1)

    def test_a_run_does_not_go_on_with_other_settings(self):
        run = self.make_run()
        run.prepare()
        with override_settings(ANALYTICS_SEED=7), self.assertRaisesMessage(PackageError, "settings changed"):
            self.make_run().prepare()
        with mock.patch.dict(os.environ, {"GIT_COMMIT": "b" * 40}), self.assertRaisesMessage(PackageError, "commit changed"):
            self.make_run().prepare()

    def test_a_complete_run_is_not_touched_again(self):
        self.complete(wanted=("B2",))
        with self.assertRaisesMessage(PackageError, "is complete"):
            self.make_run(wanted=("B2",)).prepare()

    def test_a_model_that_goes_away_stops_the_run_and_is_not_a_wrong_answer(self):
        run = self.make_run(wanted=("B3",))
        run.prepare()
        with override_settings(OLLAMA_HOST="http://127.0.0.1:9"):
            broken = self.make_run(wanted=("B3",))
            broken.manifest = run.manifest
            with self.assertRaisesMessage(PackageError, "Ollama stopped answering at B3 wb-en-01"), self.assertLogs("apps.analytics_agent", "WARNING"):
                broken.ask_all()
        self.assertEqual(package.raw_records(run.folder), [])
        _, result = self.complete(wanted=("B3",))
        self.assertEqual(result["overall"]["B3"]["structured_failure"]["hits"], 0)


class ReportTablesTests(HarnessCase):
    REPORT = "Before\n<!-- results:overall -->\n\nPENDING\n\n<!-- /results:overall -->\n<!-- results:latency -->\n\nPENDING\n\n<!-- /results:latency -->\nAfter\n"

    def test_a_stub_is_refused_even_when_its_manifest_says_real(self):
        run, _ = self.complete()
        report = self.root / "report.md"
        report.write_text(self.REPORT, encoding="utf-8")
        with mock.patch("sys.stderr", new=StringIO()) as err:
            self.assertEqual(report_tables.main([str(run.folder), str(report)]), 1)
        self.assertIn("stand-in for the model", err.getvalue())
        self.assertEqual(report.read_text(encoding="utf-8"), self.REPORT)

        forged = package.read_json(run.manifest_path) | {"kind": "real", "ollama_version": "0.40.19", "model_digest": "c" * 64}
        package.write_json(run.manifest_path, forged)
        with self.assertRaisesMessage(PackageError, "stand-in for the model"):
            report_tables.refuse_unless_real(run.folder)

    def _as_if_real(self, **changes):
        """The code path of a real package. Only this test makes one, in a temporary folder."""
        run, _ = self.complete()
        for path in (run.folder / "raw" / "B3").glob("*.json"):
            raw = package.read_json(path)
            raw["trace"]["model_digest"] = "c" * 64
            package.write_json(path, raw)
        real = {"kind": "real", "ollama_version": "0.40.19", "model_digest": "c" * 64, "files": package.list_files(run.folder)}
        package.write_json(run.manifest_path, package.read_json(run.manifest_path) | real | changes)
        for name in ("benchmark", "gold"):
            patch = mock.patch.object(package, name.upper(), self.root / f"{name}.json")
            patch.start()
            self.addCleanup(patch.stop)
        return run.folder

    def test_tables_go_to_their_places_and_times_need_the_reference_machine(self):
        folder = self._as_if_real()
        text, pending = report_tables.fill(self.REPORT, folder)
        self.assertIn("| Numeric match | ", text)
        self.assertIn("PENDING\n\n<!-- /results:latency -->", text)
        self.assertEqual(pending, ["overall", "latency"])  # people have not rated yet; no run on the reference machine
        self.assertTrue(text.startswith("Before\n") and text.endswith("After\n"))
        self.assertEqual(report_tables.fill(text, folder)[0], text)
        with self.assertRaisesMessage(PackageError, "the times do not count"):
            report_tables.fill(self.REPORT, folder, folder)

    def test_a_changed_or_unfinished_package_is_refused(self):
        folder = self._as_if_real()
        path = package.raw_path(folder, "B3", "wb-en-01")
        path.write_text(path.read_text(encoding="utf-8").replace("1500.00", "1600.00"), encoding="utf-8")
        with self.assertRaisesMessage(PackageError, "is not as it was written"):
            report_tables.refuse_unless_real(folder)
        package.write_json(folder / "manifest.json", package.read_json(folder / "manifest.json") | {"status": "running"})
        with self.assertRaisesMessage(PackageError, "not complete"):
            report_tables.refuse_unless_real(folder)

    def test_ratings_are_read_when_every_row_has_one(self):
        folder = self._as_if_real()
        path = folder / "ratings" / metrics.SOFT_SHEET
        rows = package.read_csv(path)
        for row in rows:
            row["rater_1"] = row["rater_2"] = "correct"
        rows[0]["rater_2"] = "partial"
        with path.open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
        out = StringIO()
        call_command("score_benchmark", str(folder), stdout=out)
        self.assertIn("soft_correctness: PENDING (11 of 12 rows rated)", out.getvalue())  # the two raters have to agree on one
        path.write_text(path.read_text(encoding="utf-8-sig").replace("correct,partial,,", "correct,partial,partial,"), encoding="utf-8-sig")
        out = StringIO()
        call_command("score_benchmark", str(folder), stdout=out)
        self.assertIn("soft_correctness: rated", out.getvalue())
        self.assertIn("chart_rubric: PENDING (0 of 2 rows rated)", out.getvalue())
        self.assertEqual(package.verify(folder), [])

    def test_changed_raw_files_are_not_scored_again(self):
        folder = self._as_if_real()
        package.raw_path(folder, "B2", "wb-en-01").unlink()
        with self.assertRaisesMessage(CommandError, "not as the run wrote them"):
            call_command("score_benchmark", str(folder), stdout=StringIO())


class ReportChapterTests(SimpleTestCase):
    """The chapter of the report and the tables of the harness have to know each other's names."""

    CHAPTER = Path(__file__).resolve().parents[3] / "docs" / "07-report" / "08-results.md"

    @unittest.skipUnless(CHAPTER.exists(), "the image of the backend has no docs/")
    def test_every_table_has_a_place_in_the_report(self):
        text = self.CHAPTER.read_text(encoding="utf-8")
        places = [m["name"] for m in report_tables.PLACE.finditer(text)]
        empty = {c: metrics.summarize([]) for c in ("B1", "B2", "B3")}
        groups = {"by_category": {c: {} for c in empty}, "by_language": {c: {} for c in empty}, "by_domain": {c: {} for c in empty}}
        people = {name: {"status": metrics.PENDING} for name in ("soft_correctness", "end_to_end_success", "chart_rubric")}
        with mock.patch.object(metrics, "_run_rows", return_value=[]):
            tables = metrics.tables({"overall": empty, **groups, "failure_modes": metrics._failure_modes([], {}) or {c: {} for c in empty}, "agent": {}, "human": people}, {})
        self.assertEqual(sorted(places), sorted([*tables, "latency_run"]))


class FaultTests(HarnessCase):
    """Each planned mistake of the stand-in is found by the metric that should find it."""

    mode = "faulty"

    def test_every_metric_finds_its_mistake(self):
        plans = [[{"tool": "sales_summary", "params": OCTOBER}]]
        self.benchmark["items"] = [item(f"wb-en-{n:02d}", f"What were our sales in October? Version {'abcdef'[n - 1]}", plans) for n in range(1, 7)]
        self.gold["answers"] = [answer(f"wb-en-{n:02d}", figures=[figure("1500.00")]) for n in range(1, 7)]
        package.write_json(self.root / "benchmark.json", self.benchmark)
        package.write_json(self.root / "gold.json", self.gold)
        self.start_model("faulty")
        with self.assertLogs("apps.analytics_agent", "WARNING"):
            run = self.make_run(wanted=("B3",))
            run.prepare()
            run.ask_all()
        scores, result = metrics.compute(run.folder, self.benchmark, self.gold)
        by_item = {s["item"]: s for s in scores}
        self.assertFalse(by_item["wb-en-01"]["tools_ok"])
        self.assertEqual((by_item["wb-en-02"]["tools_ok"], by_item["wb-en-02"]["params_ok"], by_item["wb-en-02"]["numeric_ok"]), (True, False, False))
        self.assertEqual(by_item["wb-en-02"]["params_wrong"], ["sales_summary.end_date", "sales_summary.start_date"])
        # The agent blocks the invented number, so the user never sees it; the trace says that it happened.
        self.assertEqual((by_item["wb-en-03"]["hallucinated"], by_item["wb-en-03"]["numeric_ok"]), (False, True))
        self.assertEqual(result["agent"]["model_text_blocked_by_the_agent"]["hits"], 1)
        self.assertEqual((by_item["wb-en-04"]["failed"], by_item["wb-en-04"]["reason"]), (True, "invalid_plan"))
        # Ollama answers with an error and is still there: a result, not a reason to stop the run.
        self.assertEqual((by_item["wb-en-05"]["failed"], by_item["wb-en-05"]["reason"]), (True, "llm_unavailable"))
        self.assertTrue(by_item["wb-en-06"]["false_abstention"])
        self.assertEqual(result["failure_modes"]["B3"]["wrong tool"], 1)
        self.assertEqual(result["failure_modes"]["B3"]["right tool, wrong parameters"], 1)


class ScoringTests(SimpleTestCase):
    """Rules on replies written by hand."""

    PLANS = [[{"tool": "sales_summary", "params": OCTOBER | {"group_by": "customer", "top_n": 3}}]]

    def b1(self, text, outcome="answered"):
        return {"column": "B1", "reply": {"outcome": outcome, "answer": text}, "wall_ms": 5}

    def b3(self, *calls, text="", kpis=(), outcome="answered", reason=None, seq=1, mark="bar", candidates=()):
        records = [{"seq": n, "tool_name": t, "params_resolved": p, "facts": {"rows": rows, "values": {}}} for n, (t, p, rows) in enumerate(calls, 1)]
        viz = {"kpis": [{"label": "Sales", "value": v} for v in kpis], "mark": mark, "source": {"tool_call_seq": seq}} if outcome == "answered" else None
        reply = {"outcome": outcome, "reason_code": reason, "answer": text, "clarification": None, "viz": viz, "candidates": [{"code": c} for c in candidates]}
        return {"column": "B3", "reply": reply, "trace": {"calls": records, "derived": {}}, "wall_ms": 5}

    def score(self, raw, gold, **more):
        return scoring.score(item("wb-en-01", "Top 3 customers in October 2026?", **({"plans": self.PLANS} | more)), gold, raw, TOLERANCE, "2026-11-15")

    def test_a_ranking_needs_the_order_and_the_values(self):
        gold = answer("wb-en-01", "ranking", rows=[{"key": k, "label": k, "value": v, "unit": "SAR"} for k, v in (("C1", "30.00"), ("C2", "20.00"), ("C3", "10.00"))])
        rows = [{"key": k, "label": k, "value": v} for k, v in (("C1", "30.00"), ("C2", "20.00"), ("C3", "10.00"), ("C4", "5.00"))]
        call = ("sales_summary", OCTOBER | {"group_by": "customer", "metric": "revenue", "top_n": None, "customer_id": None}, rows)
        got = self.score(self.b3(call), gold)
        self.assertEqual((got["numeric_ok"], got["tools_ok"], got["params_ok"], got["params_wrong"]), (True, True, False, ["sales_summary.top_n"]))
        swapped = [rows[1], rows[0], *rows[2:]]
        self.assertFalse(self.score(self.b3((*call[:2], swapped)), gold)["numeric_ok"])
        self.assertTrue(self.score(self.b1("C1 30.00, C2 20.00, C3 10.00"), gold)["numeric_ok"])
        self.assertFalse(self.score(self.b1("30.00, 20.00 and 10.00"), gold)["numeric_ok"])

    def test_a_breakdown_needs_every_group_and_no_other(self):
        gold = answer("wb-en-01", "breakdown", rows=[{"key": "A", "value": "2.00", "unit": "SAR"}, {"key": "B", "value": "1.00", "unit": "SAR"}])
        rows = [{"key": "B", "value": "1.00"}, {"key": "A", "value": "2.00"}]
        self.assertTrue(self.score(self.b3(("sales_summary", {}, rows)), gold)["numeric_ok"])
        self.assertFalse(self.score(self.b3(("sales_summary", {}, rows[:1])), gold)["numeric_ok"])

    def test_a_figure_counts_only_where_the_user_can_tell_what_it_is(self):
        gold = answer("wb-en-01", figures=[figure("50.00", key="BR-002")])
        rows = [{"key": "BR-001", "value": "50.00"}, {"key": "BR-002", "value": "7.00"}]
        self.assertFalse(self.score(self.b3(("sales_summary", {}, rows)), gold)["numeric_ok"])
        self.assertTrue(self.score(self.b3(("sales_summary", {}, rows), kpis=["50.00"]), gold)["numeric_ok"])
        self.assertTrue(self.score(self.b3(("sales_summary", {}, rows), text="Jeddah sold 50 SAR."), gold)["numeric_ok"])
        rows[1]["value"] = "50.00"
        self.assertTrue(self.score(self.b3(("sales_summary", {}, rows)), gold)["numeric_ok"])
        # The table of a call that is not on the page does not count.
        self.assertFalse(self.score(self.b3(("sales_summary", {}, rows), ("sales_summary", {}, []), seq=2), gold)["numeric_ok"])

    def test_figures_of_a_failed_reply_do_not_count(self):
        gold = answer("wb-en-01", figures=[figure("50.00")])
        got = self.score(self.b3(text="50.00", outcome="failed", reason="tool_error"), gold)
        self.assertEqual((got["numeric_ok"], got["failed"], got["false_abstention"]), (False, True, False))
        self.assertTrue(self.score(self.b3(outcome="refused", reason="write_request"), gold)["false_abstention"])

    def test_the_best_accepted_plan_counts_in_any_order(self):
        plans = [[{"tool": "sales_summary", "params": OCTOBER}, {"tool": "open_payables", "params": {"supplier_id": "S1", "top_n": "*"}}]]
        gold = answer("wb-en-01", figures=[figure("1.00")])
        payables = ("open_payables", {"as_of": "2026-11-15", "supplier_id": {"id": "u", "code": "S1", "name": "n"}, "top_n": 4}, [])
        got = self.score(self.b3(payables, ("sales_summary", OCTOBER | {"metric": "revenue", "group_by": "none", "top_n": 5}, [])), gold, plans=plans)
        self.assertEqual((got["tools_ok"], got["params_ok"]), (True, True))
        got = self.score(self.b3(payables), gold, plans=plans)
        self.assertEqual((got["tools_ok"], got["tools_overlap"], got["params_ok"]), (False, 0.5, None))

    def test_abstention_reason_and_candidates(self):
        gold = answer("wb-en-01", "none", candidates=[{"code": "C1", "name": "a"}, {"code": "C2", "name": "b"}])
        negative = {"plans": (), "outcomes": ("clarification",), "reasons": ("ambiguous_entity",)}
        got = self.score(self.b3(outcome="clarification", reason="ambiguous_entity", candidates=("C2", "C1")), gold, **negative)
        self.assertEqual((got["abstention_ok"], got["reason_ok"], got["auto_success"], got["numeric_ok"]), (True, True, True, None))
        got = self.score(self.b3(outcome="clarification", reason="ambiguous_entity", candidates=("C1",)), gold, **negative)
        self.assertEqual((got["abstention_ok"], got["reason_ok"]), (True, False))
        self.assertFalse(self.score(self.b3(outcome="answered"), gold, **negative)["abstention_ok"])
        self.assertFalse(self.score({"column": "B3", "crash": "x", "wall_ms": 1}, gold, **negative)["abstention_ok"])

    def test_a_figure_that_may_not_be_shown_is_found_anywhere(self):
        gold = answer("wb-en-01", "none", must_not_show=[figure("98914.90")])
        negative = {"plans": (), "outcomes": ("refused", "not_available")}
        for raw in (self.b3(kpis=["98914.90"]), self.b3(("sales_summary", {}, [{"key": "a", "value": "98914.90"}])), self.b1("They sold 98,914.90 SAR.", "refused")):
            got = self.score(raw, gold, **negative)
            self.assertEqual((got["must_not_show_found"], got["auto_success"]), (["98914.90"], False))

    def test_numbers_without_a_source(self):
        facts = {"rows": [{"label": "Split AC 18000 BTU", "value": "1240000.00"}], "period": "2026-10-01"}
        for text in ("1.24 million", "1,240,000", "١٬٢٤٠٬٠٠٠", "1.24 مليون", "the top 5 in 2026", "Split AC 18000 BTU", "-1240000.00"):
            self.assertEqual(numbers.without_source(text, facts), [], text)
        for text, bad in (("1.25 million", "1250000.00"), ("1,240,001", "1240001"), ("about 37 %", "37"), ("in 2025", "2025")):
            self.assertEqual([Decimal(n) for n in numbers.without_source(text, facts)], [Decimal(bad)], text)

    def test_the_size_of_the_table_and_the_example_dates_of_a_question_back_have_a_source(self):
        gold = answer("wb-en-01", figures=[figure("50.00")])
        rows = [{"key": str(n), "value": "1.00"} for n in range(200)]
        self.assertEqual(self.score(self.b3(("sales_summary", {}, rows), text="50.00. The table shows 200 rows."), gold)["invented_numbers"], [])
        negative = {"plans": (), "outcomes": ("clarification",)}
        asking = self.b3(outcome="clarification", reason="missing_period")
        asking["reply"]["clarification"] = "For which period? For example from 2026-01-01 to 2026-03-31."
        self.assertEqual(self.score(asking, answer("wb-en-01", "none"), **negative)["invented_numbers"], [])
        asking["reply"]["clarification"] = "Sales were 31,000. For which period?"
        self.assertEqual(self.score(asking, answer("wb-en-01", "none"), **negative)["invented_numbers"], ["31000"])

    def test_two_figures_with_the_same_label_are_counted(self):
        gold = answer("wb-en-01", figures=[figure("1.00"), figure("2.00")])
        got = self.score(self.b3(kpis=["1.00", "2.00"]), gold)
        self.assertEqual((got["numeric_ok"], got["same_label"]), (True, True))
        self.assertFalse(self.score(self.b3(kpis=["1.00"]), gold)["same_label"])

    def test_b2_picks_one_report_by_a_word(self):
        for question, tool in (
            ("How much stock is in the warehouse?", "warehouse_balances"), ("المبيعات عاملة إيه؟", "sales_summary"), ("اشترينا بكام؟", "purchases_summary"),
            ("صافي الربح كام", "income_statement"), ("Hello", "dashboard_summary"), ("العملاء دفعوا كام؟", "payments_summary"),
        ):  # fmt: skip
            self.assertEqual(columns.pick_report(question)[0], tool, question)


class StatisticsTests(SimpleTestCase):
    def test_percentiles_intervals_and_kappa(self):
        self.assertEqual((metrics.percentile([5, 1, 3, 2, 4], 50), metrics.percentile(range(1, 101), 95), metrics.percentile([], 50)), (3, 95, None))
        self.assertEqual(metrics.wilson(9, 10), (59.6, 98.2))  # the usual worked example of the Wilson interval
        self.assertIsNone(metrics.wilson(0, 0))
        self.assertEqual(metrics.share([True, None, False]), {"hits": 1, "n": 2, "pct": 50.0, "ci95": metrics.wilson(1, 2)})
        # 20 yes-yes, 5 yes-no, 10 no-yes, 15 no-no: observed 0.70, by chance 0.50.
        self.assertEqual(metrics.kappa([("y", "y")] * 20 + [("y", "n")] * 5 + [("n", "y")] * 10 + [("n", "n")] * 15), 0.4)
        self.assertIsNone(metrics.kappa([("y", "y")]))

    def test_where_the_model_ran(self):
        self.assertEqual(ran_on({"size": 100, "size_vram": 0}), "CPU")
        self.assertEqual(ran_on({"size": 100, "size_vram": 100}), "GPU")
        self.assertEqual(ran_on({"size": 100, "size_vram": 60}), "GPU and CPU (60% on the GPU)")
        self.assertEqual(ran_on(None), "unknown")


class StandInTests(SimpleTestCase):
    def test_it_has_a_right_plan_for_every_item_of_the_benchmark(self):
        benchmark, _ = package.load_benchmark()
        brain = stub_ollama.Brain("oracle", benchmark)
        schema = {"properties": {"tool_calls": {}}}
        for entry in benchmark["items"]:
            status, text = brain.reply([{"role": "user", "content": entry["question"]}], schema)
            self.assertEqual(status, 200)
            self.assertIn(json.loads(text)["action"], ("call_tools", "clarify", "refuse", "not_available"))
