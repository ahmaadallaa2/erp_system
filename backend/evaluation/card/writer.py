"""Ground truth, schemas, anomaly labels, dataset card and the manifest file list (spec §14).

``build_card`` is the single entry point: it rebuilds the plan from the seed
when needed, reads both sources, refuses to write anything if the database
differs from the plan for a "plan + db" measure, then writes the files.
"""

import csv
import hashlib
import io
import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from pathlib import Path

from apps.accounting.models import JournalItem

from ..synthetic.config import RunConfig
from ..synthetic.manifest import read_manifest, write_manifest
from ..synthetic.masterdata.catalog import MasterData, build_catalog
from ..synthetic.planner.engine import build_plan
from ..synthetic.planner.model import Plan
from ..synthetic.rng import RandomStreams
from .aggregates import Table, build_tables, compare_with_plan, plan_side_tables
from .codes import build_codes
from .facts import db_facts, plan_facts

PATTERNS = {
    "code": r"^[^,\n]*$",
    "date": r"^\d{4}-\d{2}-\d{2}$",
    "month": r"^\d{4}-\d{2}$",
    "amount": r"^-?\d+\.\d{2}$",
    "quantity": r"^-?\d+\.\d{2}$",
    "integer": r"^\d+$",
    "boolean": r"^(true|false)$",
}


class CardError(RuntimeError):
    """The database disagrees with the plan, or an output does not match its schema."""


@dataclass
class CardResult:
    tables: list = field(default_factory=list)
    files: list = field(default_factory=list)
    errors: list = field(default_factory=list)


def fmt(kind: str, value) -> str:
    if kind == "boolean":
        return "true" if value else "false"
    if kind in ("amount", "quantity"):
        return f"{Decimal(value):.2f}"
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def table_csv(t: Table) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow([c.name for c in t.columns])
    for row in t.rows:
        writer.writerow([fmt(c.kind, v) for c, v in zip(t.columns, row)])
    return buffer.getvalue().encode("utf-8")


def table_schema(t: Table) -> dict:
    props = {}
    for c in t.columns:
        prop = {"type": "string"}
        if c.kind in PATTERNS:
            prop["pattern"] = PATTERNS[c.kind]
        props[c.name] = prop
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": f"wethaq/ground_truth/{t.file.replace('.csv', '.json')}",
        "title": f"{t.id} {t.file}",
        "description": t.description,
        "type": "object",
        "properties": props,
        "required": [c.name for c in t.columns],
        "additionalProperties": False,
        "x-key-columns": [c.name for c in t.columns[: t.keys]],
        "x-provenance": t.provenance,
    }


