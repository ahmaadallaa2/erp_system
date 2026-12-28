"""One run of the benchmark: checks, the three columns, and the package (FR-31, FR-32, proposal §8.9)."""

import importlib.metadata
import os
import re
from pathlib import Path

import httpx
from django.conf import settings
from django.db import connection

from apps.analytics_agent.agent.llm_client import OllamaClient
from apps.analytics_agent.agent.prompts import PROMPT_VERSION
from apps.analytics_agent.conf import get_config
from apps.analytics_agent.errors import LLMError
from evaluation.harness import columns, metrics, package
from evaluation.harness.package import PackageError
from evaluation.synthetic import snapshot
from evaluation.synthetic.config import datasets_root
from evaluation.synthetic.manifest import read_manifest

SHARED_DATABASES = {"wethaq", "wethaq_demo"}
RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{2,60}$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
# What must be equal for a stopped run to go on. Anything else would mix two experiments in one table.
IDENTITY = (
    "schema_version", "kind", "commit", "dataset_id", "fingerprint_before", "benchmark_sha256", "gold_sha256", "model", "model_digest",
    "ollama_version", "settings", "prompt_version", "b1_prompt_version", "b2_version", "model_ran_on", "reference_machine",
)  # fmt: skip


def database_fingerprint() -> str:
    return snapshot.fingerprint(snapshot.build_snapshots())


class Ollama:
    """What the server says about itself, for the manifest."""

    def __init__(self, config):
        self.config = config

    def _get(self, path):
        try:
            reply = httpx.get(self.config.ollama_host + path, timeout=10)
            reply.raise_for_status()
            return reply.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise PackageError(f"Ollama does not answer at {self.config.ollama_host}{path}: {exc}") from exc

    def version(self) -> str:
        return self._get("/api/version")["version"]

    def digest(self) -> str:
        found = next((m["digest"] for m in self._get("/api/tags")["models"] if m["name"] == self.config.model), None)
        if not found:
            raise PackageError(f"Ollama has no model {self.config.model}. Pull it first: ollama pull {self.config.model}")
        return found

    def loaded(self) -> dict | None:
        """Size of the loaded model and how much of it is on a GPU."""
        return next(({k: m.get(k) for k in ("name", "size", "size_vram", "context_length")} for m in self._get("/api/ps")["models"] if m["name"] == self.config.model), None)

    def warm_up(self) -> None:
        """Loads the model, so the first question does not pay for it."""
        try:
            OllamaClient(self.config).chat([{"role": "user", "content": "Say: ready."}], schema=None, timeout_s=600)
        except LLMError as exc:
            raise PackageError(f"The model does not answer: {exc.code} {exc}") from exc


def ran_on(loaded) -> str:
    if not loaded or not loaded.get("size"):
        return "unknown"
    on_gpu = (loaded.get("size_vram") or 0) / loaded["size"]
    return "CPU" if on_gpu == 0 else "GPU" if on_gpu >= 0.99 else f"GPU and CPU ({on_gpu:.0%} on the GPU)"


