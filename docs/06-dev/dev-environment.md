# Development Environment Runbook

| | |
| --- | --- |
| Document | Development environment setup and operations |
| Version | 1.1 |
| Date | 2026-12-19 |
| Owner | Ahmed Alaa Mahmoud Abdeldayem (Team Leader) |
| Audience | Every team member (Part A, Windows laptops), the server owner (Part B) |

This runbook explains how to set up a Windows laptop to work on Wethaq and how the shared server is run. Follow Part A once per laptop. Part B is for whoever maintains the server.

All Part A commands are for **PowerShell** on Windows 10/11. Open PowerShell as a normal user unless a step says otherwise.

---

## Overview

```text
 Your laptop (code, tests)  ── Tailscale (private network) ──>  wethaq-server
                                                                 ├─ PostgreSQL 16   :5432
                                                                 ├─ Ollama + qwen3:8b on GPU  :11434
                                                                 └─ Shared dev backend (main)  :8000
```

- **wethaq-server** is a Windows 11 PC (RTX 3050 8 GB, 32 GB RAM) running Ubuntu 24.04 in WSL2. It hosts the shared development database and the local LLM.
- All server services are reachable **only inside our Tailscale network** (tailnet). They are not exposed to the internet or to the local network.
- The model is `qwen3:8b` (ADR-0001). GPU timings are for development speed only; evaluation timings are measured CPU-only (NFR-12).
- Your laptop does not need a GPU, PostgreSQL or Ollama. It only runs Django and talks to the server.
- The server also runs a **shared development backend**, built from `main`, at `http://wethaq-server:8000` (API under `/api/`, docs at `/api/docs/`, `DEBUG=True`). Use it when you only need a working API, for example for frontend work; it accepts CORS requests from `http://localhost:5173`. To change backend code, run your own backend (A4–A6).

---

## Part A — Set up your Windows laptop

### A1. Install the tools

| Tool | Version | Notes |
| --- | --- | --- |
| Git for Windows | any recent | Also needed by Claude Code |
| GitHub CLI (`gh`) | any recent | Used for pull requests |
| Python | **3.12** | Same version as the server and CI. Do not use 3.13+ (some packages have no wheels yet) |
| Tailscale | any recent | Needed to reach the server |
| Docker Desktop | optional | Only to run the full stack locally (A8) |
| Claude Code | optional | Reads the repo's `CLAUDE.md` automatically (A9) |

Install with `winget`:

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id Python.Python.3.12 -e
winget install --id Tailscale.Tailscale -e
```

**Close and reopen PowerShell** after installing, so the new commands are found. Then check:

```powershell
git --version
gh --version
py -3.12 --version     # must print Python 3.12.x
```

Allow PowerShell to run the virtual-environment activation script (once per user):

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

Git identity (once per laptop):

```powershell
git config --global user.name "Your Name"
git config --global user.email "your-github-email@example.com"
```

Line endings are fixed by the repository's `.gitattributes` (all text files use LF). Do not change `core.autocrlf` to fight it.

### A2. Get access to the server

Ask the team leader for:

1. **A Tailscale invite.** Accept it, open the Tailscale app and sign in. Then check in PowerShell:

   ```powershell
   tailscale status | Select-String wethaq-server
   Test-NetConnection wethaq-server -Port 5432        # TcpTestSucceeded : True
   curl.exe http://wethaq-server:11434/api/version   # {"version":"..."}
   ```

   Use `curl.exe`, not `curl`: in PowerShell, `curl` is a different command.

2. **The database password**, sent privately. Never post it in a group chat, an issue, a commit or a screenshot.

### A3. Clone the repository

```powershell
gh auth login --hostname github.com --git-protocol https --web
mkdir $HOME\projects -Force
cd $HOME\projects
gh repo clone ahmaadallaa2/erp_system
cd erp_system
```

`gh auth login` prints a one-time code and opens the browser. Paste the code and click **Authorize**.

Keep the repository in a normal folder such as `C:\Users\<you>\projects`. Avoid OneDrive-synced folders (Desktop, Documents): syncing breaks the virtual environment.

### A4. Create the Python environment

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python --version            # must print 3.12.x
python -m pip install --upgrade pip
pip install -r requirements.txt
```

The prompt now starts with `(.venv)`. Run `.\.venv\Scripts\Activate.ps1` again in every new PowerShell window before working on the backend.

### A5. Create `backend\.env`

Generate a secret key and copy the output:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(50))"
```

Create the file from the template and open it:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set these values (keep the other lines as they are):

```ini
SECRET_KEY=<the key you generated>

DB_NAME=wethaq
DB_USER=wethaq
DB_PASSWORD=<from the team leader>
DB_HOST=wethaq-server
DB_PORT=5432

