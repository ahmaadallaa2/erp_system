# Development Environment Runbook

| | |
| --- | --- |
| Document | Development environment setup and operations |
| Version | 1.0 |
| Date | 2026-12-03 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Audience | Every team member (Part A), the server owner (Part B) |

This runbook explains how to set up a machine to work on Wethaq and how the shared server is run. Follow Part A once per machine. Part B is for whoever maintains the server.

---

## Overview

```text
 Your laptop (code, tests)  ── Tailscale (private network) ──>  wethaq-server
                                                                 ├─ PostgreSQL 16   :5432
                                                                 └─ Ollama + qwen3:8b on GPU  :11434
```

- **wethaq-server** is a Windows 11 PC (RTX 3050 8 GB, 32 GB RAM) running Ubuntu 24.04 in WSL2. It hosts the shared development database and the local LLM.
- Both services are reachable **only inside our Tailscale network** (tailnet). They are not exposed to the internet or to the local network.
- The model is `qwen3:8b` (ADR-0001). GPU timings are for development speed only; evaluation timings are measured CPU-only (NFR-12).

---

## Part A — Set up your machine

### A1. Install the tools

| Tool | Version | Notes |
| --- | --- | --- |
| Git | any recent | Set your name and the email of your GitHub account (below) |
| GitHub CLI (`gh`) | any recent | Used for pull requests |
| Python | **3.12** | Same version as the server and CI. Newer versions (3.13+) may lack wheels for some packages |
| Tailscale | any recent | Needed to reach the server |
| Docker | optional | Only to run the full stack locally (A8) |
| Claude Code | optional | Reads the repo's `CLAUDE.md` automatically |

macOS (Homebrew):

```bash
brew install git gh python@3.12
brew install --cask tailscale
```

Ubuntu / WSL:

```bash
sudo apt-get update && sudo apt-get install -y git gh python3.12 python3.12-venv
curl -fsSL https://tailscale.com/install.sh | sh
```

Windows without WSL is not supported for development. Use WSL2 with Ubuntu 24.04.

Git identity (once per machine):

```bash
git config --global user.name "Your Name"
git config --global user.email "your-github-email@example.com"
git config --global core.autocrlf input
```

### A2. Get access to the server

Ask the team leader for:

1. **A Tailscale invite.** Accept it, sign in to Tailscale on your machine, then check:

   ```bash
   tailscale status | grep wethaq-server
   nc -zv wethaq-server 5432
   curl http://wethaq-server:11434/api/version
   ```

2. **The database password**, sent privately. Never post it in a group chat, an issue, a commit or a screenshot.

### A3. Clone the repository

```bash
gh auth login --hostname github.com --git-protocol https --web
gh repo clone ahmaadallaa2/erp_system
cd erp_system
```

In WSL, clone inside the Linux home folder (for example `~/projects`), not under `/mnt/c/...`. Files on the Windows drive are much slower and cause permission problems.

### A4. Create the Python environment

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
python --version            # must print 3.12.x
pip install --upgrade pip
pip install -r requirements.txt
```

On Linux, install the CPU build of PyTorch first to avoid several GB of CUDA packages:

```bash
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
```

### A5. Create `backend/.env`

```bash
cp .env.example .env
chmod 600 .env
```

Then edit these values:

```ini
SECRET_KEY=<run: python -c "import secrets; print(secrets.token_urlsafe(50))">

DB_NAME=wethaq
DB_USER=wethaq
DB_PASSWORD=<from the team leader>
DB_HOST=wethaq-server
DB_PORT=5432

