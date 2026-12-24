"""Generation pipeline (spec §12.4, §16).

Steps, in order: system settings and master data (PR-2), the plan, built and
checked in pure Python (PR-3), execution through the posting services and
reconciliation with the plan (PR-4), canonical snapshots, fingerprint and
manifest (PR-5), ground truth and dataset card (PR-6), profiling report (PR-7).
"""

from dataclasses import dataclass, field

from django.db import transaction

from apps.core.models.system_settings import SystemSetting

from .clock import simulated_clock
from .config import CURRENCY, RunConfig
from ..card.writer import CardError, build_card  # noqa: F401 (CardError re-exported)
from ..profiling.report import ProfileError, build_profile  # noqa: F401 (ProfileError re-exported)
from . import snapshot
from .executor import ExecutionError, ExecutionResult, execute_plan  # noqa: F401 (ExecutionError re-exported)
from .masterdata.catalog import MasterData, build_catalog
from .manifest import build_manifest, write_manifest
from .masterdata.writer import MasterDataRecord, write_master_data
from .planner.checks import assert_valid
from .planner.engine import build_plan
from .planner.model import Plan
from .rng import RandomStreams
from .verify import reconcile


class ReconciliationError(RuntimeError):
    """The database does not match the plan after execution."""


@dataclass
class RunSummary:
    config: RunConfig
    generator_commit: str
    steps_done: list[str] = field(default_factory=list)
    steps_pending: list[str] = field(default_factory=list)
    master_data: MasterData | None = None
    plan: Plan | None = None
    record: MasterDataRecord | None = None
    execution: ExecutionResult | None = None
    snapshots: dict | None = None
    fingerprint: str = ""
    manifest: dict | None = None


PENDING_STEPS: list[str] = []


def apply_system_settings() -> None:
    """Set the global currency to SAR (architecture §5.3, finding F-16).

    VAT is left unchanged: invoices carry no VAT (SRS §7).
    """
    settings_obj = SystemSetting.get_settings()
    if settings_obj.default_currency != CURRENCY:
        settings_obj.default_currency = CURRENCY
        settings_obj.save()


def run(config: RunConfig, *, users_password: str, generator_commit: str, progress=None) -> RunSummary:
    summary = RunSummary(config=config, generator_commit=generator_commit)
    streams = RandomStreams(config.seed)
    master_data = build_catalog(config, streams)  # pure Python; validates the planted clusters
    plan = build_plan(master_data, streams)  # pure Python; every document of the window
    assert_valid(master_data, plan)  # independent replay: stock, bank, allocations, dates

    with simulated_clock(config.profile.preopen_start), transaction.atomic():
        apply_system_settings()
        summary.record = write_master_data(master_data, users_password=users_password)
    summary.master_data = master_data
    summary.plan = plan
    summary.steps_done.append("system settings (currency SAR)")
    sales = plan.all_sales()
    summary.steps_done.append(
        f"plan {plan.sha256()[:12]}: {len(sales)} sales invoices, {len(plan.all_purchases())} purchase invoices, "
        f"{len(plan.all_transfers())} transfers, {len(plan.all_payments())} payments, {len(plan.all_journals())} journal entries"
    )
    summary.steps_done.append(
        f"master data: {len(master_data.companies)} companies, {len(master_data.branches)} branches, "
        f"{len(master_data.warehouses)} warehouses, {len(master_data.users)} users, "
        f"{len(master_data.products)} products, {len(master_data.partners)} partners"
    )

    summary.execution = execute_plan(master_data, summary.record, plan, progress=progress)
    errors = reconcile(master_data, summary.record, plan, summary.execution)
    if errors:
        raise ReconciliationError("; ".join(errors[:10]))
    counts = summary.execution.counts
    summary.steps_done.append(
        "executed through the posting services and reconciled with the plan: "
        + ", ".join(f"{name} {counts[name]}" for name in sorted(counts))
    )

    summary.snapshots = snapshot.build_snapshots()
    summary.fingerprint = snapshot.fingerprint(summary.snapshots)
    out = config.output_dir
    snapshot.write_snapshots(summary.snapshots, out / "snapshots")
    summary.manifest = build_manifest(
        config, generator_commit=generator_commit, plan_sha256=plan.sha256(),
        snapshots=summary.snapshots, fingerprint=summary.fingerprint,
    )
    write_manifest(out, summary.manifest)
    rows = sum(len(s["rows"]) for s in summary.snapshots.values())
    summary.steps_done.append(f"snapshots ({len(summary.snapshots)} tables, {rows} rows) and manifest in {out}")
    summary.steps_done.append(f"fingerprint {summary.fingerprint}")

    card = build_card(config, md=master_data, plan=plan)
    reconciled = sum(1 for t in card.tables if t.provenance == "plan+db")
    summary.steps_done.append(
        f"ground truth: {len(card.tables)} files ({reconciled} reconciled plan = database), schemas, "
        f"anomaly labels, DATASET_CARD.md"
    )

    checks = build_profile(config, md=master_data, plan=plan, snapshots=summary.snapshots)
    counts = {status: sum(1 for c in checks if c.status == status) for status in ("pass", "warn", "info")}
    summary.steps_done.append(
        f"profile: {counts['pass']} pass, {counts['warn']} warn, {counts['info']} info, 0 fail"
        + "".join(f"\n      warn {c.id} {c.name}: {c.summary}" for c in checks if c.status == "warn")
    )

    summary.steps_pending.extend(PENDING_STEPS)
    return summary
