"""manage.py score_benchmark <package>: writes the tables of a complete package again, for example after people filled in
the rating sheets. It asks no question and needs no database."""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from evaluation.harness import package
from evaluation.harness.runner import write_tables


class Command(BaseCommand):
    help = "Scores a complete results package again and reads its rating sheets."
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument("package", type=Path)

    def handle(self, *args, **options):
        folder = options["package"]
        try:
            manifest = package.read_json(folder / "manifest.json")
            if manifest["status"] != "complete":
                raise package.PackageError("The run is not complete.")
            changed = [n for n in package.verify(folder) if n.startswith("raw/")]
            if changed:
                raise package.PackageError(f"Raw files are not as the run wrote them: {', '.join(changed[:5])}")
            benchmark, gold = package.load_benchmark()
            if package.sha256(package.BENCHMARK) != manifest["benchmark_sha256"]:
                raise package.PackageError("The benchmark is not the one of this run any more.")
            if package.sha256(package.GOLD) != manifest["gold_sha256"]:
                # Allowed: a second person corrected or confirmed an answer. The new state is written down (proposal 8.2, step 5).
                self.stdout.write(self.style.WARNING("The gold file changed after the run. Its new hash is written into the manifest."))
                manifest.setdefault("gold_sha256_at_the_run", manifest["gold_sha256"])
                manifest["gold_sha256"] = package.sha256(package.GOLD)
            result = write_tables(folder, manifest, benchmark, gold)
        except (package.PackageError, OSError, ValueError) as exc:
            raise CommandError(str(exc)) from exc
        manifest |= {"scored_again_at": package.now(), "files": package.list_files(folder)}
        package.write_json(folder / "manifest.json", manifest)
        for name, block in result["human"].items():
            self.stdout.write(f"{name}: {block['status']}" + (f" ({block['rated']} of {block['of']} rows rated)" if "rated" in block else ""))
        self.stdout.write(self.style.SUCCESS(f"Written: {folder / 'tables.md'}"))
