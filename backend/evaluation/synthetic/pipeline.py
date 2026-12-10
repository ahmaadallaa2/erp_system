"""Generation pipeline (spec §12.4, §16).

PR-1: guards, clock, run summary and system settings. PR-2: master data and
users. Later PRs add their steps here in order: master data
(PR-2), plan (PR-3), execution (PR-4), snapshots and fingerprint (PR-5),
dataset card (PR-6), profile (PR-7).
"""

from dataclasses import dataclass, field

from django.db import transaction

from apps.core.models.system_settings import SystemSetting

from .clock import simulated_clock
from .config import CURRENCY, RunConfig
from .masterdata.catalog import MasterData, build_catalog
from .masterdata.writer import MasterDataRecord, write_master_data
from .rng import RandomStreams


@dataclass
class RunSummary:
    config: RunConfig
    generator_commit: str
    steps_done: list[str] = field(default_factory=list)
    steps_pending: list[str] = field(default_factory=list)
    master_data: MasterData | None = None
    record: MasterDataRecord | None = None


PENDING_STEPS = [
    "plan (PR-3)",
    "execution through the posting services (PR-4)",
    "snapshots and fingerprint (PR-5)",
    "dataset card and ground truth (PR-6)",
    "profiling report (PR-7)",
]


def apply_system_settings() -> None:
    """Set the global currency to SAR (architecture §5.3, finding F-16).

    VAT is left unchanged: invoices carry no VAT (SRS §7).
    """
    settings_obj = SystemSetting.get_settings()
    if settings_obj.default_currency != CURRENCY:
        settings_obj.default_currency = CURRENCY
        settings_obj.save()


def run(config: RunConfig, *, users_password: str, generator_commit: str) -> RunSummary:
    summary = RunSummary(config=config, generator_commit=generator_commit)
    streams = RandomStreams(config.seed)
    master_data = build_catalog(config, streams)  # pure Python; validates the planted clusters

    with simulated_clock(config.profile.preopen_start), transaction.atomic():
        apply_system_settings()
        summary.record = write_master_data(master_data, users_password=users_password)
    summary.master_data = master_data
    summary.steps_done.append("system settings (currency SAR)")
    summary.steps_done.append(
        f"master data: {len(master_data.companies)} companies, {len(master_data.branches)} branches, "
        f"{len(master_data.warehouses)} warehouses, {len(master_data.users)} users, "
        f"{len(master_data.products)} products, {len(master_data.partners)} partners"
    )

    summary.steps_pending.extend(PENDING_STEPS)
    return summary
