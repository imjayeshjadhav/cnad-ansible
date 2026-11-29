# LearnHub 2.0

**A university course catalogue and enrollment platform, built as a cloud-native system and deployed with Ansible.**

Final-year project for *Cloud Native Application Development*. It answers **Case Study 2: Ansible, automating server deployment** (`idea.jpg`): a university IT team manages many lab machines and wants user creation, software installation, log-directory setup and service configuration automated, across **web servers, database servers and worker nodes**.

The application is deliberately small (browse courses, enroll, look up your courses, administer the catalogue). The depth of the project is in how it is built, run, tested, secured and observed. This document describes all of it: every component, every rule in the code, every cloud feature, how to run it, and what is and is not finished.

---

## Contents

1. [Project status (read this first)](#1-project-status-read-this-first)
2. [Architecture](#2-architecture)
3. [Repository layout](#3-repository-layout)
4. [Technology stack](#4-technology-stack)
5. [What the application does](#5-what-the-application-does)
6. [Backend logic in detail](#6-backend-logic-in-detail)
7. [REST API reference](#7-rest-api-reference)
8. [Database](#8-database)
9. [Frontend logic in detail](#9-frontend-logic-in-detail)
10. [Cloud features](#10-cloud-features)
11. [Testing](#11-testing)
12. [Running everything](#12-running-everything)
13. [Configuration reference](#13-configuration-reference)
14. [Security measures and known limitations](#14-security-measures-and-known-limitations)
15. [Design decisions](#15-design-decisions)
16. [Remaining work](#16-remaining-work)
17. [Troubleshooting and gotchas](#17-troubleshooting-and-gotchas)

---

## 1. Project status (read this first)

The project has been built in phases. This table is the honest state of each.

| Area | State | Evidence |
|---|---|---|
| **Flask REST API** (courses, enrollment, student lookup, admin, health) | Done and verified | 164 server tests pass, about 97% coverage; run against SQLite and MariaDB 11.4 |
| **React client** (public site and admin panel) | Done and verified | 61 unit and integration tests, about 97% coverage; 5 Playwright end-to-end tests; checked at 375, 768 and 1440 px |
| **Worker** (daily report, nightly backup) | Done and verified | 7 unit tests; ran as systemd timers on the lab and as a container |
| **Ansible** (3 inventories, 11 roles, 8 playbooks, vault) | Done and verified on the local lab | Full `site.yml` succeeds, a repeat run reports `changed=0`; `ansible-lint` passes the `production` profile |
| **Docker Compose stack** | Done and verified | MariaDB, Redis, one-shot `init-db`, 2 API replicas behind Nginx, worker; all healthchecks pass |
| **Local three-machine lab** | Done and verified | Ubuntu 24.04 containers with systemd, SSH and sudo behave like EC2 instances |
| **Tests** (unit, integration, end-to-end, infrastructure, role tests, smoke) | Done and verified | See [section 11](#11-testing) |
| **CI pipeline definition** | Written, **not yet run on GitHub** | `.github/workflows/ci.yml` |
| **Database migrations (Alembic)** | Done and verified | Upgrade, downgrade, backfill and "adopt an old database" tested on SQLite and MariaDB, and on the real Compose volume |
| **Redis cache and rate limiting** | Done and verified | Tests with fakeredis; checked live (`X-Cache` MISS then HIT, 429 after repeated bad logins) |
| **Metrics, JSON logs, request IDs, tracing** | Done and verified | `/metrics`, multiprocess mode, JSON logs, OpenTelemetry; checked live |
| **Observability stack** (Prometheus, Loki, Alloy, Jaeger, Grafana) | Done and verified live | Profile `observability`; Jaeger shows one trace across `learnhub-nginx` and `learnhub-api` |
| **Admin pages: Monitoring, Load balancing, Database** | Built, tested with mocked APIs (101 client tests) | **Not yet looked at in a browser** against the live stack |
| **Autoscaling and load generator** | Done and verified live | Ramp load scaled 2 to 4 replicas and back to 2; per-replica load stayed even |
| **MariaDB primary + replica, TLS, personal accounts** | Done and verified live | Replication over TLS, replica read-only, accounts without TLS refused, accounts replicate; 249 server tests |
| **Failover drill** | Done and verified live | `db-failover.sh drill`: promote, repoint API, write accepted, old primary rejoined, no data lost |
| **HTTPS on Nginx, CSP, security headers** | Done and verified | TLS 1.2/1.3 only, redirect with `HTTPS_REDIRECT=on`, 15 smoke tests, 5 Playwright journeys over HTTPS |
| **Trivy, pip-audit, npm audit, Dependabot (CI)** | Written, **not run on GitHub**; local Trivy scan found only "no USER in Dockerfile" on a few images | `.github/workflows/ci.yml`, `security-weekly.yml` |
| Ansible roles for Redis, replica and TLS; Molecule replication scenario; final regression | **Not done** | Docker Compose has these; the Ansible/AWS side does not yet |
| **Deployment to real AWS** | **Not done** | Needs the owner's AWS account; see [section 10.10](#1010-aws-deployment-guide) |

Also worth knowing:

- The local Docker stack was rebuilt from scratch with every profile during this work. Certificates are generated by `bash cloud/scripts/gen-cert.sh`.
- From Windows, the stack is reachable only while a WSL process is running; use `127.0.0.1` rather than `localhost` for browsers.
- The local Ansible lab was last deployed before migrations, Redis and metrics existed. Re-running `site.yml` brings it up to date (the old database would be adopted and upgraded automatically). The Ansible side does **not** yet know about Redis or Prometheus multiprocess mode (see [section 16](#16-remaining-work)).
- A full regression of every suite has not been re-run since the migrations, cache and metrics changes; the server suite and the client unit/integration suite have.

---

## 2. Architecture

```
                    visitor / administrator (browser)
                                  |
                                  |  HTTP :80 (published as :8080 locally)
                                  v
        +-------------------------------------------------------+
        |  WEB TIER  (EC2 "webserver")                          |
        |                                                       |
        |   Nginx                                               |
        |    - serves the built React app (static files)        |
        |    - /api/*  reverse proxy -> Gunicorn                |
        |    - security headers, gzip, long-term asset caching  |
        |    - sends X-Request-ID, X-Forwarded-For              |
        |                                                       |
        |   Gunicorn + Flask API  (several workers, N replicas) |
        |    - stateless: signed admin tokens, no sessions      |
        |    - /api/healthz  /api/readyz  /metrics              |
        +-----------+--------------------------+----------------+
                    | SQL (private network)    | cache + rate-limit counters
                    v                          v
        +----------------------+      +-------------------+
        |  DATABASE TIER       |      |  Redis            |
        |  (EC2 "dbserver")    |      |  (shared by every |
        |                      |      |   API replica)    |
        |  MariaDB             |      +-------------------+
        |   learnhub_db        |
        |   - courses          |  <------- read-only SQL -------+
        |   - students         |                                |
        |   - enrollments      |                    +-----------+-----------+
        +----------------------+                    |  WORKER TIER          |
                                                    |  (EC2 "worker")       |
                                                    |  systemd timers:      |
                                                    |   01:30 daily report  |
                                                    |   02:00 DB backup     |
                                                    +-----------------------+

   Managed from one control node (WSL Ubuntu) over SSH by Ansible:
     users, software, log directories, services, firewall, secrets (vault)
```

**Three tiers, three Ansible groups.** The case study asks for `webservers`, `dbservers` and `workers`; the architecture maps one-to-one onto them.

**Cloud-native properties** the design relies on:

| Property | How it is achieved |
|---|---|
| Stateless services | Admin sign-in uses signed, time-limited tokens; no server-side session. Any API replica can serve any request. |
| Configuration from the environment | Every setting is an environment variable (`server/app/config.py`); the same code runs on SQLite locally and MariaDB on AWS by changing `DATABASE_URL`. |
| Health probes | `/api/healthz` (liveness, never touches the database) and `/api/readyz` (readiness, checks the database). |
| Graceful degradation | The API starts and recovers if the database is down; the cache and rate limiter fail open if Redis is down. |
| Horizontal scaling | Replicas share nothing but the database and Redis; rate-limit counters and the cache live in Redis. |
| Infrastructure as code | Every server is configured from Ansible, idempotently, and can be rebuilt from scratch. |
| Versioned schema | Alembic migrations, applied once per release by `flask init-db`. |
| Observability | Metrics (Prometheus format), structured logs with request IDs, OpenTelemetry traces. |
| Least privilege | Separate database accounts for the app (read/write) and the worker (read-only); service accounts with no login shell; hardened systemd units. |
| Automated verification | Unit, integration, end-to-end, infrastructure and role tests, plus idempotence checks. |

---

## 3. Repository layout

```
CND/
├── README.md                     This document
├── ps.md                         The original problem statement and plan
├── idea.jpg                      The case study brief (Case Study 2)
├── .gitattributes                Forces LF line endings (scripts and templates run on Linux)
├── .github/workflows/ci.yml      CI pipeline
│
├── client/                       FRONTEND: React 18 + TypeScript (Vite)
│   ├── src/
│   │   ├── main.tsx              Entry: React Query client, tooltips, toaster
│   │   ├── App.tsx               Route table (AppRoutes) and router
│   │   ├── pages/                Catalogue, CourseDetail, MyLearning, NotFound
│   │   │   └── admin/            Login, RequireAdmin, Overview, Courses, Enrollments
│   │   ├── components/           CatalogueCard, SeatMeter, StatTile, StatusBadge, CourseSheet,
│   │   │   │                     layouts, states, wordmark
│   │   │   ├── ui/               button, field (input/select/textarea), dialog + sheet, misc
│   │   │   └── charts/           EnrollmentTrend, CategoryBars
│   │   ├── hooks/                useDebounce, useCountUp
│   │   ├── lib/                  api.ts, auth.ts, types.ts, schemas.ts, format.ts, categories.ts, utils.ts
│   │   └── styles/index.css      Design tokens (colour, type, spacing, motion)
│   ├── nginx.conf                Nginx site template used by the container
│   ├── nginx.main.conf           (Prepared for Nginx tracing; not yet used by the Dockerfile)
│   ├── Dockerfile                Build the site, serve it with Nginx
│   └── vite.config.ts            Dev proxy, chunking, Vitest configuration
│
├── server/                       BACKEND: Flask REST API
│   ├── app/
│   │   ├── __init__.py           Application factory, hooks, error handlers, init-db command
│   │   ├── config.py             All settings, from environment variables
│   │   ├── models.py             Course, Student, Enrollment
│   │   ├── auth.py               Admin tokens and the admin_required decorator
│   │   ├── errors.py             ServiceError family (400/404/409/429/503)
│   │   ├── cache.py              Redis connection and the catalogue cache
│   │   ├── limits.py             Rate limiter
│   │   ├── metrics.py            Prometheus metrics and /metrics
│   │   ├── logging_setup.py      Text or JSON logging, request IDs
│   │   ├── tracing.py            OpenTelemetry setup
│   │   ├── dbtools.py            Migration helpers (adopt old databases, upgrade)
│   │   ├── seed.py               Deterministic demo data
│   │   ├── routes/               public.py, admin.py, health.py, monitoring.py
│   │   └── services/             validation, enrollment, courses, stats, observability
│   ├── migrations/               Alembic: 0001_initial_schema, 0002_course_updated_at
│   ├── wsgi.py                   Entry point
│   ├── gunicorn.conf.py          Production server settings
│   ├── Dockerfile                Non-root image with a health check
│   └── requirements.txt
│
├── cloud/                        CLOUD FEATURES
│   ├── ansible/                  Infrastructure as code (the case study)
│   │   ├── ansible.cfg
│   │   ├── inventory.logical.ini 15 hosts, 3 groups
│   │   ├── inventory.aws.ini     The 3 real EC2 hosts
│   │   ├── inventory.lab.ini     The 3 local lab containers
│   │   ├── requirements.yml      Ansible collections
│   │   ├── group_vars/           all (+ encrypted vault.yml), webservers, dbservers, workers
│   │   ├── playbooks/            site, users, software, logging, database, application, workers, ping
│   │   ├── roles/                common, users, python, java, git, logging, nginx, mariadb,
│   │   │                         learnhub_api, learnhub_web, worker
│   │   └── docs/troubleshooting-unreachable.md
│   ├── worker/                   enrollment_report.py, backup_db.sh, scheduler.sh, Dockerfile
│   ├── docker/                   docker-compose.yml, initdb/, observability/ (configs)
│   ├── aws/README.md             Step-by-step AWS setup
│   └── scripts/                  setup-wsl.sh, init-vault.sh, ansible.sh, lab-up.sh, lab-down.sh, stack.sh
│
└── test/                         ALL AUTOMATED TESTS (see test/README.md)
    ├── server/                   pytest: unit/ and integration/
    ├── client/                   Vitest: unit/, integration/ (+ MSW mock API); Playwright: e2e/
    └── cloud/                    worker/, smoke/, infra/ (testinfra), molecule/ (2 scenarios)
```

---

## 4. Technology stack

| Layer | Technology | Why |
|---|---|---|
| Frontend | React 18, TypeScript, Vite 6, React Router 6 | Single-page app, fast builds |
| Data fetching | TanStack Query | Caching, loading and error states, retries |
| UI | Tailwind CSS v4 (design tokens in `@theme`), Radix primitives (dialog, tooltip), Recharts, lucide-react, sonner | Accessible components and charts without a heavy UI kit |
| Forms | react-hook-form + zod | Client-side validation that mirrors the server |
| Fonts | Source Serif 4 and Source Sans 3 (self-hosted via `@fontsource-variable`) | No third-party font requests |
| Backend | Python 3.12, Flask 3, Flask-SQLAlchemy, SQLAlchemy 2.0 (pinned below 2.1), Flask-Migrate (Alembic), Flask-CORS | Small, explicit REST API |
| Database | MariaDB 11.4 (SQLite for local development and tests) | Production-grade relational store |
| Cache and counters | Redis 8 | Shared by all API replicas |
| App server | Gunicorn | Multi-process WSGI server |
| Web server | Nginx 1.27 | Static files, reverse proxy, headers |
| Process management | systemd (services and timers) | Restarts, scheduling, sandboxing |
| Automation | Ansible 2.22 with ansible-vault | Configures every server |
| Containers | Docker, Docker Compose | Portable local stack, the lab, CI |
| Observability | prometheus-client, OpenTelemetry (Flask, SQLAlchemy, Redis), Prometheus, Loki, Grafana Alloy, Jaeger v2, Grafana | Metrics, logs, traces |
| Testing | pytest, fakeredis, Vitest, Testing Library, MSW, Playwright, testinfra, Molecule, ansible-lint | Every layer |
| CI | GitHub Actions | Lint, test, build on every push |

---

## 5. What the application does

### Public site

| Page | Route | What it does |
|---|---|---|
| **Catalogue** | `/` | Course cards with search (title, code, instructor), category chips, level filter, live "seats left" meters. Filters live in the URL, so a filtered view can be shared. Skeletons while loading, an empty state with a reset, an error state with retry. |
| **Course detail** | `/courses/:id` | The full course (instructor, level, duration, enrolled count, seat meter) and an enrollment form (name and email) with per-field errors. Shows a success state with a link to My learning; disables the form when the course is full. |
| **My learning** | `/my-learning` | Look up a student by email: profile header, counts (courses, in progress, weeks of study) and the list of enrolled courses with dates and status. |
| **Not found** | any other path | A way back to the catalogue. |

The footer shows a status badge: **which server answered** (`X-Served-By` host name via `/api/readyz`) and the database engine, refreshed every 15 seconds. During the demo this proves which web node handled the request.

### Admin panel (`/admin`)

| Page | What it does |
|---|---|
| **Sign in** | Username and password; a wrong password is explained, five failed attempts in a minute are blocked (429). |
| **Overview** | Four stat tiles (students, courses, enrollments with 7-day trend, average seat fill) with a one-time count-up; a 30-day enrollment chart; enrollments by category; seat fill per course; a **System health** panel (web node, database engine and host, query latency, uptime, version, from the readiness probe); the eight most recent enrollments. |
| **Courses** | Sortable, paginated table; search and category filter; add and edit in a side sheet with field-level server errors; delete behind a confirmation dialog that states how many enrollments will be removed. |
| **Enrollments** | Searchable table, filter by course, **CSV export**. |
| Sidebar | Overview, Courses, Enrollments; "View public site"; sign out. Slides in from a menu button on phones. |

*Monitoring, Load balancing and Database pages are planned but not built yet (see [section 16](#16-remaining-work)).*

### Visual design: "Library catalogue"

The look is based on a university library: catalogue cards, cloth-bound book spines, brass fittings and ink. Colour has one job each:

| Token | Hex | Used for |
|---|---|---|
| Ink | `#16243a` | Text, headings, admin sidebar |
| Chalk | `#f5f6f8` | Page background |
| Paper | `#ffffff` | Panels and cards |
| Bookcloth | `#2e5e4e` | Primary actions, positive states |
| Brass | `#a8781e` | Active navigation mark, "few seats left", focus ring |
| Slate | `#5b6575` | Secondary text |
| Rule | `#dde1e7` | Borders |
| Brick | `#a23b2a` | Errors, destructive actions, "course full" |

Each course category has a **spine colour** (a strip on the card's left edge) and the category name is always printed next to it, so colour is never the only signal. The memorable element is the **catalogue card**: spine, course code in the corner like a library call number, and a seat meter along the bottom.

Type scale (ratio 1.25 on 16 px): 12, 14, 16, 20, 25, 31, 39 px. Two radii by hierarchy (6 px controls, 10 px panels). Panels are bordered, not shadowed; only clickable cards lift on hover. Numbers use tabular figures.

---

## 6. Backend logic in detail

### 6.1 Structure

Requests flow **route, then service, then model**:

- `routes/` parse the request, apply decorators (`@admin_required`, `@rate_limit(...)`) and return JSON.
- `services/` hold the rules and talk to the database: `validation.py` (pure checks, no database), `enrollment.py`, `courses.py`, `stats.py`, `observability.py`.
- `models.py` defines the three tables.

Errors are raised as `ServiceError` subclasses (`ValidationError` 400, `NotFoundError` 404, `ConflictError` 409, `RateLimited` 429, `UpstreamUnavailable` 503) and one handler turns them into JSON with the right status and headers.

### 6.2 Enrollment (the core rule)

`services/enrollment.py: enroll_student`

1. **Validate** name (2 to 100 characters), email (must look like an address, lower-cased) and a whole-number `course_id`. All problems are reported at once, per field.
2. **Course exists?** Otherwise 404.
3. **Find or create the student** by email. A new student is flushed (not committed) so an id exists.
4. **Duplicate?** If this student is already enrolled in this course, roll back and answer **409**. Rolling back means a rejected enrollment never leaves a half-created student behind.
5. **Capacity?** If the course already has `capacity` enrollments, roll back and answer **409** "course is full".
6. **Insert and commit.** If two web nodes race on the same student and course, the database's unique constraint raises `IntegrityError`, which is caught and also answered **409**. The constraint is the last line of defence; the application check is only there to give a friendly message first.
7. On success: bump the catalogue cache version (seats left changed), count the outcome in metrics, return the enrollment with **201**.

Outcomes are counted as `created`, `duplicate`, `full` or `invalid`.

### 6.3 Course administration

`services/courses.py`

- **Create:** validate every field; the code must be unique (409 with a field error otherwise).
- **Update:** partial validation (only supplied fields); the code must stay unique; **capacity cannot be set below the current number of enrollments** (409).
- **Delete:** removes the course and, by cascade, its enrollments (students are kept).
- **Search:** case-insensitive match on title, description, instructor and code; optional category and difficulty filters; results sorted by code; each row carries `enrolled` and `seats_left` computed from one grouped query.

### 6.4 Validation rules

| Field | Rule |
|---|---|
| Student name | 2 to 100 characters |
| Email | `local@domain.tld` shape, stored lower-case |
| Course code | `AAA-123`: 2 to 4 capital letters, a dash, 3 digits; stored upper-case; unique |
| Title / description / category / instructor | Required; at most 150 / 2000 / 60 / 100 characters |
| Difficulty | `Beginner`, `Intermediate` or `Advanced` |
| Duration | Whole weeks, 1 to 52 |
| Capacity | Whole seats, 1 to 500 |

Booleans are rejected where numbers are expected. The client repeats the same rules with zod so most mistakes are caught before a request is sent.

### 6.5 Admin authentication

`auth.py`

- Credentials are compared with `hmac.compare_digest` (constant time) against `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
- A successful login returns a **signed, time-limited token** (itsdangerous `URLSafeTimedSerializer`, salt `learnhub-admin`, default lifetime 8 hours). Nothing is stored on the server, so **any replica can verify any token**.
- `@admin_required` reads `Authorization: Bearer <token>`; missing, malformed, tampered or expired tokens get **401** with a specific message; a wrong role gets 403.
- Failed logins are logged with the client IP; logins are rate limited (below).
- The browser keeps the token in `sessionStorage`, so closing the tab signs out.

### 6.6 Statistics for the dashboard

`services/stats.py`

- `daily_series(30)` returns 30 consecutive days with zeros for empty days.
- `by_category()` uses an outer join, so categories with no enrollments still appear, sorted by count.
- `course_fill()` returns each course's enrolled count, capacity and fill ratio, sorted by demand.
- `overview()` adds totals, the average fill rate, enrollments in the last 7 days versus the 7 before (the dashboard's trend), and the 8 most recent enrollments.

### 6.7 Demo data

`seed.py` loads **12 courses, 70 students and 300 enrollments**, the same every time (a fixed random seed). Course popularity is weighted, enrollment dates are spread over the last 30 days with more recent days busier, capacity is never exceeded, and a fraction of older enrollments are marked `completed`. Seeding is idempotent.

### 6.8 Startup, readiness and failure handling

- `_init_database` waits for the database with linear back-off (`DB_CONNECT_RETRIES` x `DB_CONNECT_DELAY`) and **never crashes the process**. If the database stays down, the API still starts; `/api/readyz` answers 503 and data endpoints answer a clear 503.
- A hook in `before_request` retries initialisation every 5 seconds until the database is back, so the app heals itself.
- Safe to run from many processes at once: Gunicorn workers and several web nodes may race to initialise, and whoever loses simply finds the work done.
- `/api/healthz` is **liveness** and never touches the database; `/api/readyz` is **readiness** and returns the database engine, host and latency, the Redis state, the serving host name, uptime and version (HTTP 503 if the database is unreachable). Redis being down does **not** make the API "not ready".
- Unexpected exceptions return a generic JSON 500 and are logged with a stack trace; database errors during a request return 503.

### 6.9 Database migrations (Alembic)

- `server/migrations/` holds **`0001_initial_schema`** (the three tables) and **`0002_course_updated_at`**, which adds `courses.updated_at` in three steps so it works on tables that already hold rows: add the column nullable, backfill it from `created_at`, then make it NOT NULL and indexed.
- **`flask --app wsgi init-db`** is the release step run by Ansible and by Compose before the web tier starts: wait for the database, **adopt** a database that predates migrations (tables but no `alembic_version`: stamp it `0001`, or `0002` if `updated_at` already exists), upgrade to the latest revision, load the demo data once, and print one stable line such as `init-db: schema 0001 -> 0002; seeded courses=0 enrollments=0`. Ansible reads that line to decide whether anything *changed*.
- Real databases get their schema only from migrations. `AUTO_CREATE_TABLES` (default on only for SQLite) lets a throwaway local file create tables directly from the models.
- `render_as_batch` lets Alembic alter tables on SQLite. The generated `env.py` was changed to `fileConfig(..., disable_existing_loggers=False)`: by default Alembic silently disables the application's loggers when migrations run in-process.
- Commands: `flask --app wsgi db upgrade | downgrade 0001 | current | check` (`check` fails if the models and migrations disagree).

### 6.10 Redis catalogue cache

`cache.py` (cache-aside, **version-counter invalidation**)

- Cached endpoints: `GET /api/courses` (per query string), `GET /api/courses/<id>`, `GET /api/meta`. Responses carry `X-Cache: HIT`, `MISS` or `BYPASS`.
- Every key embeds a **catalogue version number** stored in Redis. Any change (an enrollment, or an admin create, edit or delete) increments it. Old keys are simply never read again and expire on their own (`CACHE_TTL`, default 15 s). No key scanning or deleting is needed, and a slow request that began before a change can never serve stale data.
- **Fails open:** if Redis is not configured or is unreachable, the API computes the answer itself and reports `BYPASS`. Failures are logged at most every 30 seconds. Timeouts are 0.5 s so a slow Redis cannot slow the API.
- Cache fills read the primary database (never a future replica).

### 6.11 Rate limiting

`limits.py` (a small fixed-window limiter, written in-house)

| Scope | Default | Applies to |
|---|---|---|
| `default` | 240 per minute | Every `/api/` request (per client IP) |
| `enroll` | 10 per minute | `POST /api/enrollments` |
| `login` | 5 per minute | `POST /api/admin/login` (brute-force protection) |

- Counters live in **Redis** (`INCR` plus `EXPIRE`), so all replicas and workers share one count. Without Redis, or if it fails mid-flight, an in-process counter takes over, so the limiter is never a single point of failure.
- Over the limit: **429** with JSON `{error, retry_after}` and a `Retry-After` header. The correct password is also blocked once over the limit, so a brute-forcer cannot keep guessing.
- **Real client IP:** the API sits behind Nginx, so `request.remote_addr` would be Nginx. `ProxyFix` (one trusted hop, `TRUSTED_PROXIES`) takes the client from `X-Forwarded-For`; otherwise every visitor would share one bucket.
- **Exempt:** `/api/healthz`, `/api/readyz`, CORS preflights, and requests carrying the secret `X-Loadtest-Key` header (reserved for the planned load generator).
- Each limited request is logged and counted in metrics (`rate_limited_total`).
- The limiter is per application instance (not a module global), which keeps state out of tests and out of other apps in the same process.

### 6.12 Observability inside the API

- **Metrics** (`metrics.py`), served at `/metrics`, deliberately *outside* `/api/` so the Nginx proxy rule for `/api/` never exposes it:
  `http_requests_total{method,route,status}` (route is the URL template, so `/api/courses/<int:course_id>` is one series), `http_request_duration_seconds` (histogram), `http_requests_in_flight`, `enrollments_total{outcome}`, `cache_requests_total{result}`, `rate_limited_total{scope}`, `learnhub_replica_info{hostname,version}`.
  Gunicorn runs several workers per replica, so `prometheus_client` runs in **multiprocess mode** (`PROMETHEUS_MULTIPROC_DIR`): each worker writes memory-mapped files and `/metrics` merges them. `gunicorn.conf.py` cleans the directory at start and marks dead workers.
- **Request IDs:** every request has an ID (Nginx's `X-Request-ID`, else a generated one), returned in the response and attached to every log line.
- **Structured logs** (`LOG_FORMAT=json`): one JSON object per line with time, level, logger, message, host, `request_id`, `trace_id` and, for access lines, method, path, status, duration and client IP; exceptions included. In JSON mode Flask's default text handler is removed so lines are not logged twice.
- **Tracing** (`tracing.py`, off unless `OTEL_EXPORTER_OTLP_ENDPOINT` is set): OpenTelemetry spans for Flask, SQLAlchemy and Redis exported over OTLP/HTTP; health, readiness and metrics requests are excluded. SQLAlchemy is **pinned below 2.1** because the OpenTelemetry SQL instrumentation does not support 2.1 and would silently produce no database spans.
- **Admin monitoring API** (`routes/monitoring.py`, `services/observability.py`, admin only): reads Prometheus (summary and chart series via PromQL), Loki (log search) and Jaeger (trace list and span waterfall) on the admin's behalf and returns display-ready JSON; answers 503 with a hint if the stack is not running. *No UI or tests for it yet.*

### 6.13 Response headers

| Header | Meaning |
|---|---|
| `X-Served-By` | Host name of the API replica that answered (shown in the UI badge) |
| `X-Request-ID` | The request's ID, for correlating logs and traces |
| `X-Cache` | `HIT`, `MISS` or `BYPASS` on cached endpoints |
| `Retry-After` | Seconds to wait after a 429 |
| `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` | Added by Nginx |

---

## 7. REST API reference

All paths are under `/api`. Bodies are JSON. Errors look like `{"error": "message"}` plus `{"fields": {"name": "message"}}` for validation problems.

### Public

| Method | Path | Behaviour | Notable responses |
|---|---|---|---|
| GET | `/courses?q=&category=&difficulty=` | List and search; cached | 200 |
| GET | `/courses/{id}` | One course with `enrolled` and `seats_left`; cached | 200, 404 |
| GET | `/meta` | Categories, difficulties, platform totals; cached | 200 |
| POST | `/enrollments` | `{name, email, course_id}` enrolls a student (rate limited, 10/min) | 201, 400 fields, 404, 409 duplicate or full, 429 |
| GET | `/students/{email}/enrollments` | A student's enrollments, newest first | 200, 404 |

### Admin (`Authorization: Bearer <token>`)

| Method | Path | Behaviour | Notable responses |
|---|---|---|---|
| POST | `/admin/login` | `{username, password}` returns `{token, username}` (5/min) | 200, 401, 429 |
| GET | `/admin/stats` | Totals, 30-day series, by category, course fill, recent | 200, 401 |
| GET | `/admin/enrollments?q=&course_id=&format=csv` | Enrollment records; `format=csv` downloads a file | 200, 401 |
| POST | `/admin/courses` | Create a course | 201, 400, 409 (duplicate code) |
| PUT | `/admin/courses/{id}` | Partial update | 200, 400, 404, 409 (code, or capacity below enrolled) |
| DELETE | `/admin/courses/{id}` | Delete with its enrollments | 204, 404 |
| GET | `/admin/monitoring/summary` | Request rate, error rate, p95, cache hit ratio, replicas up, enrollments per minute | 200, 503 if the stack is not running |
| GET | `/admin/monitoring/series?range=15m\|1h\|6h\|24h` | Chart series | 200, 400, 503 |
| GET | `/admin/monitoring/logs?service=&level=&q=&minutes=&limit=` | Log search | 200, 503 |
| GET | `/admin/monitoring/traces`, `/traces/{id}` | Trace list and span waterfall | 200, 503 |

### Operations

| Method | Path | Behaviour |
|---|---|---|
| GET | `/api/healthz` | Liveness: `{"status": "ok"}` |
| GET | `/api/readyz` | Readiness: database, Redis, host, uptime, version; 503 if the database is unreachable |
| GET | `/metrics` | Prometheus metrics (not under `/api`, not proxied by Nginx) |

---

## 8. Database

**Engine:** MariaDB 11.4 (SQLite for development and most tests). Database `learnhub_db`, character set `utf8mb4`.

### Tables

**`courses`**

| Column | Type | Notes |
|---|---|---|
| `course_id` | integer, primary key | |
| `code` | varchar(12) | Unique, e.g. `CND-401` |
| `title` | varchar(150) | |
| `description` | text | |
| `category` | varchar(60) | Indexed |
| `instructor` | varchar(100) | |
| `difficulty` | varchar(20) | Beginner, Intermediate or Advanced |
| `duration_weeks` | integer | |
| `capacity` | integer | Default 60 |
| `created_at` | datetime | UTC |
| `updated_at` | datetime | UTC, indexed, refreshed on every change (migration 0002) |

**`students`**: `student_id` (pk), `name`, `email` (unique, indexed), `created_at`.

**`enrollments`**: `enrollment_id` (pk), `student_id` and `course_id` (foreign keys, `ON DELETE CASCADE`), `enrollment_date` (indexed), `status` (`active` or `completed`). **Unique on (`student_id`, `course_id`)**: the guarantee that nobody enrolls twice, even under a race. `course_id` is indexed.

**Relationships:** many-to-many between students and courses through `enrollments`. Deleting a course deletes its enrollments; students are kept.

### Accounts (in the Ansible and Compose deployments)

| Account | Rights | Used by |
|---|---|---|
| `learnhub` | `ALL` on `learnhub_db`, granted per web-server address | The API |
| `learnhub_report` | `SELECT, SHOW VIEW, TRIGGER, LOCK TABLES` only, granted per worker address | The worker (report and `mysqldump`) |
| `root` | Unix-socket authentication on the database host only | Ansible, when configuring MariaDB |

Anonymous users and the `test` database are removed. MariaDB listens only on the private address.

---

## 9. Frontend logic in detail

### 9.1 Routing and loading

`App.tsx` defines `AppRoutes` (separate from the router so tests can mount it in memory):

- Public routes sit inside `PublicLayout` (top navigation, footer with the status badge).
- `/admin/login` is standalone; `/admin/*` is wrapped in `RequireAdmin` and `AdminLayout` (ink sidebar).
- Admin pages are **lazy loaded**, so the chart library (about 110 KB gzipped) is downloaded only by administrators. The public catalogue ships about 150 KB gzipped.

### 9.2 Talking to the API (`lib/api.ts`)

- One `request()` helper builds the URL (`/api` by default), sets JSON headers, adds the bearer token for admin calls, and understands 204.
- Failures become `ApiError` with `status`, a human `message`, per-field messages and, for 429, `retryAfter` (from the `Retry-After` header or the body).
- A network failure becomes status 0 with "Cannot reach the LearnHub server. Check your connection and try again."
- **A 401 on an admin call clears the session and fires a window event** that `RequireAdmin` listens for, sending the admin back to sign-in with a "session expired" notice and remembering the page they wanted.
- Aborted requests (the user typed another letter) are not reported as errors.
- `readiness()` keeps the body even when the API answers 503, so the UI can show *why*.

### 9.3 State and data

- **TanStack Query** caches results (default 30 s fresh), refetches stats every 60 s and readiness every 15 s, and does not retry client errors (4xx) but retries network blips and 5xx twice.
- Search boxes are **debounced 250 ms**; catalogue filters are kept in the URL; previous results stay on screen (dimmed) while a new search loads.
- After mutations the right queries are invalidated (courses, meta, admin stats, the single course).

### 9.4 Forms

react-hook-form with zod schemas that mirror the server rules. Errors appear under the field, are tied to the input for screen readers, and server field errors (for example "code already in use") are placed on the same fields. Buttons show a spinner and are disabled while submitting.

### 9.5 Notable behaviours

- **Seat meter** turns brass when 15% or fewer seats remain and brick when full; it is an ARIA `meter`.
- **Stat tiles** count up once on first load (skipped under reduced motion).
- **CSV export** downloads through a temporary link created from the response, with a dated file name.
- **Delete confirmation** states how many enrollments will also be removed.
- **Toasts** repeat the action name ("Course added", "Course deleted") so the vocabulary stays consistent.
- **Admin table**: sort by column (with `aria-sort`), pagination, per-row edit and delete with tooltips.

### 9.6 Accessibility and motion

Visible keyboard focus (2 px brass outline), skip-to-content link, semantic landmarks and tables with scoped headers, 44 px touch targets, contrast of at least 4.5:1, labelled icon buttons, no emoji icons. Motion is limited to one staggered fade-in of catalogue cards, a 2 px lift on hover, short dialog and sheet transitions and the count-up, and **all of it is switched off under `prefers-reduced-motion`**. The page never scrolls sideways at 375, 768 or 1440 px.

---

## 10. Cloud features

### 10.1 Ansible: how the case study is answered

| Case study item | Where it is answered |
|---|---|
| **Q1: inventory with webservers, DB servers, worker nodes** | `inventory.logical.ini`: 15 hosts (6 web, 3 db, 6 worker) in three groups under a parent group `lab`. `inventory.aws.ini`: the 3 real EC2 hosts. `inventory.lab.ini`: the 3 local lab containers. Group variables in `group_vars/`. `ansible-inventory --graph` shows the tree. |
| **Q2: student accounts with specific permissions** | `playbooks/users.yml` and the `users` role (see below) |
| **Q3: roles for Python, Java and Git, and the role structure** | `roles/python`, `roles/java`, `roles/git`; every role has `tasks/`, `defaults/`, `handlers/`, `vars/`, `templates/`, `meta/` as needed |
| **Q4: an UNREACHABLE server** | `ansible/docs/troubleshooting-unreachable.md`, the `ping.yml` playbook, `log_path` and retry files in `ansible.cfg`, and a rehearsed drill |
| Automate: user creation, software installation, log directory setup, service configuration | The `users`, `python/java/git`, `logging`, and `learnhub_api` / `learnhub_web` / `mariadb` / `worker` roles |

### 10.2 Ansible configuration

`ansible.cfg` sets: 15 forks, 15 s timeout, `log_path = logs/ansible.log` (every run is kept for troubleshooting), retry files in `retry/` (so a failed host list can be reused with `--limit @retry/site.retry`), `force_handlers` (a queued reload still runs if a later task fails), SSH pipelining, and `StrictHostKeyChecking=accept-new` (trust a host the first time, refuse if its key later changes), with keep-alives.

**Secrets:** `group_vars/all/vault.yml` holds four values, each encrypted with `ansible-vault encrypt_string`: the database app password, the database report password, the API secret key and the admin password. The vault password lives in `~/.learnhub/vault_pass` in WSL, never in the repository. `cloud/scripts/init-vault.sh` creates both with random values.

**Variables:** `group_vars/all/main.yml` (service account, log paths, lab groups and users, expiry date, database names and users, the database host), `webservers.yml` (Gunicorn bind and workers, web root, firewall), `dbservers.yml` (bind address, allowed client addresses, buffer pool, firewall), `workers.yml` (report and backup directories, retention, schedules, Java package).

### 10.3 The playbooks

| Playbook | Purpose |
|---|---|
| `site.yml` | The whole deployment, in dependency order: users, software, logging, database, application, workers |
| `users.yml` | `common` and `users` roles on every host |
| `software.yml` | `python` and `git` everywhere, `java` on the workers |
| `logging.yml` | Log directories and rotation |
| `database.yml` | `mariadb` on the DB tier |
| `application.yml` | `learnhub_api` and `learnhub_web` on the web tier, **rolling one server at a time** (`serial: 1`) so the others keep serving |
| `workers.yml` | The `worker` role |
| `ping.yml` | First check for an unreachable host: SSH works and sudo works |

Every task is **idempotent**: a second `site.yml` reports `changed=0` on every host.

### 10.4 The roles

| Role | What it does |
|---|---|
| **common** | Base packages (acl, curl, htop, logrotate, rsync, tzdata, unzip, vim, certificates); time zone; the `learnhub` system group and account (**no login shell**) with `/opt/learnhub`; `/etc/learnhub` (0750, root:learnhub) for secrets files; **UFW firewall**: allow the tier's ports, allow restricted ports only from named sources, deny everything else inbound. |
| **users** | Groups `students` (gid 3001), `labadmins` (3002) and `learnhub-readers` (3003). Accounts `student01`..`student03` and `labadmin`: **no password, SSH keys only**; student accounts **expire at the end of the semester** (the date is converted to epoch seconds); private home directories (0750); optional SSH keys installed. A shared workspace `/srv/lab-shared` (group-writable, **setgid**, 2770). A sudoers drop-in, **validated with `visudo` before it is installed** (a broken file could lock everyone out), that lets `labadmins` run **only** `systemctl status/restart/list-timers learnhub-*` and `journalctl -u learnhub-*`. Students get no sudo at all. |
| **python** | `python3`, `venv`, `pip`, `setuptools`; reports the version. |
| **java** | OpenJDK 17 (headless runtime); exports `JAVA_HOME` for login shells through `/etc/profile.d/java.sh`; reports the version. |
| **git** | Installs Git and applies system-wide defaults (default branch `main`, `pull.rebase=false`, a safe directory). |
| **logging** | Service accounts join `learnhub-readers` so they can enter the log root; `/var/log/learnhub` (0750 root:learnhub-readers) with `api`, `nginx` and `worker` subdirectories (**setgid** 2750, so new files join the readers group); existing logs forced to **0640** so readers can read but never alter them; **logrotate**: daily, 14 kept, compressed, `copytruncate`. |
| **mariadb** | Installs MariaDB; renders `50-server.cnf` (**bind to the private address only**, `skip-name-resolve`, connection limit, InnoDB buffer pool, `utf8mb4`, error log and slow-query log); starts and enables the service; removes anonymous users and the `test` database; creates `learnhub_db`; creates the **app user per web-server address** and the **read-only report user per worker address** (passwords never logged: `no_log`); waits for the port. |
| **nginx** | Installs Nginx; hides the version; removes the default site; handlers **test the configuration before reloading**, so a typo can never take the site down. |
| **learnhub_api** | Copies the API source, `migrations/`, `wsgi.py`, `gunicorn.conf.py` and `requirements.txt`; installs dependencies in a **virtual environment** as the service account; writes `/etc/learnhub/api.env` (0640, secrets from the vault); runs **`flask init-db` once** (`run_once`) for migrations and demo data, reporting "changed" only if the schema moved or data was seeded; installs the systemd unit; waits until `/api/readyz` answers. |
| **learnhub_web** | Checks the React build exists on the control node (clear message if not); publishes it; renders the Nginx site (API proxy, gzip, long-term caching for fingerprinted assets, `no-cache` for the HTML shell, security headers, single-page-app fallback, per-service logs); enables it; smoke-tests `/` and `/api/readyz` through Nginx. |
| **worker** | Installs the MariaDB client; creates the worker directories with the right permissions (reports readable by the readers group, **backups private to the service account**); copies the jobs; installs their dependencies in a virtual environment; writes `/etc/learnhub/worker.env` (the **read-only** account); installs and enables the systemd services and timers; checks the database is reachable. |

### 10.5 systemd units

**`learnhub-api.service`** runs Gunicorn as the `learnhub` user, with `Restart=always`, a graceful stop timeout, and hardening: `NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=strict` (read-only filesystem except its log directory), `ProtectHome`, and `UMask=0027` (files it creates are not group-writable, so log readers cannot alter logs).

**Worker timers** (`learnhub-report.timer` at 01:30 and `learnhub-backup.timer` at 02:00 server time): `Persistent=true` (a missed run happens at the next boot, for example if the instance was stopped overnight) and `RandomizedDelaySec=120`. Their services are `Type=oneshot` with the same hardening.

### 10.6 The worker jobs

- **`enrollment_report.py`**: connects with the read-only account (retrying with back-off), runs one grouped SQL query, and writes `enrollment-summary-YYYY-MM-DD.csv` (code, title, category, instructor, capacity, enrolled, seats left, fill rate, new in the last 24 hours, completed). The file is written to a temporary name and renamed, so a reader never sees a half-written report. Reports older than `REPORT_RETENTION_DAYS` (30) are pruned; files with unexpected names are left alone. Exit codes: 0 success, 1 database unavailable, 2 not configured.
- **`backup_db.sh`**: `mysqldump --single-transaction` (a consistent snapshot without locking), compressed with gzip, written with `umask 077` (owner only, because it contains personal data), the password passed through the environment and never the command line, verified with `gzip -t`, and backups older than `BACKUP_RETENTION_DAYS` (7) pruned.
- **`scheduler.sh`**: only in the container; runs both jobs at start-up and then every `WORKER_INTERVAL_SECONDS`. On EC2 the systemd timers do this job.

### 10.7 Docker

**Images**

| Image | Notes |
|---|---|
| `server` | `python:3.12-slim`, dependencies installed first (layer caching), runs as a **non-root user**, `HEALTHCHECK` on `/api/healthz`, starts Gunicorn |
| `client` | Multi-stage: Node 22 builds the site, then Nginx 1.27 serves it. The Nginx template is rendered with `envsubst` (`API_UPSTREAM`); health check on `/nginx-health` |
| `worker` | `python:3.12-slim` plus the MariaDB client; non-root; runs `scheduler.sh` |

**Compose stack** (`cloud/docker/docker-compose.yml`)

| Service | Role |
|---|---|
| `mariadb` | MariaDB 11.4 with a volume; an init script creates the read-only report account on first start; health check |
| `redis` | Redis 8, password protected, 64 MB limit with LRU eviction, **no persistence** (it is only a cache and counter store) |
| `init-db` | One-shot release step: migrations and demo data, then exits |
| `server` | **Two API replicas** (stateless, Redis-backed) |
| `client` | Nginx serving the site and proxying `/api`; published as `localhost:8080` |
| `worker` | Report and backup jobs |
| `prometheus`, `loki`, `alloy`, `jaeger`, `grafana` | Profile `observability` (configured, not yet verified) |

Dependencies are ordered with health conditions (`service_healthy`, `service_completed_successfully`), services restart unless stopped, and the observability services have memory limits. The Nginx configuration re-resolves Docker's DNS every 2 seconds (so replicas added or removed are picked up) and retries another replica on a 502 or 503.

`cloud/scripts/stack.sh` starts the right combination: `up`, `up obs`, `up obs scaling`, `down`, `ps`, `logs`.

### 10.8 The local lab (a free stand-in for EC2)

`cloud/scripts/lab-up.sh` builds an Ubuntu 24.04 image with **systemd as PID 1, OpenSSH, an `ubuntu` user with key-only login and passwordless sudo**, generates an SSH key pair, creates a private network (172.30.0.0/24) and starts three containers: `web01` (.10), `db01` (.20), `worker01` (.30), with `--restart unless-stopped`. `inventory.lab.ini` points Ansible at them, so **the same playbooks, tests and demo run on your own machine at no cost**, and `lab-down.sh` removes it all.

### 10.9 Scripts

| Script | Purpose |
|---|---|
| `setup-wsl.sh` | Installs Docker, Compose and a Python environment with Ansible, ansible-lint, yamllint, Molecule, testinfra, SQLAlchemy and PyMySQL |
| `init-vault.sh` | Creates the vault password and the encrypted secrets (refuses to overwrite) |
| `ansible.sh` | Runs Ansible against `lab`, `aws` or `logical` with the project's config. It exists because Ansible ignores `ansible.cfg` in a world-writable directory and everything under `/mnt/c` in WSL is world-writable. |
| `lab-up.sh`, `lab-down.sh` | Start and remove the local three-machine lab |
| `stack.sh` | Start the Docker stack with optional profiles |

### 10.10 AWS deployment guide

`cloud/aws/README.md` is the full walkthrough. In short: create an ED25519 key pair; create three security groups (web: HTTP from anywhere and SSH from your IP; db: port 3306 **only from the web and worker groups** and SSH from your IP; worker: SSH from your IP); launch three Ubuntu 24.04 `t3.micro` instances (one per group); copy their public and private IPs into `inventory.aws.ini`; build the client; run `ping.yml`, then `site.yml` twice (the second proves `changed=0`). Open `http://<web public IP>/`; the footer shows *Served by web01*.

Cost notes: nothing in this repository creates or bills AWS resources; instances are created by hand in the owner's own account. Whether the free tier applies depends on when the account was created, so check **Billing, Free Tier**. Stop instances after each session, set a zero-spend budget alert first, and terminate everything after the evaluation. **This deployment has not been performed yet.**

### 10.11 Troubleshooting an UNREACHABLE host (case study Q4)

`ansible/docs/troubleshooting-unreachable.md` explains that UNREACHABLE means Ansible never got as far as running a task (the SSH path failed), as opposed to FAILED (a task errored on a reachable host). It maps each error message to the layer that failed (timeout or no route: network, instance stopped or security group; refused: sshd; permission denied: key or user; host key changed: rebuilt instance; python missing), then lists the commands: `ansible-inventory --host`, `ansible all -m ping`, `-vvvv`, `ssh -v`, the log file, a port check. It ends with the recovery (`--limit @retry/site.retry`). The drill was rehearsed on the lab: stop `db01`, watch it reported while the others carry on, diagnose, restart, resume only that host.

### 10.12 CI pipeline (`.github/workflows/ci.yml`)

| Job | What it does |
|---|---|
| `server` | Server unit and integration tests on SQLite with an 80% coverage gate; worker tests |
| `server-mariadb` | The integration tests again against a real MariaDB service container (this also proves the migrations) |
| `client` | Lint, type check, unit and integration tests, production build; uploads the build |
| `ansible` | Inventory graph, syntax check of every playbook, `ansible-lint` at the `production` profile |
| `molecule` | Role tests on fresh Ubuntu containers (runs when scenarios exist) |
| `stack` | Builds and starts the Compose stack, runs the smoke tests and the Playwright tests, prints logs on failure, always cleans up |
| `deploy` | Manual (`workflow_dispatch`) and gated by an `aws` environment; loads the SSH key, vault password and inventory from repository secrets and runs `site.yml` |

*The pipeline has been written but not yet executed on GitHub.*

### 10.13 Observability stack (configured, not yet verified)

`cloud/docker/observability/` contains: Prometheus (scrapes every API replica found through Docker DNS, 24-hour retention), Loki (single process, one day of retention), **Grafana Alloy** (ships every container's logs to Loki; Promtail is end-of-life), Jaeger v2 (OTLP receivers on 4317 and 4318), and Grafana with provisioned data sources (Prometheus, Loki, Jaeger, with a trace-ID link from logs to traces) and a 13-panel **"LearnHub overview"** dashboard (requests, errors, latency percentiles, per-replica load, cache hit ratio, rate limiting, enrollments, logs). Start it with `bash cloud/scripts/stack.sh up obs` (this also switches the API to JSON logs and traces).

---

## 11. Testing

Everything lives in `test/` (see `test/README.md` for the commands).

| Suite | Tool | What it proves | Result |
|---|---|---|---|
| Server unit | pytest | Validation, tokens, configuration, models and constraints, statistics, seed data, rate limiter | |
| Server integration | pytest, Flask test client | Every endpoint end to end: 409 for duplicates and full courses, 401 without a token, 503 when the database is down, safe start-up, migrations (upgrade, downgrade, backfill, adopting an old database, models match migrations), cache hit/miss/invalidation/outage, rate limits per scope and per IP across replicas, metrics, request IDs, JSON logs, tracing spans | **164 pass, about 97% coverage** (also run against real MariaDB) |
| Client unit | Vitest, Testing Library | Format helpers, schemas, API client (including 429), components | |
| Client integration | Vitest, Testing Library, MSW | Real pages and routes against a mocked API: search, filters, enrollment, My learning, admin sign-in and redirect, course add, edit and delete, sort, CSV export | **61 pass, about 97% coverage** |
| End-to-end | Playwright (Edge) | A browser drives a running app: the student journey on desktop and mobile, no sideways scrolling, the admin journey including CSV content | **5 pass** |
| Worker | pytest | SQL, CSV, retention, failure handling | **7 pass** |
| Smoke | pytest, requests | A running deployment: pages, readiness, DB on a separate host, headers, caching | **10 pass** on Compose and 10 on the lab |
| Infrastructure | testinfra | The real servers: users and permissions, packages, log directories, services, ports, grants, timers | **101 pass** across the 3 lab hosts |
| Role tests | Molecule (Docker) | Roles converge on a fresh Ubuntu host, a second run changes nothing, then testinfra verifies | **`base` (27) and `mariadb` (6) pass** |
| Lint | ansible-lint, ESLint, tsc | Style and correctness | **0 failures** at the `production` profile; ESLint and `tsc` clean |

**Key scenarios covered:** duplicate and full-course enrollment rejected; deleting a course removes its enrollments; admin endpoints refuse requests without a token; the readiness probe reports 503 when the database is down; the API starts and recovers when the database is unreachable; students cannot use sudo or write logs; the cache is invalidated by every change; repeated bad logins are blocked and the limit is shared across replicas; a second Ansible run changes nothing.

---

## 12. Running everything

### 12.1 Quickest: on Windows, no Docker

```powershell
# Terminal 1: API on http://127.0.0.1:5000 (SQLite, demo data loaded on first start)
cd C:\JJ\Sem-7\CND\server
.venv\Scripts\python wsgi.py

# Terminal 2: React app on http://localhost:5173
cd C:\JJ\Sem-7\CND\client
npm run dev
```

Open <http://localhost:5173>. Admin: <http://localhost:5173/admin>, username `admin`, password `admin123`.

### 12.2 The full Docker stack (inside WSL)

```bash
cd /mnt/c/JJ/Sem-7/CND
bash cloud/scripts/stack.sh up            # app, MariaDB, Redis, worker
bash cloud/scripts/stack.sh up obs        # + Prometheus, Loki, Alloy, Jaeger, Grafana
bash cloud/scripts/stack.sh down          # stop and remove
curl http://localhost:8080/api/readyz
```

From PowerShell, prefix with `wsl -e bash -c "..."` (Docker is installed only inside WSL). Opening `http://localhost:8080` from a Windows browser may fail after the Docker daemon restarts (see [section 17](#17-troubleshooting-and-gotchas)).

### 12.3 The Ansible lab and deployment

```bash
bash cloud/scripts/lab-up.sh                                   # three local "servers"
bash cloud/scripts/ansible.sh lab playbooks/ping.yml           # SSH and sudo reach all three
bash cloud/scripts/ansible.sh lab playbooks/site.yml           # full deployment (3 to 4 minutes)
bash cloud/scripts/ansible.sh lab playbooks/site.yml           # again: changed=0
bash cloud/scripts/ansible.sh logical ansible-inventory --graph
curl http://172.30.0.10/api/readyz
bash cloud/scripts/lab-down.sh
```

For AWS, build the client first (`cd client && npm ci && npm run build`), fill in `inventory.aws.ini` and use `aws` instead of `lab`. Read the admin password with `bash cloud/scripts/ansible.sh lab ansible web01 -m debug -a var=vault_admin_password`.

### 12.4 Tests

```powershell
server\.venv\Scripts\python -m pytest test/server --cov=server/app     # from the repo root
cd client; npm test; npm run test:coverage
$env:E2E_BASE_URL='http://localhost:5173'; $env:E2E_BROWSER_CHANNEL='msedge'; npm run test:e2e
```

```bash
source ~/.venvs/learnhub-cloud/bin/activate
BASE_URL=http://localhost:8080 pytest test/cloud/smoke
pytest test/cloud/infra --connection=ansible --sudo --ansible-inventory=cloud/ansible/inventory.lab.ini
cd test/cloud && molecule test --all
```

### 12.5 Ports and addresses

| Where | Address | What |
|---|---|---|
| Dev | `127.0.0.1:5000` | Flask API |
| Dev | `localhost:5173` | Vite dev server (proxies `/api`) |
| Compose | `localhost:8080` | Nginx (site and API) |
| Compose, observability profile | `127.0.0.1:9090`, `:3000`, `:16686` | Prometheus, Grafana, Jaeger |
| Lab | `172.30.0.10`, `.20`, `.30` | web01, db01, worker01 |
| Tests | `localhost:3307` | Throwaway MariaDB (3306 is the Windows MySQL) |

### 12.6 Default credentials (local use only)

| What | Value |
|---|---|
| Admin (dev and Compose) | `admin` / `admin123` |
| Compose database passwords | `local-app-password`, `local-report-password`, `local-root-password` |
| Redis | `local-redis-password` |
| Lab and AWS | Random values in the encrypted vault; never the defaults above |

---

## 13. Configuration reference

### API (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `sqlite:///learnhub.db` | Database connection |
| `AUTO_CREATE_TABLES` | true for SQLite, false otherwise | Create tables from the models at start-up (use migrations for real databases) |
| `SECRET_KEY` | dev value | Signs admin tokens |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | `admin`, `admin123` | The administrator |
| `ADMIN_TOKEN_MAX_AGE` | 28800 | Token lifetime in seconds |
| `SEED_ON_START` | true | Load demo data at start (dev only) |
| `DB_CONNECT_RETRIES`, `DB_CONNECT_DELAY` | 5, 2 | Wait for the database at start-up |
| `REDIS_URL` | unset | Cache and rate-limit counters; unset means per-process limits and no cache |
| `CACHE_TTL` | 15 | Seconds an entry may live |
| `RATELIMIT_ENABLED` | true | Master switch |
| `RATELIMIT_DEFAULT`, `RATELIMIT_ENROLL`, `RATELIMIT_LOGIN` | 240, 10, 5 per minute | Limits per client IP |
| `LOADTEST_KEY` | unset | Header secret that exempts the load generator |
| `TRUSTED_PROXIES` | 1 | Reverse-proxy hops whose `X-Forwarded-For` is trusted |
| `PROMETHEUS_URL`, `LOKI_URL`, `JAEGER_URL` | unset | Admin Monitoring page sources |
| `MONITORING_TIMEOUT` | 3 | Seconds to wait for those |
| `LOG_DIR` | unset | Also write `app.log` there (rotating) |
| `LOG_LEVEL` | INFO | |
| `LOG_FORMAT` | text | `json` for Loki |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | unset | Switches tracing on, e.g. `http://jaeger:4318` |
| `OTEL_SERVICE_NAME` | learnhub-api | |
| `CORS_ORIGINS` | `*` | Allowed browser origins for `/api/*` |
| `APP_VERSION` | 2.0.0 | Reported by `/api/readyz` |

### Gunicorn

`GUNICORN_BIND` (default `0.0.0.0:5000`), `GUNICORN_WORKERS` (default CPU x 2 + 1; Compose 2, Ansible 3), `GUNICORN_TIMEOUT` (30), `PROMETHEUS_MULTIPROC_DIR` (set in the image to `/tmp/prometheus`).

### Client and Nginx

`VITE_API_BASE` (default `/api`), `VITE_API_PROXY` (dev proxy target, default `http://127.0.0.1:5000`), `API_UPSTREAM` (Nginx container, default `server:5000`).

### Worker

`DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`; `REPORT_DIR`, `REPORT_RETENTION_DAYS` (30); `BACKUP_DIR`, `BACKUP_RETENTION_DAYS` (7); `LOG_DIR`; `WORKER_INTERVAL_SECONDS` (container only).

---

## 14. Security measures and known limitations

**Measures in place**

- Passwords and secrets: encrypted with ansible-vault, rendered to files readable only by root and the service group, never logged (`no_log`), never in the repository.
- Admin sign-in: constant-time comparison, signed expiring tokens, brute-force limit, failed attempts logged with the real client IP.
- Database: private bind address, per-host account grants, a read-only account for the worker, no anonymous users, backups readable only by the service account.
- Hosts: UFW default-deny, SSH keys only for lab users, no password logins, student accounts expire, a validated sudoers file with a minimal command list, service accounts with no login shell.
- Services: systemd sandboxing (`NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=strict`, `ProtectHome`, `UMask=0027`), containers run as non-root.
- Web: security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), Nginx version hidden, `/metrics` not exposed through the proxy, strict CORS option.
- Input: validation on both client and server, parameterised queries through the ORM.
- Availability: rate limits, health probes, rolling deploys, fail-open cache.

**Known limitations (stated plainly)**

- **One shared admin account.** There is no per-person administrator login or audit trail.
- **No student authentication.** My learning is an email lookup: anyone who knows a student's email can see their enrollments. This was a deliberate scope decision ("no complex authentication") and should be revisited before real use.
- **TLS** is on for Nginx (port 8443) and for replication and personal database accounts; the app's own database account still connects without TLS inside the Docker network.
- **Default local passwords** are for your own machine only.
- The Windows-to-WSL connection to the Docker containers is unreliable on the development machine after the Docker daemon restarts; this affects browsing `localhost:8080`, not the system itself.
- Nginx's round-robin state is per worker process, so a handful of requests can look uneven; under real load it evens out.
- Real AWS deployment, the CI run on GitHub, and everything in [section 16](#16-remaining-work) are not done.

---

## 15. Design decisions

| Decision | Reason |
|---|---|
| **Flask API + React SPA, separate** | Each can be deployed and scaled on its own; the API is stateless. |
| **Signed tokens, not sessions** | Any replica verifies any token; no shared session store is needed. |
| **SQLite locally, MariaDB in production, one code path** | Fast tests and a zero-install start, with `DATABASE_URL` the only change. |
| **Unique constraint as the final enrollment guard** | Application checks give friendly messages, but only the database can guarantee correctness when two servers race. |
| **Version-counter cache invalidation** | No key scanning, no stale reads, and correct even for slow in-flight requests. |
| **A small in-house rate limiter** | A module-level library limiter leaks state between apps and tests; this one is per application, fails open and is easy to explain. |
| **Redis without persistence** | It only holds cache entries and counters; losing them is harmless. |
| **Alembic migrations applied by a single release step** | Many replicas must never race to change the schema; Ansible runs it once. |
| **Adopt unversioned databases automatically** | The lab and Compose databases were created before migrations existed; stamping the right revision avoids a manual step. |
| **Worker reads with a read-only account** | A reporting bug can never change application data. |
| **systemd timers, not cron** | `Persistent=true` catches up after downtime; units are sandboxed and logged. |
| **Local lab of systemd containers** | The same Ansible code runs at no cost before touching AWS. |
| **`ansible.sh` wrapper** | Works around Ansible ignoring `ansible.cfg` on world-writable WSL mounts and keeps the vault password out of the repository. |
| **`/metrics` outside `/api`** | The proxy rule for `/api` then can never expose it. |
| **Nginx re-resolves Docker DNS every 2 seconds** | Replicas added or removed are picked up without a reload. |
| **SQLAlchemy pinned below 2.1** | The OpenTelemetry SQL instrumentation silently does nothing on 2.1. |
| **Native admin dashboards (planned) rather than embedded Grafana** | Same design system and the same admin login protect everything. |
| **Real autoscaling only in a local profile (planned)** | It needs Docker-socket access, which is powerful and must never reach AWS. |

---

## 16. Remaining work

Agreed plan, in order. Items marked "partial" have code in the repository already.

| Phase | Work | State |
|---|---|---|
| **C** (finish) | Start and verify the observability profile; wire Nginx tracing (OTel Nginx image, `otel.conf.template`, trace propagation) so one trace shows Nginx, API and database | Partial |
| **D** | Admin **Monitoring** page (metrics, logs, traces tabs) and sidebar entry; tests for the monitoring API and the page | Partial (API written) |
| **E** | Autoscaler and load generator (local profile only), admin **Load balancing** page showing live distribution across replicas and scale-out and scale-in | Not started |
| **F** | MariaDB **primary and replica** (GTID replication), TLS-required shared access with per-person accounts and an IP allow-list, failover drill, admin **Database** page | Not started |
| **G** | **HTTPS** on Nginx (local certificate authority), content security policy, **Trivy** scans in CI, Dependabot | Not started |
| **H** | Ansible roles for Redis, the replica and TLS (verified on the lab); Prometheus multiprocess directory in the systemd unit; CI additions; refresh `ps.md` and the test README; final full regression | Not started |
| **AWS** | Launch three instances and run `site.yml` | Waiting for the owner's account |

Until Phase H, the Ansible deployment does not configure Redis (the API simply runs without a cache and with per-process limits) and does not set the Prometheus multiprocess directory (so `/metrics` on an Ansible-deployed Gunicorn would show only one worker's numbers).

---

## 17. Troubleshooting and gotchas

| Symptom | Cause and fix |
|---|---|
| `docker` is not recognized in PowerShell | Docker is installed only inside WSL. Use `wsl -e bash -c "..."` or a WSL terminal. |
| `http://localhost:8080` refuses connections from Windows | The Windows-to-WSL port forwarding broke after the Docker daemon restarted. The stack is fine: use `curl` inside WSL, or use the Windows development setup (section 12.1). `wsl --shutdown` resets it but stops everything running in WSL. |
| Ansible says `ansible.cfg` is ignored | Never run Ansible directly from `/mnt/c`; use `cloud/scripts/ansible.sh`. |
| Bash scripts fail with `set: pipefail: invalid option` | CRLF line endings. `.gitattributes` forces LF; do not rewrite scripts with Windows text-mode tools. |
| Molecule or Ansible commands cannot be found | Activate `~/.venvs/learnhub-cloud`. |
| MariaDB container cannot publish port 3306 | Your Windows MySQL uses it; test containers use 3307. |
| Nested quoting breaks `wsl bash -c "..."` | Put the commands in a `.sh` file and run that. |
| `/metrics` shows one worker's numbers | `PROMETHEUS_MULTIPROC_DIR` was not set before the app started (set in the Docker image; not yet in the Ansible unit). |
| Traces have no database spans | SQLAlchemy 2.1 is installed; the project pins `<2.1`. |
| Every log line appears twice in JSON mode | Flask's default text handler is still attached; the app removes it when `LOG_FORMAT=json`. |
| A migration test fails after another test that ran `init-db` | Alembic's `fileConfig` disables existing loggers by default; `migrations/env.py` passes `disable_existing_loggers=False`. |
| Playwright download raises `TargetClosedError` at shutdown (Edge, Windows) | The admin test captures the CSV through a stubbed link click instead of a real browser download. |
| Everything is blocked with 429 right after testing | Rate limits are per client IP per minute; wait up to a minute. |
