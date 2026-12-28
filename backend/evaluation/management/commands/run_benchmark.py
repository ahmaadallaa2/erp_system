"""manage.py run_benchmark: every item of the benchmark in the columns B1, B2 and B3, and a results package (FR-31, FR-32).

Run on the frozen dataset with ANALYTICS_FIXED_TODAY, GIT_COMMIT and OLLAMA_HOST set: docs/06-dev/evaluation-runbook.md.
A run that was stopped goes on with the same command.
"""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from evaluation.harness.columns import COLUMNS
from evaluation.harness.package import PackageError
from evaluation.harness.runner import RUN_ID, Run

RESULTS = Path(__file__).resolve().parents[2] / "results"


class Command(BaseCommand):
    help = "Runs the benchmark and writes a results package. The same command goes on after a stop."

    def add_arguments(self, parser):
        parser.add_argument("--run-id", required=True, help="name of the package, for example run1")
        parser.add_argument("--out", type=Path, default=RESULTS, help="folder of the packages")
        parser.add_argument("--columns", nargs="+", choices=sorted(COLUMNS), default=["B3", "B1", "B2"])
        parser.add_argument("--hardware", default="", help="the machine of the model, in words")
        parser.add_argument("--reference-machine", action="store_true", help="this is the machine of the demo: its times count (NFR-12)")
        parser.add_argument("--stop-after", type=int, help="stop after so many questions, to try the resume")

    def handle(self, *args, **options):
        if not RUN_ID.match(options["run_id"]):
            raise CommandError("The run id may have letters, digits, dot, dash and underscore.")
        run = Run(
            options["out"] / options["run_id"],
            wanted=options["columns"],
            hardware_note=options["hardware"],
            reference_machine=options["reference_machine"],
            say=lambda line: self.stdout.write(line) or self.stdout.flush(),
        )
        try:
            run.prepare()
            run.ask_all(options["stop_after"])
            run.finish()
        except PackageError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(f"Complete: {run.folder}. Tables: {run.folder / 'tables.md'}"))
        if run.manifest["kind"] == "stub":
            self.stdout.write(self.style.WARNING("This package is marked STUB. No model took part, and the report refuses it."))
