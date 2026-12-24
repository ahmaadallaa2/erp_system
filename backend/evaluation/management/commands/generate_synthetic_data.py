"""manage.py generate_synthetic_data (spec §16.1).

Runs inside the backend container (OI-03), for example:

    docker compose exec backend python manage.py generate_synthetic_data \\
        --seed 20261115 --profile full --dataset-id wethaq-syn-v1 --reset --confirm-wipe
"""

from datetime import date

from django.core.management.base import BaseCommand, CommandError

from evaluation.synthetic import guards, pipeline
from evaluation.synthetic.config import (
    DEFAULT_DATASET_ID,
    DEFAULT_SEED,
    PROFILES,
    ConfigError,
    build_run_config,
)


def _iso_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise CommandError(f"Not a YYYY-MM-DD date: {value}") from exc


class Command(BaseCommand):
    help = (
        "Generate the deterministic synthetic dataset (two companies, SAR, Asia/Riyadh) "
        "through the ERP posting services. Needs WETHAQ_ALLOW_SYNTHETIC_DATA=true and "
        "an empty database. See docs/04-design/synthetic-data-generator.md."
    )

    def add_arguments(self, parser):
        parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
        parser.add_argument("--profile", choices=sorted(PROFILES), default="full")
        parser.add_argument(
            "--fixed-today",
            type=_iso_date,
            default=None,
            help="Last business date of the data (default: the profile's end, 2026-11-15 for full).",
        )
        parser.add_argument("--dataset-id", default=DEFAULT_DATASET_ID)
        parser.add_argument("--reset", action="store_true", help="Delete every row in the database first.")
        parser.add_argument("--confirm-wipe", action="store_true", help="Required together with --reset.")
        parser.add_argument(
            "--freeze",
            action="store_true",
            help="Frozen release run: requires the generator commit (GIT_COMMIT).",
        )

    def handle(self, *args, **options):
        try:
            config = build_run_config(
                seed=options["seed"],
                profile_name=options["profile"],
                fixed_today=options["fixed_today"],
                dataset_id=options["dataset_id"],
                freeze=options["freeze"],
            )
            guards.check_opt_in()
            password = guards.users_password()
            commit = guards.generator_commit(freeze=config.freeze)
            guards.prepare_database(reset=options["reset"], confirm_wipe=options["confirm_wipe"])
        except (ConfigError, guards.GuardError) as exc:
            raise CommandError(str(exc)) from exc

        if commit == guards.UNKNOWN_COMMIT:
            self.stderr.write(self.style.WARNING("Generator commit unknown: set GIT_COMMIT for a traceable dataset."))

        def progress(day):
            self.stdout.write(f"  executing {day:%Y-%m} ...")

        try:
            summary = pipeline.run(config, users_password=password, generator_commit=commit, progress=progress)
        except (pipeline.ReconciliationError, pipeline.ExecutionError, pipeline.CardError, pipeline.ProfileError) as exc:
            raise CommandError(str(exc)) from exc

        self.stdout.write(
            f"Dataset '{config.dataset_id}': seed {config.seed}, profile {config.profile.name}, "
            f"fixed_today {config.fixed_today}, commit {summary.generator_commit}"
        )
        for step in summary.steps_done:
            self.stdout.write(self.style.SUCCESS(f"  done: {step}"))
        for step in summary.steps_pending:
            self.stdout.write(self.style.WARNING(f"  not implemented yet: {step}"))