OLLAMA_HOST=http://wethaq-server:11434
ANALYTICS_MODEL=qwen3:8b
ANALYTICS_NUM_CTX=8192
ANALYTICS_FIXED_TODAY=2026-11-15
```

Save and close Notepad. `backend\.env` is ignored by Git. Check before every commit: `git status` must never show it.

### A6. Verify

```powershell
python manage.py shell -c "from django.db import connection as c; s=c.settings_dict; print(s['HOST'], s['NAME'], s['USER'])"
# expected: wethaq-server wethaq wethaq
python manage.py check --database default
python manage.py runserver 9000
```

Open <http://127.0.0.1:9000/api/docs/> in the browser. Stop the server with **Ctrl+C**.

If the first command prints `localhost` or another database name, Django is reading an old `.env`. See Troubleshooting.

### A7. Run the tests

Tests run with production settings, exactly as CI does. Set two variables for this PowerShell window, run the tests, then remove the variables:

```powershell
$env:DEBUG = "False"; $env:ALLOWED_HOSTS = "testserver,localhost"
python manage.py test
python manage.py makemigrations --check --dry-run    # must print "No changes detected"
Remove-Item Env:DEBUG, Env:ALLOWED_HOSTS
```

Remove the variables afterwards: while they are set, they override `.env`, and `runserver` would start with `DEBUG=False`.

Django creates a temporary `test_wethaq` database on the server and drops it at the end.

### A8. Optional: full stack in Docker Desktop

From the repository root (CPU only, as in the demo). Docker Desktop must be running.

```powershell
cd $HOME\projects\erp_system
Copy-Item .env.example .env
notepad .env      # set DB_PASSWORD and SECRET_KEY to new random values (python -c ... from A5)
docker compose up -d --build
docker compose ps        # db, ollama, backend: healthy; ollama-init: Exited (0)
curl.exe http://localhost:9000/health/
docker compose down      # stop; add -v only if you want to delete the data and the model
```

The first start downloads the model (about 5 GB) and needs about 15 GB of free disk space. The backend starts without waiting for the download; only analytics questions fail until it finishes. On a laptop without an NVIDIA GPU, the model runs on the CPU and answers are slow; that is expected.

### A9. Optional: Claude Code

```powershell
irm https://claude.ai/install.ps1 | iex
```

Close and reopen PowerShell, then:

```powershell
cd $HOME\projects\erp_system
claude
```

Sign in with your Claude account when asked. Claude Code reads `CLAUDE.md` at the repository root, which holds the project rules. Do not run `/init`; it would overwrite that file.

---

## Daily workflow

1. Start from an up-to-date `main`: `git checkout main; git pull`.
2. Create a branch: `git checkout -b feat/<short-name>`. Prefixes: `feat/`, `fix/`, `docs/`, `chore/`, `build/`, `ci/`.
3. Commit with conventional messages, for example `feat(analytics): add sales_summary tool`.
4. Push and open a pull request: `git push -u origin <branch>`, then `gh pr create --fill --base main`.
5. Wait for CI: `gh pr checks --watch`. It runs the migration check and the full backend test suite.
6. Merge only when CI is green: `gh pr merge --squash --delete-branch`.

Rules:

- Never push to `main` directly.
- Keep fixes to existing ERP code in separate pull requests from analytics-agent work.
- Every model change ships with its migration.
- Update the documentation in the same pull request as the code it describes.
- Frontend work is in `frontend/` (setup: `frontend/README.md`) and goes in separate PRs from backend changes.

### The shared database

The server database is shared by the whole team.

- Run `migrate` against it only from an up-to-date `main`.
- Do **not** apply migrations from a feature branch to the shared database. The test runner already checks your migrations on its own temporary database.
- Never delete or reset shared data without telling the team.

---

## Part B — Server operations (server owner)

The server runs Ubuntu in WSL2, so the commands in this part are Linux (bash) commands, run in the Ubuntu terminal on the server unless marked PowerShell.

### What runs on the server

| Item | Value |
| --- | --- |
| Host | Windows 11, WSL2 Ubuntu 24.04 (`Ubuntu-24.04`), user `ahmed_pc`, systemd enabled |
| WSL disk | Moved to `D:\WSL\Ubuntu-24.04` (the C: drive is too small) |
| `.wslconfig` | `memory=20GB`, `swap=8GB`, `vmIdleTimeout=-1` |
| Keep-alive | Windows Scheduled Task **"WSL keep-alive"** starts Ubuntu at logon |
| Docker | Docker Engine in Ubuntu, starts with the system; NVIDIA Container Toolkit installed |
| Dev services | `~/wethaq-infra/docker-compose.yml` (+ `.env` with `DB_PASSWORD` and `SECRET_KEY`): containers `wethaq-db` (Postgres 16), `wethaq-ollama` (Ollama 0.40.19, GPU) and `wethaq-backend` (shared dev backend built from `~/projects/erp_system`, `DEBUG=True`, port 8000). All bound to `127.0.0.1` |
| Monitoring | Portainer CE (`portainer` container) at `https://wethaq-server:9443`. Server owner only: it controls the whole Docker host |
| Network | Tailscale in Ubuntu, machine name `wethaq-server`, with `--ssh`. Ports published to the tailnet only with `tailscale serve` |
| Repository | `~/projects/erp_system` |
| Demo stack | Repo `docker-compose.yml` (+ `docker-compose.gpu.yml`), project name `wethaq`. Stopped by default; volumes keep the model |

