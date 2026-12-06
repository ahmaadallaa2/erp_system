# Synthetic datasets

Output of `manage.py generate_synthetic_data` (see `docs/04-design/synthetic-data-generator.md` §14).
One folder per dataset id, for example `wethaq-syn-v1/`:

- committed: `manifest.json`, `DATASET_CARD.md`, `ground_truth/`, `profile/`, `anomaly_labels.csv`
- not committed: `snapshots/` (regenerated; their hashes are in the manifest)

In Docker Compose this folder is bind-mounted into the backend container at `/app/evaluation/datasets`.
The container runs as uid 1000; on a Linux host the folder must be writable by that uid.
