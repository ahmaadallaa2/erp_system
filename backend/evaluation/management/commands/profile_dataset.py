"""manage.py profile_dataset (spec §15, §16.1): profiling report for the generated database.

Writes profile/profile.md and profile/profile.json and exits non-zero when a
check fails (a failed profile stops the freeze).
"""

from django.core.management.base import BaseCommand, CommandError

from evaluation.management.commands.build_dataset_card import config_from_manifest
from evaluation.profiling.report import ProfileError, build_profile
from evaluation.synthetic.config import DEFAULT_DATASET_ID


class Command(BaseCommand):
    help = "Profile the generated dataset (P-01..P-13); fails when a blocking check fails."

    def add_arguments(self, parser):
        parser.add_argument("--dataset-id", default=DEFAULT_DATASET_ID)

    def handle(self, *args, **options):
        config = config_from_manifest(options["dataset_id"])
        try:
            checks = build_profile(config)
        except ProfileError as exc:
            raise CommandError(f"Profile failed: {exc}") from exc
        for c in checks:
            style = self.style.WARNING if c.status == "warn" else self.style.SUCCESS
            self.stdout.write(style(f"  {c.id} {c.status:4} {c.name}: {c.summary}"))
        self.stdout.write(self.style.SUCCESS(f"{config.dataset_id}: profile written to {config.output_dir / 'profile'}"))