class Run:
    def __init__(self, folder: Path, *, wanted=("B1", "B2", "B3"), hardware_note="", reference_machine=False, say=print, benchmark=None, gold=None, fingerprint=database_fingerprint):
        self.folder, self.wanted = folder, tuple(wanted)
        self.note, self.reference_machine = hardware_note, reference_machine
        self.say, self.fingerprint = say, fingerprint
        self.benchmark_path, self.gold_path = benchmark or package.BENCHMARK, gold or package.GOLD
        self.benchmark, self.gold = package.load_benchmark(self.benchmark_path, self.gold_path)
        self.config = get_config()
        self.manifest_path = folder / "manifest.json"
        self.manifest = {}

    # ---- Before the first question ----

    def _check_environment(self) -> tuple[str, str]:
        name = connection.settings_dict["NAME"]
        if name in SHARED_DATABASES:
            raise PackageError(f"The database is '{name}', which people use. Run on the frozen dataset: DB_NAME=wethaq_syn")
        commit = os.environ.get("GIT_COMMIT", "")
        if not COMMIT.match(commit):
            raise PackageError("GIT_COMMIT is not set to the 40 characters of the evaluated commit, so nobody could repeat this run.")
        dataset_id = self.benchmark["dataset_id"]
        dataset = read_manifest(datasets_root() / dataset_id)
        for where, day in (("ANALYTICS_FIXED_TODAY", settings.ANALYTICS_FIXED_TODAY), ("the benchmark", self.benchmark["today"])):
            if day != dataset["fixed_today"]:
                raise PackageError(f"The dataset ends on {dataset['fixed_today']}, and {where} says '{day}'.")
        if settings.DEBUG:
            raise PackageError("DEBUG is on: it keeps every query in memory and slows the run down. Set DEBUG=False.")
        return commit, dataset["fingerprint_sha256"]

    def _describe(self, commit, fingerprint) -> dict:
        ollama = Ollama(self.config)
        version, digest = ollama.version(), ollama.digest()
        self.say("Loading the model…")
        ollama.warm_up()
        loaded = ollama.loaded()
        # The stand-in names itself in its version and in its digest. Either one is enough to mark the package.
        stub = "stub" in version.lower() or "stub" in digest.lower()
        where = "stand-in, no model" if stub else ran_on(loaded)
        return {
            "schema_version": package.SCHEMA_VERSION,
            "kind": "stub" if stub else "real",
            "status": "running",
            "commit": commit,
            "dataset_id": self.benchmark["dataset_id"],
            "fingerprint_before": fingerprint,
            "fingerprint_after": None,
            "benchmark_version": self.benchmark["version"],
            "benchmark_sha256": package.sha256(self.benchmark_path),
            "gold_sha256": package.sha256(self.gold_path),
            "gold_pending_second_person": sum(a["second_person_check"] == "pending" for a in self.gold["answers"]),
            "items": len(self.benchmark["items"]),
            "columns": list(self.wanted),
            "model": self.config.model,
            "model_digest": digest,
            "ollama_version": version,
            "ollama_ps": loaded,
            "settings": {
                "temperature": 0,
                "think": False,
                "seed": self.config.seed,
                "num_ctx": self.config.num_ctx,
                "fixed_today": str(self.config.fixed_today),
                "timezone": str(self.config.tz),
                "max_tool_calls": self.config.max_tool_calls,
                "max_plan_calls": self.config.max_plan_calls,
                "timeouts_s": [self.config.tool_timeout_s, self.config.llm_timeout_s, self.config.question_timeout_s],
            },
            "prompt_version": PROMPT_VERSION,
            "b1_prompt_version": columns.B1_PROMPT_VERSION,
            "b2_version": columns.B2_VERSION,
            "hardware": package.hardware(),
            "hardware_note": self.note,
            "model_ran_on": where,
            "reference_machine": self.reference_machine,
            # NFR-12: only the machine of the demo counts, and only without a GPU.
            "latency_is_evidence": not stub and self.reference_machine and where == "CPU",
            "versions": {
                "python": package.platform.python_version(),
                "postgres": connection.pg_version,
                **{n: importlib.metadata.version(n) for n in ("django", "djangorestframework", "pydantic", "ollama", "httpx")},
            },
            "started_at": package.now(),
            "finished_at": None,
            "interruptions": [],
            "files": {},
        }

    def prepare(self) -> None:
        commit, expected = self._check_environment()
        self.say("Reading the fingerprint of the database…")
        found = self.fingerprint()
        if found != expected:
            raise PackageError(f"The database is not {self.benchmark['dataset_id']}: fingerprint {found}, expected {expected}. Restore the frozen dump. Nothing was asked.")
        self.say(f"Fingerprint {found[:16]}… is the frozen one.")
        fresh = self._describe(commit, found)
        if self.manifest_path.exists():
            old = package.read_json(self.manifest_path)
            if old["status"] == "complete":
                raise PackageError(f"{self.folder} is complete. Choose another run id, or use score_benchmark to write its tables again.")
            differ = [k for k in IDENTITY if old[k] != fresh[k]]
            if differ or set(old["columns"]) != set(self.wanted):
                raise PackageError(f"{self.folder} cannot go on: {', '.join(differ) or 'columns'} changed since it was started. Use another run id.")
            old["interruptions"].append({"resumed_at": fresh["started_at"], "why": "started again"})
            fresh = old
            self.say(f"Going on with {self.folder.name}: {len(package.raw_records(self.folder))} replies are there already.")
        self.manifest = fresh
        self._save()

    def _save(self):
        package.write_json(self.manifest_path, self.manifest)

    # ---- The questions ----

    def ask_all(self, limit=None) -> None:
        todo = [(c, i) for c in self.wanted for i in self.benchmark["items"]]
        open_ = [(c, i) for c, i in todo if not package.raw_path(self.folder, c, i["id"]).exists()]
        done = len(todo) - len(open_)
        for column, item in open_[:limit]:
            started = package.now()
            try:
                raw = columns.COLUMNS[column](item, self.config)
            except columns.ModelGone as exc:
                self.manifest["interruptions"].append({"at": started, "column": column, "item": item["id"], "why": str(exc)[:300]})
                self._save()
                raise PackageError(f"Ollama stopped answering at {column} {item['id']}: {exc}. This question was not saved. Run the same command again to go on.") from exc
            package.write_json(package.raw_path(self.folder, column, item["id"]), {"item": item["id"], "column": column, "user": item["user"], "question": item["question"], "started_at": started, **raw})
            done += 1
            outcome = "CRASH" if raw.get("crash") else raw.get("outcome") or raw["reply"]["outcome"]
            self.say(f"[{done}/{len(todo)}] {column} {item['id']} {outcome} {raw['wall_ms'] / 1000:.1f} s")
        if limit is not None and len(open_) > limit:
            raise PackageError(f"Stopped after {limit} questions, as asked. Run the same command again to go on.")

    # ---- After the last one ----

    def finish(self) -> dict:
        self.say("Reading the fingerprint again…")
        after = self.fingerprint()
        self.manifest["fingerprint_after"] = after
        if after != self.manifest["fingerprint_before"]:
            self._save()
            raise PackageError("The fingerprint changed during the run: somebody wrote into the database. This run does not count.")
        if package.sha256(self.gold_path) != self.manifest["gold_sha256"]:
            raise PackageError("The gold answers changed during the run. This run does not count (FR-33).")
        self.manifest |= {"status": "complete", "finished_at": package.now()}
        result = write_tables(self.folder, self.manifest, self.benchmark, self.gold)
        self.manifest["files"] = package.list_files(self.folder)
        self._save()
        return result


