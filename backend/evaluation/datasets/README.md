# Synthetic datasets

Output of `manage.py generate_synthetic_data` (see `docs/04-design/synthetic-data-generator.md` §14).
One folder per dataset id, for example `wethaq-syn-v1/`:

- committed: `manifest.json`, `DATASET_CARD.md`, `ground_truth/`, `profile/`, `anomaly_labels.csv`
- not committed: `snapshots/` (regenerated; their hashes are in the manifest)

In Docker Compose this folder is bind-mounted into the backend container at `/app/evaluation/datasets`.
The container runs as uid 1000; on a Linux host the folder must be writable by that uid.

## Freezing a release (spec §14.1, §18 PR-8)

A frozen dataset is identified by its **fingerprint**, not by a database dump: the same seed, generator commit,
backend image (Python 3.12) and PostgreSQL 16 on an empty database always give the same fingerprint, on any machine.

1. Generate on `main` with the commit recorded, then commit `manifest.json`, `DATASET_CARD.md`, `ground_truth/`,
   `profile/` and `anomaly_labels.csv` (never `snapshots/`):

   ```bash
   export GIT_COMMIT=$(git rev-parse HEAD)
   docker compose build backend
   docker compose exec -e WETHAQ_ALLOW_SYNTHETIC_DATA=true backend \
       python manage.py generate_synthetic_data --profile full --dataset-id wethaq-syn-v1 \
       --reset --confirm-wipe --freeze
   ```

   The run takes about 25 minutes on CPU and stops on any reconciliation, card or profile failure.

2. On `wethaq-server`, build the same commit, generate into the dedicated database, and check it:

   ```bash
   docker compose exec backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
   ```

   `verify_dataset` must report the fingerprint of the committed `manifest.json`.

3. Keep the database as a dump on `wethaq-server` (not in git) so a harness run can reset in seconds, and check it
   after every restore:

   ```bash
   docker compose exec db pg_dump -U wethaq -Fc wethaq > ~/wethaq-datasets/wethaq-syn-v1.dump
   # restore: pg_restore -U wethaq -d wethaq --clean --if-exists ~/wethaq-datasets/wethaq-syn-v1.dump
   docker compose exec backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
   ```

4. Tag the commit that holds the committed files: `git tag dataset-v1.0 && git push origin dataset-v1.0`.
