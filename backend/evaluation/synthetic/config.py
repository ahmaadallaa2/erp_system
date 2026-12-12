"""Run configuration and profiles (spec §4, §9, §16.1)."""

import os
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path

DEFAULT_SEED = 20261115
DEFAULT_DATASET_ID = "wethaq-syn-v1"
TIMEZONE = "Asia/Riyadh"
CURRENCY = "SAR"

DATASET_ID_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}$")
DATASETS_DIR = Path(__file__).resolve().parent.parent / "datasets"


def datasets_root() -> Path:
    """Where datasets are written; WETHAQ_DATASETS_DIR overrides it (tests use a temporary folder)."""
    override = os.environ.get("WETHAQ_DATASETS_DIR")
    return Path(override) if override else DATASETS_DIR


@dataclass(frozen=True)
class Profile:
    """Date window and size of one generation profile.

    `volume_scale` multiplies the document rates of §8; the master data of §5–§7
    (companies, branches, roles, special-case entities) is always complete.
    """

    name: str
    preopen_start: date
    sales_start: date
    fixed_today: date
    volume_scale: Decimal


PROFILES = {
    "full": Profile(
        name="full",
        preopen_start=date(2023, 11, 26),
        sales_start=date(2023, 12, 1),
        fixed_today=date(2026, 11, 15),
        volume_scale=Decimal("1.00"),
    ),
    "ci": Profile(
        name="ci",
        preopen_start=date(2023, 11, 26),
        sales_start=date(2023, 12, 1),
        fixed_today=date(2024, 1, 31),
        volume_scale=Decimal("0.25"),
    ),
}


class ConfigError(ValueError):
    """The requested run configuration is not valid."""


@dataclass(frozen=True)
class RunConfig:
    seed: int
    profile: Profile
    fixed_today: date
    dataset_id: str
    freeze: bool = False

    @property
    def output_dir(self) -> Path:
        return datasets_root() / self.dataset_id


def build_run_config(*, seed, profile_name, fixed_today=None, dataset_id, freeze=False):
    """Validate the inputs and return a RunConfig. Raises ConfigError."""
    if profile_name not in PROFILES:
        raise ConfigError(f"Unknown profile '{profile_name}'. Choose one of: {', '.join(sorted(PROFILES))}.")
    profile = PROFILES[profile_name]

    if isinstance(seed, bool) or not isinstance(seed, int) or seed < 0:
        raise ConfigError("The seed must be a non-negative integer.")

    if not DATASET_ID_PATTERN.match(dataset_id or ""):
        raise ConfigError(
            "The dataset id must be 2-63 characters: lowercase letters, digits and hyphens, "
            "starting with a letter or digit."
        )

    today = fixed_today or profile.fixed_today
    if today < profile.sales_start:
        raise ConfigError(f"fixed_today {today} is before the sales window starts ({profile.sales_start}).")
    if today > profile.fixed_today:
        raise ConfigError(
            f"fixed_today {today} is after the end of the '{profile.name}' profile ({profile.fixed_today})."
        )

    return RunConfig(seed=seed, profile=profile, fixed_today=today, dataset_id=dataset_id, freeze=freeze)
