"""Writes the coverage map and the review sheet from the benchmark and the gold answers.

    python evaluation/benchmark/build_docs.py            # fails when a file is out of date
    python evaluation/benchmark/build_docs.py --write
"""

import argparse
import csv
import io
import json
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
COVERAGE = HERE / "COVERAGE.md"
SHEET = HERE / "review" / "review_sheet.csv"


def load():
    benchmark = json.loads((HERE / "benchmark.json").read_text(encoding="utf-8"))
    gold = json.loads((HERE / "gold" / "gold_answers.json").read_text(encoding="utf-8"))
    return benchmark, {a["id"]: a for a in gold["answers"]}


def _count_table(title, items, keys) -> list[str]:
    """`keys(item)` gives the values an item counts for; one item may count for several."""
    counts = Counter((k, i["language"]) for i in items for k in keys(i))
    names = sorted({k for k, _ in counts}, key=lambda k: (-counts[k, "ar"] - counts[k, "en"], k))
    lines = [f"## {title}", "", f"| {title.removeprefix('By ').capitalize()} | Arabic | English | All |", "| --- | --- | --- | --- |"]
    return [*lines, *(f"| `{k}` | {counts[k, 'ar']} | {counts[k, 'en']} | {counts[k, 'ar'] + counts[k, 'en']} |" for k in names), ""]


def coverage(benchmark) -> str:
    items = benchmark["items"]
    usual = lambda i: sorted({c["tool"] for c in (i["expected"]["tool_plans"] or [[]])[0]})  # noqa: E731
    cross = Counter((i["category"], i["domain"]) for i in items)
    domains = sorted({i["domain"] for i in items})
    categories = list(dict.fromkeys(i["category"] for i in items))
    out = [
        "# Coverage of the benchmark",
        "",
        f"Written by `build_docs.py` from `benchmark.json` version {benchmark['version']}: {len(items)} items. Do not edit by hand.",
        "",
        *_count_table("By category", items, lambda i: [i["category"]]),
        *_count_table("By domain", items, lambda i: [i["domain"]]),
        *_count_table("By tool", items, usual),
        "A tool counts once for each item whose usual plan calls it. An item may need two tools, and a negative item needs none.",
        "",
        *_count_table("By special case", items, lambda i: i["tags"]),
        *_count_table("By difficulty", items, lambda i: [i["difficulty"]]),
        *_count_table("By user", items, lambda i: [i["user"]]),
        "## Category by domain",
        "",
        "| Category | " + " | ".join(domains) + " |",
        "| --- |" + " --- |" * len(domains),
        *(f"| `{c}` | " + " | ".join(str(cross[c, d] or "") for d in domains) + " |" for c in categories),
        "",
        "## Items",
        "",
        "| Item | Question | User | Category | Tools of the usual plan | Expected outcome |",
        "| --- | --- | --- | --- | --- | --- |",
        *(
            f"| {i['id']} | {i['question']} | `{i['user'].split('.wethaq')[0]}` | {i['category']} | {', '.join(usual(i)) or '—'} | {' / '.join(i['expected']['outcomes'])} |"
            for i in items
        ),
        "",
    ]
    return "\n".join(out)


def _gold_text(answer) -> str:
    parts = [f"{f['name']}{' ' + f['key'] if 'key' in f else ''} = {f['value']} {f['unit']}" for f in answer["figures"]]
    for row in answer["rows"]:
        values = [f"{k} {row[k]}" for k in ("value", "debit", "credit", "is_active") if k in row]
        parts.append(f"{row['key']}: {', '.join(values)}")
    parts += [f"candidate {c['code']}" for c in answer.get("candidates", [])]
    parts += [f"must not be shown: {f['value']}" for f in answer.get("must_not_show", [])]
    return " | ".join(parts) or "no figure"


def sheet(benchmark, gold) -> str:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(
        ["item", "question", "asked_by", "expected_outcome", "open_these_files", "how", "my_value", "same_as_gold (yes/no)", "question_is_clear (yes/no)", "comment", "checked_by", "date", "GOLD: read it after my_value"]
    )
    for item in benchmark["items"]:
        answer = gold[item["id"]]
        writer.writerow(
            [item["id"], item["question"], item["user"], " / ".join(item["expected"]["outcomes"]), " ".join(answer["sources"]), answer["derivation"], "", "", "", "", "", "", _gold_text(answer)]
        )
    return "\ufeff" + out.getvalue()  # the mark lets Excel read the Arabic


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--write", action="store_true")
    write = parser.parse_args().write
    benchmark, gold = load()
    stale = []
    for path, content in ((COVERAGE, coverage(benchmark)), (SHEET, sheet(benchmark, gold))):
        data = content.encode("utf-8")
        if write:
            path.write_bytes(data)
        elif not path.exists() or path.read_bytes() != data:
            stale.append(path.name)
    if stale:
        print(f"Out of date: {', '.join(stale)}. Run this with --write.", file=sys.stderr)
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
