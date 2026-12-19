"""manage.py verify_dataset (spec §14.1, §16.1): is this database the dataset of the manifest?

Rebuilds the canonical snapshots from the current database and compares their
fingerprint with ``manifest.json``. Used after restoring the frozen dump (the
dump file itself is not byte-reproducible) and before every harness run.
"""

from django.core.management.base import BaseCommand, CommandError

from evaluation.synthetic import snapshot
from evaluation.synthetic.config import DATASET_ID_PATTERN, DEFAULT_DATASET_ID, datasets_root
from evaluation.synthetic.manifest import read_manifest


class Command(BaseCommand):
    help = "Check that the database matches the fingerprint in a dataset's manifest.json."

    def add_arguments(self, parser):
        parser.add_argument("--dataset-id", default=DEFAULT_DATASET_ID)

    def handle(self, *args, **options):
        dataset_id = options["dataset_id"]
        if not DATASET_ID_PATTERN.match(dataset_id):
            raise CommandError(f"Not a valid dataset id: {dataset_id!r}")
        directory = datasets_root() / dataset_id
        try:
            manifest = read_manifest(directory)
        except FileNotFoundError as exc:
            raise CommandError(f"No manifest.json in {directory}") from exc

        snaps = snapshot.build_snapshots()
        got = snapshot.fingerprint(snaps)
        expected = manifest["fingerprint_sha256"]
        if got != expected:
            differing = [
                f"{name} (rows {len(s['rows'])} vs {manifest['snapshots'].get(name, {}).get('rows')})"
                for name, s in snaps.items()
                if manifest["snapshots"].get(name, {}).get("sha256") != s["sha256"]
            ]
            raise CommandError(
                f"Fingerprint mismatch for {dataset_id}: database {got}, manifest {expected}. "
                f"Differing tables: {', '.join(differing)}"
            )
        self.stdout.write(self.style.SUCCESS(f"{dataset_id}: fingerprint {got} matches the manifest"))
