"""manage.py build_dataset_card (spec §14, §16.1).

Rebuilds the ground truth, schemas, anomaly labels and DATASET_CARD.md for the
database in place, from the seed, profile and FIXED_TODAY recorded in the
dataset's manifest.json. Refuses to write anything when the database differs
from the plan for a reconciled ("plan + db") measure.
"""

from datetime import date

from django.core.management.base import BaseCommand, CommandError

from evaluation.card.codes import CodesError
from evaluation.card.writer import CardError, build_card
from evaluation.synthetic.config import DATASET_ID_PATTERN, DEFAULT_DATASET_ID, build_run_config, datasets_root
from evaluation.synthetic.manifest import read_manifest


def config_from_manifest(dataset_id: str):
    if not DATASET_ID_PATTERN.match(dataset_id):
        raise CommandError(f"Not a valid dataset id: {dataset_id!r}")
    directory = datasets_root() / dataset_id
    try:
        manifest = read_manifest(directory)
    except FileNotFoundError as exc:
        raise CommandError(f"No manifest.json in {directory}: generate the dataset first") from exc
    return build_run_config(
        seed=manifest["seed"], profile_name=manifest["profile"],
        fixed_today=date.fromisoformat(manifest["fixed_today"]), dataset_id=dataset_id,
    )


class Command(BaseCommand):
    help = "Rebuild ground truth and the dataset card for the generated database."

    def add_arguments(self, parser):
        parser.add_argument("--dataset-id", default=DEFAULT_DATASET_ID)

    def handle(self, *args, **options):
        config = config_from_manifest(options["dataset_id"])
        try:
            result = build_card(config)
        except (CardError, CodesError) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(
            f"{config.dataset_id}: {len(result.tables)} ground-truth files and DATASET_CARD.md written to {config.output_dir}"
        ))
