"""Generation pipeline (spec §12.4, §16).

PR-1 provides the skeleton: guards, the clock and the run summary, plus the
global system settings. Later PRs add their steps here in order: master data
(PR-2), plan (PR-3), execution (PR-4), snapshots and fingerprint (PR-5),
dataset card (PR-6), profile (PR-7).
"""

from dataclasses import dataclass, field

from django.db import transaction

from apps.core.models.system_settings import SystemSetting

from .clock import simulated_clock
from .config import CURRENCY, RunConfig
from .rng import RandomStreams


@dataclass
class RunSummary:
    config: RunConfig
    generator_commit: str
    steps_done: list[str] = field(default_factory=list)
    steps_pending: list[str] = field(default_factory=list)


PENDING_STEPS = [
    "master data and users (PR-2)",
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
    streams = RandomStreams(config.seed)  # noqa: F841  (used by the steps added in PR-2..PR-4)

    with simulated_clock(config.profile.preopen_start), transaction.atomic():
        apply_system_settings()
    summary.steps_done.append("system settings (currency SAR)")

    summary.steps_pending.extend(PENDING_STEPS)
    return summary
