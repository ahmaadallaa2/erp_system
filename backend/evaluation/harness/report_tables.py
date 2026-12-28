"""Puts the tables of a package into the report. It refuses a package that is not a complete run of the real model.

    python -m evaluation.harness.report_tables <package> ../docs/07-report/08-results.md

The report has a place for each table, between two lines:

    <!-- results:overall -->
    PENDING
    <!-- /results:overall -->

Times come only from a run whose latency counts (`--latency <package>`, NFR-12). Without one, that table stays PENDING.
"""

import argparse
import re
import sys
from pathlib import Path

from evaluation.harness import metrics, package

PLACE = re.compile(r"(<!-- results:(?P<name>[a-z_]+) -->\n)(?P<body>.*?)(<!-- /results:(?P=name) -->)", re.S)
LATENCY = ("latency", "latency_run")


def refuse_unless_real(folder: Path) -> dict:
    """The manifest of a package that may be quoted."""
    if not (folder / "manifest.json").exists():
        raise package.PackageError(f"{folder} is not a results package")
    manifest = package.read_json(folder / "manifest.json")
    digests = {r["trace"]["model_digest"] for r in package.raw_records(folder) if r.get("trace")}
    marked = "stub" in f"{manifest['kind']} {manifest['ollama_version']} {manifest['model_digest']}".lower() or any("stub" in (d or "").lower() for d in digests)
    if manifest["kind"] != "real" or marked:
        raise package.PackageError(f"{folder.name} was made with the stand-in for the model. It is not a result and does not go into the report.")
    if manifest["status"] != "complete":
        raise package.PackageError(f"{folder.name} is not complete.")
    if manifest["fingerprint_after"] != manifest["fingerprint_before"]:
        raise package.PackageError(f"{folder.name}: the dataset was not the same after the run.")
    changed = package.verify(folder)
    if changed:
        raise package.PackageError(f"{folder.name} is not as it was written. Changed: {', '.join(changed[:5])}")
    return manifest


def _parts(folder: Path) -> tuple[dict, dict]:
    manifest = refuse_unless_real(folder)
    benchmark, gold = package.load_benchmark()
    if package.sha256(package.BENCHMARK) != manifest["benchmark_sha256"]:
        raise package.PackageError("The benchmark is not the one of this run any more.")
    _, result = metrics.compute(folder, benchmark, gold)
    return metrics.tables(result, manifest), manifest


def fill(text: str, folder: Path, latency: Path | None = None) -> tuple[str, list[str]]:
    """The text with the tables in their places, and the names of those that stay pending."""
    parts, manifest = _parts(folder)
    source = f"Source: package `{folder.name}`, commit `{manifest['commit'][:12]}`, {manifest['model']}."
    given = {k: f"{v}\n\n{source}" for k, v in parts.items() if k != "latency"}
    if latency:
        times, timed = _parts(latency)
        if not timed["latency_is_evidence"]:
            raise package.PackageError(f"{latency.name}: the times do not count. The run must be on the reference machine, on its CPU, with --reference-machine.")
        note = f"Source: package `{latency.name}`, commit `{timed['commit'][:12]}`, {timed['model']}."
        given |= {"latency": f"{times['latency']}\n\n{note}", "latency_run": f"{times['run']}\n\n{note}"}
    pending = []

    def put(match):
        name = match["name"]
        if name not in given:
            pending.append(name)
            return match[0]
        if metrics.PENDING in given[name]:
            pending.append(name)
        return f"{match[1]}\n{given[name]}\n\n{match[4]}"

    return PLACE.sub(put, text), pending


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("package", type=Path)
    parser.add_argument("report", type=Path)
    parser.add_argument("--latency", type=Path, help="the package of the run on the reference machine")
    args = parser.parse_args(argv)
    try:
        text, pending = fill(args.report.read_text(encoding="utf-8"), args.package, args.latency)
    except package.PackageError as exc:
        print(f"Refused: {exc}", file=sys.stderr)
        return 1
    args.report.write_text(text, encoding="utf-8")
    print(f"{args.report} is filled. Still pending: {', '.join(pending) or 'nothing'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
