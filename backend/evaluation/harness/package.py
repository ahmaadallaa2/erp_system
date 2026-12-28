"""The results package: one folder for each run (FR-31, architecture §8 and OI-03).

    <run>/
      manifest.json          what was run, on what, and the SHA-256 of every other file
      raw/<column>/<item>.json   reply, stored trace and timings of each question, as they came
      scores.csv             one row for each item and column
      metrics.json           the figures of tables.md
      tables.md              the metric tables
      ratings/               sheets for people to fill in
"""

import csv
import hashlib
import json
import os
import platform
import subprocess
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
BENCHMARK = HERE.parent / "benchmark" / "benchmark.json"
GOLD = HERE.parent / "benchmark" / "gold" / "gold_answers.json"
SCHEMA_VERSION = "1.0"


class PackageError(RuntimeError):
    pass


def now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path: Path, data) -> None:
    """All or nothing: a run that is stopped in the middle of a write leaves no half file behind."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(path.suffix + ".part")
    part.write_text(json.dumps(data, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    os.replace(part, path)


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_benchmark(benchmark=None, gold=None) -> tuple[dict, dict]:
    return read_json(benchmark or BENCHMARK), read_json(gold or GOLD)


def raw_path(folder: Path, column: str, item_id: str) -> Path:
    return folder / "raw" / column / f"{item_id}.json"


def raw_records(folder: Path) -> list[dict]:
    return [read_json(p) for p in sorted((folder / "raw").glob("*/*.json"))]


def write_csv(path: Path, rows: list[dict], names: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as handle:  # the mark lets Excel read the Arabic
        writer = csv.DictWriter(handle, names, extrasaction="ignore", lineterminator="\n")  # git keeps LF, and the hashes must survive a commit
        writer.writeheader()
        writer.writerows(rows)


def read_csv(path: Path) -> list[dict]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def list_files(folder: Path) -> dict[str, str]:
    """SHA-256 of every file but the manifest. The ratings are left out: people write them after the run."""
    files = (p for p in sorted(folder.rglob("*")) if p.is_file() and p.name != "manifest.json" and p.suffix != ".part")
    return {str(p.relative_to(folder)): sha256(p) for p in files if p.relative_to(folder).parts[0] != "ratings"}


def verify(folder: Path) -> list[str]:
    """What differs from the manifest."""
    recorded = read_json(folder / "manifest.json").get("files", {})
    found = list_files(folder)
    return sorted(n for n in set(recorded) | set(found) if recorded.get(n) != found.get(n))


def _first_line(path, start) -> str | None:
    try:
        with open(path, encoding="utf-8") as handle:
            return next((line.partition(":")[2].strip() for line in handle if line.startswith(start)), None)
    except OSError:
        return None


def hardware() -> dict:
    """The machine of this process. Where Ollama runs elsewhere, `ollama_ps` of the manifest speaks for that one."""
    cpu = _first_line("/proc/cpuinfo", "model name") or platform.processor()
    if platform.system() == "Darwin":
        done = subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True, text=True)
        cpu = done.stdout.strip() or cpu
    try:
        ram = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30
    except (ValueError, OSError):
        ram = 0
    return {"system": platform.platform(), "machine": platform.machine(), "cpu": cpu, "cores": os.cpu_count(), "ram_gib": round(ram, 1)}
