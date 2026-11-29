# Setup: run LearnHub locally

Two ways to run it. Start with **A** (quickest, no Docker). Use **B** for the full stack (MariaDB with replica, Redis, load balancing, HTTPS, monitoring).

## Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Python | 3.12 or newer | A, tests |
| Node.js | 22 | A, tests |
| Git | any | cloning |
| Windows + WSL 2 (Ubuntu) with Docker Engine | recent | B only |

## A. Quick start (SQLite, no Docker)

Open two terminals at the repository root.

**1. API (port 5000)**

```powershell
cd server
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python wsgi.py
```

On macOS or Linux use `.venv/bin/pip` and `.venv/bin/python`. The first start creates a SQLite database and loads demo data (12 courses, 70 students, 300 enrollments).

**2. Web app (port 5173)**

```powershell
cd client
npm ci
npm run dev
```

Open http://localhost:5173. The dev server forwards `/api` to the API on port 5000.

**Admin panel:** http://localhost:5173/admin. Local login: `admin` / `admin123`.

## B. Full stack with Docker (inside WSL)

Run these in a WSL Ubuntu shell, from the repository folder (for example `/mnt/c/.../CND`).

```bash
bash cloud/scripts/setup-wsl.sh        # once: installs Docker Engine in WSL
bash cloud/scripts/stack.sh up         # app, MariaDB primary + replica, Redis, worker
```

Add the optional parts when you need them:

```bash
bash cloud/scripts/stack.sh up obs            # + Prometheus, Loki, Jaeger, Grafana
bash cloud/scripts/stack.sh up obs scaling    # + autoscaler and load generator
bash cloud/scripts/stack.sh ps                # status
bash cloud/scripts/stack.sh down              # stop and delete all data
```

The first start builds the images and generates local certificates, so allow a few minutes.

| What | Address |
|---|---|
| Web app (HTTP) | http://127.0.0.1:8080 |
| Web app (HTTPS) | https://127.0.0.1:8443 (browser warns until you trust `cloud/docker/certs/ca.pem`) |
| Admin panel | `/admin`, login `admin` / `admin123` |
| Grafana (with `obs`) | http://127.0.0.1:3000 |
| Jaeger (with `obs`) | http://127.0.0.1:16686 |
| Shared database | `127.0.0.1:3307`, TLS required; create a personal account with `bash cloud/scripts/db-user.sh yourname` |

Local passwords are defaults in `cloud/docker/.env.example`. Copy it to `cloud/docker/.env` to change them.

**Windows note:** Docker runs inside WSL, and Windows can reach it only while a WSL process is running. Keep a WSL terminal open, and use `127.0.0.1` rather than `localhost` in the browser.

## Run the tests

From the repository root:

```powershell
cd server
.venv\Scripts\pip install pytest pytest-cov fakeredis requests
cd ..
server\.venv\Scripts\python -m pytest test/server        # API tests

cd client
npm test                                                 # client tests
```

End-to-end tests need the Docker stack running:

```powershell
cd client
$env:E2E_BASE_URL='http://127.0.0.1:8080'; $env:E2E_BROWSER_CHANNEL='msedge'
npm run test:e2e
```

Run Node commands from PowerShell, not Git Bash: the drive-letter casing in Git Bash paths breaks Vitest coverage and Playwright.

## Troubleshooting

| Problem | Fix |
|---|---|
| Port 5000 or 5173 already in use | Stop the other process, or change the port. |
| `docker` not recognised in PowerShell | Docker lives in WSL. Run the `bash cloud/scripts/...` commands inside a WSL shell. |
| Browser cannot reach `localhost:8080` | Keep a WSL terminal open and use `127.0.0.1`. |
| Database or replica errors after changing certificates or passwords | `bash cloud/scripts/stack.sh down`, then `up` again. This deletes local data. |

More detail: [README.md](README.md) covers the design, every cloud feature and the Ansible deployment.
