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

> **Never generate into the shared database `wethaq`.** The shared dev backend (port 8000) and the whole team use it,
> and `--reset` wipes it. Synthetic data lives in its own database, `wethaq_syn`, in the same server stack.

1. Generate on `main` with the commit recorded, then commit `manifest.json`, `DATASET_CARD.md`, `ground_truth/`,
   `profile/` and `anomaly_labels.csv` (never `snapshots/`). The run takes about 25–30 minutes on CPU and stops on any
   reconciliation, card or profile failure.

2. On `wethaq-server` (Ubuntu in WSL, in `~/wethaq-infra`, where `wethaq-db` and `wethaq-backend` run), build the merged
   commit and generate into `wethaq_syn`. Run one command at a time:

   ```bash
   cd ~/projects/erp_system && git checkout main && git pull
   cd ~/wethaq-infra && docker compose up -d --build backend
   docker exec wethaq-db psql -U wethaq -d wethaq -c "CREATE DATABASE wethaq_syn;"
   docker exec -e DB_NAME=wethaq_syn wethaq-backend python manage.py migrate
   docker exec -e DB_NAME=wethaq_syn -e GIT_COMMIT=$(git -C ~/projects/erp_system rev-parse HEAD) -e WETHAQ_ALLOW_SYNTHETIC_DATA=true -e SYNTHETIC_USERS_PASSWORD=$(openssl rand -hex 12) -e WETHAQ_DATASETS_DIR=/tmp/syn-check wethaq-backend python manage.py generate_synthetic_data --profile full --dataset-id wethaq-syn-v1 --reset --confirm-wipe --freeze
   docker exec -e DB_NAME=wethaq_syn wethaq-backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
   ```

   `CREATE DATABASE` is needed only the first time. `WETHAQ_DATASETS_DIR=/tmp/syn-check` keeps the new run's files
   inside the container, so `verify_dataset` compares the database with the **committed** `manifest.json` in the image.
   It must report the committed fingerprint.

3. Keep the database as a dump on `wethaq-server` (not in git) so a harness run can reset in seconds:

   ```bash
   mkdir -p ~/wethaq-datasets
   docker exec wethaq-db pg_dump -U wethaq -Fc wethaq_syn > ~/wethaq-datasets/wethaq-syn-v1.dump
   ls -l ~/wethaq-datasets/wethaq-syn-v1.dump
   ```

   To restore it, only when that file is there and is not empty. Check the fingerprint after every restore:

   ```bash
   docker exec wethaq-db dropdb -U wethaq --force wethaq_syn
   docker exec wethaq-db createdb -U wethaq wethaq_syn
   docker exec -i wethaq-db pg_restore -U wethaq -d wethaq_syn --no-owner < ~/wethaq-datasets/wethaq-syn-v1.dump
   docker exec -e DB_NAME=wethaq_syn wethaq-backend python manage.py migrate
   docker exec -e DB_NAME=wethaq_syn wethaq-backend python manage.py verify_dataset --dataset-id wethaq-syn-v1
   ```

   Do not restore with `--clean` into the old database: tables
   that are newer than the dump, such as the traces of the agent, point at the ones it wants to drop.

4. Tag the commit that holds the committed files: `git tag dataset-v1.0 && git push origin dataset-v1.0`.

### Released datasets

| Dataset | Tag | Commit | Fingerprint | Verified |
| --- | --- | --- | --- | --- |
| `wethaq-syn-v1` | `dataset-v1.0` | `de6f92a` (files in `bb12548`) | `896f86c2f09f3e15c8e117e12ab330946fdc7b39296bd04d398ff2dc4c854a07` | Claude cloud workspace (twice, a week apart) and `wethaq-server` Docker stack, 2026-12-23 |