def validate_csv(path: Path, schema: dict) -> list[str]:
    import jsonschema

    validator = jsonschema.Draft202012Validator(schema)
    errors = []
    with open(path, encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        if reader.fieldnames != schema["required"]:
            return [f"{path.name}: header {reader.fieldnames} != schema {schema['required']}"]
        keys, seen = schema["x-key-columns"], set()
        for n, row in enumerate(reader, start=2):
            for error in validator.iter_errors(row):
                errors.append(f"{path.name}:{n}: {error.message}")
                break
            key = tuple(row[k] for k in keys)
            if key in seen:
                errors.append(f"{path.name}:{n}: duplicate key {key}")
            seen.add(key)
            if len(errors) > 5:
                break
    return errors


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build_card(config: RunConfig, *, md: MasterData | None = None, plan: Plan | None = None) -> CardResult:
    if md is None or plan is None:
        streams = RandomStreams(config.seed)
        md = build_catalog(config, streams)
        plan = build_plan(md, streams)
    codes = build_codes(md, plan)
    pf = plan_facts(md, plan, codes)
    df = db_facts(codes)
    result = CardResult()
    tables = build_tables(md, plan, codes, df)
    result.errors = compare_with_plan(tables, plan_side_tables(md, plan, codes, pf))
    if result.errors:
        raise CardError("; ".join(result.errors))
    result.tables = tables

    out = config.output_dir
    gt_dir, schema_dir = out / "ground_truth", out / "ground_truth" / "schema"
    schema_dir.mkdir(parents=True, exist_ok=True)
    schema_errors = []
    for t in tables:
        data = table_csv(t)
        (gt_dir / t.file).write_bytes(data)
        schema = table_schema(t)
        schema_bytes = (json.dumps(schema, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        schema_path = schema_dir / t.file.replace(".csv", ".json")
        schema_path.write_bytes(schema_bytes)
        schema_errors += validate_csv(gt_dir / t.file, schema)
        result.files.append({"path": f"ground_truth/{t.file}", "sha256": _sha(data), "rows": len(t.rows),
                             "provenance": t.provenance, "reconciled": t.provenance == "plan+db", "id": t.id})
        result.files.append({"path": f"ground_truth/schema/{schema_path.name}", "sha256": _sha(schema_bytes), "rows": 0,
                             "provenance": "schema", "reconciled": False})
    if schema_errors:
        raise CardError("; ".join(schema_errors[:10]))

    anomalies = io.StringIO()
    writer = csv.writer(anomalies, lineterminator="\n")
    writer.writerow(["kind", "company", "reference", "date", "note"])
    for a in sorted(plan.anomalies, key=lambda a: (a.date, a.company, a.kind, a.reference)):
        writer.writerow([a.kind, a.company, codes.translate(a.reference), a.date.isoformat(), codes.translate(a.note)])
    data = anomalies.getvalue().encode("utf-8")
    (out / "anomaly_labels.csv").write_bytes(data)
    result.files.append({"path": "anomaly_labels.csv", "sha256": _sha(data), "rows": len(plan.anomalies),
                         "provenance": "plan", "reconciled": False})

    manifest = read_manifest(out)
    card = render_card(config, manifest, md, plan, codes, tables, result.files).encode("utf-8")
    (out / "DATASET_CARD.md").write_bytes(card)
    others = [f for f in manifest.get("files", []) if f["path"].startswith("profile/")]  # written by the profile
    manifest["files"] = sorted(result.files, key=lambda f: f["path"]) + [
        {"path": "DATASET_CARD.md", "sha256": _sha(card), "rows": 0, "provenance": "generated", "reconciled": False}
    ] + others
    write_manifest(out, manifest)
    return result


# ---------------------------------------------------------------- card text


def _money(value) -> str:
    return f"{Decimal(value):,.2f}"


def _headlines(codes, tables) -> list[tuple]:
    """Per company and year: revenue, purchases, gross margin and net profit from the ledger."""
    by = {t.file: t for t in tables}
    activity = defaultdict(lambda: defaultdict(Decimal))
    for c, d, acc, debit, credit in JournalItem.objects.filter(entry__status="posted", entry__is_deleted=False).values_list(
        "entry__company_id", "entry__date", "account__code", "debit", "credit"
    ):
        activity[(codes.company_by_pk[c], d.year)][acc] += credit - debit
    purchases = defaultdict(Decimal)
    for row in by["purchases_daily.csv"].rows:
        if row[1] == "company":
            purchases[(row[0], row[2].year)] += row[5]
    rows = []
    for key in sorted(activity):
        a = activity[key]
        revenue = a["4001"]
        cogs = -a["5001"]
        expenses = -(a["5002"] + a["5003"])
        rows.append((key[0], key[1], revenue, purchases[key], revenue - cogs, revenue - cogs - expenses))
    return rows


def render_card(config, manifest, md, plan, codes, tables, files) -> str:
    by = {t.file: t for t in tables}
    lines = []
    w = lines.append
    w(f"# Dataset card — {config.dataset_id}")
    w("")
    w("Generated by `manage.py generate_synthetic_data` / `build_dataset_card`. **Do not edit by hand.** "
      "Specification: `docs/04-design/synthetic-data-generator.md`.")
    w("")
    w("## Identity")
    w("")
    w("| Field | Value |")
    w("| --- | --- |")
    for k in ("dataset_id", "schema_version", "seed", "profile", "generator_commit", "fixed_today", "timezone", "currency",
              "plan_sha256", "fingerprint_sha256"):
        w(f"| {k} | `{manifest[k]}` |")
    win = manifest["window"]
    w(f"| window | {win['preopen_start']} (pre-opening) · {win['sales_start']} (first sales) · {win['end']} |")
    v = manifest["versions"]
    w(f"| versions | Python {v['python']}, Django {v['django']}, PostgreSQL {v['postgres']} |")
    w("")
    w("## Purpose and limits")
    w("")
    w("Synthetic data for evaluating the Wethaq analytics agent (proposal §8.1, §8.2; SRS FR-27..FR-29). "
      "It is **not representative of any real company**. All documents were created through the ERP's own posting "
      "services under a simulated clock, then reconciled with an independent plan.")
    w("")
    w("- No VAT on invoices (SRS §7). No returns other than cancellations. Profit per product is not available (SRS A-3).")
    w("- Amounts in SAR, dates in Asia/Riyadh. Nothing is dated after `FIXED_TODAY`.")
    w("- Ground truth counts **posted** documents only; cancelled invoices and payments are excluded unless a column says otherwise.")
    w("")
    w("## Companies, branches, warehouses")
    w("")
    w("| Company | Branch | Code | Opens | Warehouses |")
    w("| --- | --- | --- | --- | --- |")
    for c in md.companies:
        for b in md.of("branches", c.code):
            whs = ", ".join(f"{codes.entity[x.key]} {x.name}" for x in md.warehouses if x.branch == b.key)
            w(f"| {c.code} — {c.name} | {b.name} | {codes.entity[b.key]} | {b.opens_on} | {whs} |")
    w("")
    w("## Users")
    w("")
    w("| Company | Email | Branch | Roles | Scope |")
    w("| --- | --- | --- | --- | --- |")
    for row in by["users.csv"].rows:
        w(f"| {row[0]} | {row[1]} | {row[3] or '—'} | {row[4].replace(';', ', ')} | {row[7]} |")
    w("")
    w("The password of every synthetic user comes from `SYNTHETIC_USERS_PASSWORD` at generation time and is not recorded.")
    w("")
    w("## Volumes")
    w("")
    w("| Table | Rows |")
    w("| --- | --- |")
    for name, s in manifest["snapshots"].items():
        w(f"| {name} | {s['rows']:,} |")
    w("")
    w("## Headline figures (company scope, from the ledger)")
    w("")
    w("| Company | Year | Revenue | Purchases | Gross margin | Net profit |")
    w("| --- | --- | --- | --- | --- | --- |")
    for c, y, rev, pur, gm, net in _headlines(codes, tables):
        w(f"| {c} | {y} | {_money(rev)} | {_money(pur)} | {_money(gm)} | {_money(net)} |")
    w("")
    w(f"At `FIXED_TODAY` ({config.fixed_today}):")
    w("")
    w("| Company | Open receivables (GT-06) | Open payables (GT-06) | Stock value (GT-07) | Low-stock balances |")
    w("| --- | --- | --- | --- | --- |")
    open_rows = by["open_items.csv"].rows
    stock_rows = by["stock_balances.csv"].rows
    for c in md.companies:
        ar = sum((r[6] for r in open_rows if r[0] == c.code and r[1] == "company" and r[2] == "sales" and r[4] == config.fixed_today), Decimal("0"))
        ap = sum((r[6] for r in open_rows if r[0] == c.code and r[1] == "company" and r[2] == "purchase" and r[4] == config.fixed_today), Decimal("0"))
        value = sum((r[8] for r in stock_rows if r[0] == c.code), Decimal("0"))
        low = sum(1 for r in stock_rows if r[0] == c.code and r[6])
        w(f"| {c.code} | {_money(ar)} | {_money(ap)} | {_money(value)} | {low} |")
    w("")
    w("## Known differences between legitimate measures")
    w("")
    w("- **Receivables / payables (F-10)**: the dashboard (GT-10) shows posted sales minus posted receipts; open items (GT-06) "
      "show unpaid invoice amounts from allocations. Advances and unallocated receipts make them differ. Both are correct for their definition.")
    w("- **Branch accounting (F-02 / S-10)**: GT-09 branch rows use the ERP's attribution of journal entries to branches. "
      "Company-level entries (opening capital, monthly expenses) have no branch and appear only in company rows.")
    w("- **Inventory valuation**: ledger account 1004 and Σ quantity × average cost (GT-07) differ by the rounding of the average cost; the profile reports the difference (P-10).")
    w("- **Ties**: rankings that tie on the measure are broken by code ascending (tool catalog v0.2, SC-20); model orderings that end with a UUID are not stable.")
    w("")
    w("## Special cases")
    w("")
    w("| SC | Facts |")
    w("| --- | --- |")
    sc_rows = defaultdict(list)
    for sc, n, company, fact in by["special_cases.csv"].rows:
        sc_rows[sc].append(fact)
    for sc, facts in sc_rows.items():
        shown = "; ".join(facts[:3]) + (f"; … ({len(facts)} in total)" if len(facts) > 3 else "")
        w(f"| {sc} | {shown.replace('|', '/')} |")
    w("")
    w("Lookup clusters (SC-01..SC-05, SC-09, SC-11, SC-12) are listed per entity in `entities.csv` (`cluster_id`).")
    w("")
    w("## Files")
    w("")
    w("| File | Rows | Provenance | Reconciled |")
    w("| --- | --- | --- | --- |")
    for f in sorted(files, key=lambda f: f["path"]):
        if f["provenance"] == "schema":
            continue
        w(f"| `{f['path']}` | {f['rows']:,} | {f['provenance']} | {'yes' if f['reconciled'] else '—'} |")
    w("")
    w("Every ground-truth file has a JSON Schema in `ground_truth/schema/`. Provenance: **plan+db** = computed from the plan "
      "and from the database independently and exactly equal; **db** = database only (depends on the services' rounding); "
      "**plan** = from the generator's catalog and plan. `anomaly_labels.csv` is restricted: it must not be used to author gold answers.")
    w("")
    w("## Reproduce")
    w("")
    w("```bash")
    w("docker compose exec backend python manage.py generate_synthetic_data \\")
    w(f"    --seed {config.seed} --profile {config.profile.name} --fixed-today {config.fixed_today} \\")
    w(f"    --dataset-id {config.dataset_id} --reset --confirm-wipe")
    w(f"docker compose exec backend python manage.py verify_dataset --dataset-id {config.dataset_id}")
    w("```")
    w("")
    w(f"Same seed, generator commit, backend image and PostgreSQL major version on an empty database give the fingerprint `{manifest['fingerprint_sha256']}`.")
    w("")
    return "\n".join(lines)