Only one Ollama should hold the GPU at a time: 8 GB of VRAM fits one `qwen3:8b`. Stop the demo stack (`docker compose down`) when you are done with it.

### Health check

```bash
docker ps --format '{{.Names}}  {{.Status}}'
tailscale serve status                  # 5432, 8000, 9443 and 11434, "tailnet only"
docker exec wethaq-ollama ollama ps     # PROCESSOR should be "100% GPU" when the model is loaded
df -h /
```

From a laptop: see A2.

### Common tasks

Update the shared dev backend after a merge to `main` (the container runs `migrate` on start, so deploy `main` only):

```bash
cd ~/projects/erp_system && git checkout main && git pull
cd ~/wethaq-infra && docker compose up -d --build backend
curl -s http://localhost:8000/health/
```

Restart the dev services:

```bash
cd ~/wethaq-infra && docker compose restart
```

Expose a port to the tailnet (persists across restarts):

```bash
sudo tailscale serve --bg --tcp <port> tcp://127.0.0.1:<port>
```

Invite a team member: in the Tailscale admin console, invite the user (or share the `wethaq-server` machine with them).

Let the server send the link for a forgotten password. Add these lines to `~/wethaq-infra/.env` yourself, and never to the repository or a chat:

```bash
FRONTEND_URL=http://localhost:5173        # where the users open the app
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_HOST_USER=...
EMAIL_HOST_PASSWORD=...                   # an app password, not the password of the account
```

The `backend` service in `~/wethaq-infra/docker-compose.yml` has to pass them on, as the `docker-compose.yml` of the repository does. Then `docker compose up -d backend`. Without them the page tells the user to ask the company admin. On a laptop, `EMAIL_HOST=console` prints the message in the terminal of `runserver`.

The page "Ask your documents" uses the older app `ai_assistant`, which asks for a model named `llama3` and, the first time, downloads a small model that reads the text from Hugging Face. Install the first one with `docker exec wethaq-ollama ollama pull llama3` (about 5 GB on the disk). The GPU holds one model at a time, so the first question after a change of model is slow. Without it the page shows the passages with the words of the question.

Rotate the database password:

```bash
NEW=$(openssl rand -hex 24)
docker exec wethaq-db psql -U wethaq -d wethaq -c "ALTER USER wethaq WITH PASSWORD '$NEW';"
sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$NEW/" ~/wethaq-infra/.env
unset NEW
```

Then send the new password privately to the team. `POSTGRES_PASSWORD` in Compose is read only when the database is first created, so `ALTER USER` is required.

Restart WSL completely (PowerShell on the server): `wsl --shutdown`, wait 10 seconds, open Ubuntu.

Check free space on the Windows drives (PowerShell on the server): `Get-PSDrive C, D | Select-Object Name, Used, Free`. Keep at least 30 GB free on `D:`.

### Pinned versions

| Component | Version |
| --- | --- |
| Ollama | `ollama/ollama:0.40.19` |
| Model | `qwen3:8b`, digest `500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41` (provisional until the Week 4 bake-off) |
| PostgreSQL | 16 |
| Python | 3.12 |

Do not upgrade Ollama or the model without updating ADR-0001/0003 and this table.

---

## Troubleshooting (Windows laptops)

| Symptom | Cause | Fix |
| --- | --- | --- |
| `py -3.12` not found | Python 3.12 not installed, or PowerShell opened before installing | Reinstall with `winget` (A1), then open a new PowerShell window |
| `Activate.ps1 cannot be loaded because running scripts is disabled` | PowerShell execution policy | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (A1) |
| `python --version` shows 3.13 or another version | The venv is not active, or was created with the wrong Python | Delete `backend\.venv`, then repeat A4 with `py -3.12` |
| Django connects to `localhost` / `erp_db` | An old `backend\.env` from earlier work | Rename it (`Rename-Item .env .env.local-backup`) and redo A5 |
| `runserver` behaves as production (`DEBUG=False`) | `$env:DEBUG` left over from running the tests | `Remove-Item Env:DEBUG, Env:ALLOWED_HOSTS` or open a new PowerShell window |
| Security tests fail with `200 != 401` | Tests run with `DEBUG=True` | Run them as in A7 |
| `TcpTestSucceeded : False` for `wethaq-server` | Tailscale is off, or the server is asleep | Open the Tailscale app and sign in; ask the server owner to check the server |
| `curl` asks for parameters or prints HTML objects | PowerShell's `curl` alias | Use `curl.exe` |
| `claude` not found after installing | PowerShell was opened before the install | Open a new PowerShell window |

## Troubleshooting (server)

| Symptom | Cause | Fix |
| --- | --- | --- |
| `read-only file system`, `Input/output error` | The Windows drive holding the WSL disk is full | Free space, `wsl --shutdown`, reopen Ubuntu. Keep at least 30 GB free on `D:` |
| `ollama-init` exits with code 1 | Network drop during the model download | `docker compose up -d` again; the download resumes |
| Laptops cannot reach 5432/11434 | `tailscale serve` not running or Tailscale logged out | `tailscale status`, `tailscale serve status`; re-run the `serve` commands |