OLLAMA_HOST=http://wethaq-server:11434
ANALYTICS_MODEL=qwen3:8b
ANALYTICS_NUM_CTX=8192
ANALYTICS_ALLOW_CLOUD=false
```

`backend/.env` is ignored by Git. Check it before every commit: `git status` must never show it.

### A6. Verify

```bash
python manage.py shell -c "from django.db import connection as c; s=c.settings_dict; print(s['HOST'], s['NAME'], s['USER'])"
# expected: wethaq-server wethaq wethaq
python manage.py check --database default
python manage.py runserver 9000
# open http://127.0.0.1:9000/api/docs/
```

If the first command prints `localhost` or another database, Django is reading an old `.env`. See Troubleshooting.

### A7. Run the tests

Tests run with production settings, exactly as CI does:

```bash
DEBUG=False ALLOWED_HOSTS=testserver,localhost python manage.py test
python manage.py makemigrations --check --dry-run    # must print "No changes detected"
```

Django creates a temporary `test_wethaq` database and drops it at the end.

### A8. Optional: full stack in Docker

From the repository root (CPU only, as in the demo):

```bash
cp .env.example .env      # set DB_PASSWORD and SECRET_KEY to new random values
docker compose up -d --build
docker compose ps         # db, ollama, backend: healthy; ollama-init: Exited (0)
curl http://localhost:9000/health/
docker compose down       # stop; add -v only if you want to delete the data and the model
```

The first start downloads the model (about 5 GB). The backend starts without waiting for it; only analytics questions fail until the download finishes. On a machine with an NVIDIA GPU, add `-f docker-compose.gpu.yml`.

### A9. Optional: Claude Code

```bash
curl -fsSL https://claude.ai/install.sh | bash
# if "claude: command not found", add ~/.local/bin to PATH (~/.zshrc or ~/.bashrc)
cd erp_system && claude
```

Claude Code reads `CLAUDE.md` at the repository root, which holds the project rules. Do not run `/init`; it would overwrite that file.

---

## Daily workflow

1. Start from an up-to-date `main`: `git checkout main && git pull`.
2. Create a branch: `feat/…`, `fix/…`, `docs/…`, `chore/…`, `build/…`, `ci/…`.
3. Commit with conventional messages, for example `feat(analytics): add sales_summary tool`.
4. Push and open a pull request: `gh pr create --fill --base main`.
5. Wait for CI (`gh pr checks --watch`). It runs the migration check and the full backend test suite.
6. Squash-merge only when CI is green: `gh pr merge --squash --delete-branch`.

Rules:

- Never push to `main` directly.
- Keep fixes to existing ERP code in separate pull requests from analytics-agent work.
- Every model change ships with its migration.
- Update the documentation in the same pull request as the code it describes.

### The shared database

The server database is shared by the whole team.

- Run `migrate` against it only from an up-to-date `main`.
- Do **not** apply migrations from a feature branch to the shared database. If your branch adds migrations, the test runner already checks them on its own temporary database. To try them by hand, use a local throwaway database:

  ```bash
  docker run -d --name wethaq-local-db -e POSTGRES_DB=wethaq -e POSTGRES_USER=wethaq \
    -e POSTGRES_PASSWORD=local -p 127.0.0.1:5433:5432 postgres:16
  DB_HOST=localhost DB_PORT=5433 DB_PASSWORD=local python manage.py migrate
  ```

  Variables set on the command line override `backend/.env`.
- Never delete or reset shared data without telling the team.

---

## Part B — Server operations (server owner)

### What runs on the server

| Item | Value |
| --- | --- |
| Host | Windows 11, WSL2 Ubuntu 24.04 (`Ubuntu-24.04`), user `ahmed_pc`, systemd enabled |
| WSL disk | Moved to `D:\WSL\Ubuntu-24.04` (the C: drive is too small) |
| `.wslconfig` | `memory=20GB`, `swap=8GB`, `vmIdleTimeout=-1` |
| Keep-alive | Windows Scheduled Task **"WSL keep-alive"** starts Ubuntu at logon |
| Docker | Docker Engine in Ubuntu, starts with the system; NVIDIA Container Toolkit installed |
| Dev services | `~/wethaq-infra/docker-compose.yml` (+ `.env` with `DB_PASSWORD`): containers `wethaq-db` (Postgres 16) and `wethaq-ollama` (Ollama 0.40.19, GPU), both bound to `127.0.0.1` |
| Network | Tailscale in Ubuntu, machine name `wethaq-server`, with `--ssh`. Ports published to the tailnet only with `tailscale serve` |
| Repository | `~/projects/erp_system` |
| Demo stack | Repo `docker-compose.yml` (+ `docker-compose.gpu.yml`), project name `wethaq`. Stopped by default; volumes keep the model |

Only one Ollama should hold the GPU at a time: 8 GB of VRAM fits one `qwen3:8b`. Stop the demo stack (`docker compose down`) when you are done with it.

### Health check

```bash
docker ps --format '{{.Names}}  {{.Status}}'
tailscale serve status            # 5432 and 11434, "tailnet only"
docker exec wethaq-ollama ollama ps   # PROCESSOR should be "100% GPU" when the model is loaded
df -h /
```

From a laptop: `nc -zv wethaq-server 5432` and `curl http://wethaq-server:11434/api/version`.

### Common tasks

Restart the dev services:

```bash
cd ~/wethaq-infra && docker compose restart
```

Expose a port to the tailnet (persists across restarts):

```bash
sudo tailscale serve --bg --tcp <port> tcp://127.0.0.1:<port>
```

Rotate the database password:

```bash
NEW=$(openssl rand -hex 24)
docker exec wethaq-db psql -U wethaq -d wethaq -c "ALTER USER wethaq WITH PASSWORD '$NEW';"
sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$NEW/" ~/wethaq-infra/.env
unset NEW
```

Then send the new password privately to the team. `POSTGRES_PASSWORD` in Compose is read only when the database is first created, so `ALTER USER` is required.

Restart WSL completely (from PowerShell on Windows): `wsl --shutdown`, wait 10 seconds, open Ubuntu.

### Pinned versions

| Component | Version |
| --- | --- |
| Ollama | `ollama/ollama:0.40.19` |
| Model | `qwen3:8b`, digest `500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41` (provisional until the Week 4 bake-off) |
| PostgreSQL | 16 |
| Python | 3.12 |

Do not upgrade Ollama or the model without updating ADR-0001/0003 and this table.

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Django connects to `localhost` / `erp_db` | An old `backend/.env` from earlier work | Back it up (`cp .env .env.local-backup`) and recreate it from A5 |
| `zsh: command not found: python` | macOS only has `python3` | Activate the venv; inside it `python` works |
| `pip install` fails on Python 3.13+ | Missing wheels | Use Python 3.12 (A1) |
| Security tests fail with `200 != 401` | Tests run with `DEBUG=True` | Run tests with `DEBUG=False` (A7) |
| `nc: wethaq-server ... failed` | Tailscale off, or server asleep | `tailscale status`; check that the server PC is on and logged in |
| On the server: `read-only file system`, `Input/output error` | The Windows drive holding the WSL disk is full | Free space, `wsl --shutdown`, reopen. Keep at least 30 GB free on the WSL drive |
| `ollama-init` exits with code 1 | Network drop during the model download | `docker compose up -d` again; the download resumes |
| `claude: command not found` after install | `~/.local/bin` not in `PATH` | `echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc` |