SCORE_FIELDS = [
    "column", "item", "language", "category", "domain", "difficulty", "expects_answer", "outcome", "reason", "auto_success", "numeric_ok", "figures_found",
    "tools_ok", "tools_overlap", "params_ok", "params_share", "params_wrong", "abstention_ok", "reason_ok", "false_abstention", "viz_ok", "hallucinated",
    "invented_numbers", "must_not_show_found", "same_label", "failed", "crash", "wall_ms", "llm_ms", "tool_ms",
]  # fmt: skip


def write_tables(folder: Path, manifest: dict, benchmark: dict, gold: dict) -> dict:
    """Scores, metrics and tables from the raw files, and the empty rating sheets where there are none yet."""
    scores, result = metrics.compute(folder, benchmark, gold)
    metrics.write_sheets(folder, benchmark, gold, scores)
    result["human"] = metrics.human(folder, scores)
    lists = lambda s: {k: " ".join(v) if isinstance(v, list) else v for k, v in s.items()}  # noqa: E731
    package.write_csv(folder / "scores.csv", [lists(s) for s in scores], SCORE_FIELDS)
    package.write_json(folder / "metrics.json", {"kind": manifest["kind"], **result})
    (folder / "tables.md").write_text(metrics.as_markdown(result, manifest), encoding="utf-8")
    return result
