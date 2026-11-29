# LearnHub 2.0 — Problem Statement

**University Learning and Course Management Platform**
*Final Year Project — Cloud Native Application Development*
*Stack: React (TypeScript) · Flask REST API · MariaDB · Ansible · AWS EC2 · Nginx · Gunicorn · Docker · GitHub Actions*

---

## 1. Problem Statement

A university's IT team manages several virtual machines for hosting lab environments. Today they set up users, install software, create log directories and configure services by hand on each machine. That is slow, error-prone and hard to repeat.

This project automates that work with **Ansible** and uses it to deploy a real, cloud native application, **LearnHub 2.0**, across three groups of servers on **AWS EC2**:

- **webservers:** the React frontend, served by Nginx, and the Flask REST API, run by Gunicorn
- **dbservers:** MariaDB, which holds all application data
- **workers:** scheduled background jobs that produce enrollment reports and database backups

LearnHub lets students browse courses, enroll in them and track what they are learning. Administrators manage the course catalogue and monitor enrollments. A working application shows the infrastructure automation succeeded end to end.

The scope is deliberately small. The goal is a polished, working product, not a full Learning Management System.

---

## 2. Case Study Coverage (Case Study 2: Ansible – Automating Server Deployment)

### Automation goals

| Goal | How LearnHub implements it |
|---|---|
| User creation | Ansible playbook creates Linux `student` accounts, groups, sudo rules and SSH keys |
| Software installation | Reusable roles for Python, Java, Git, Nginx, Node build output and MariaDB |
| Log directory setup | `/var/log/learnhub/{api,nginx,worker}` with correct owner, group and permissions |
| Service configuration | systemd units for Gunicorn and the worker timer; Nginx site config; MariaDB config |

### Case study questions

| # | Question | Deliverable |
|---|---|---|
| 1 | Inventory with 3 groups: webservers, DB servers, worker nodes | `inventory.logical.ini` (15 hosts: 6 web, 3 db, 6 worker) and `inventory.aws.ini` (3 real EC2 hosts), plus `group_vars/` per group |
| 2 | Playbook to create student accounts with specific permissions | `playbooks/users.yml`: `user`, `group`, `authorized_key` and `lineinfile` (sudoers) modules, each group given different rights |
| 3 | Roles for Python, Java and Git, and the role structure | `roles/python`, `roles/java` and `roles/git`, each with `tasks/`, `handlers/`, `defaults/`, `vars/`, `templates/` and `meta/` |
| 4 | Troubleshooting an UNREACHABLE server | A failure simulated live (stopped instance, wrong key, closed port 22), then diagnosed with `ansible -m ping`, `-vvvv`, `ansible-inventory --graph`, `ssh -v`, `log_path` in `ansible.cfg` and `--limit @retry` |

---

## 3. Why This Counts as "Cloud Native"

The application is designed to run in the cloud from the start, rather than being an old app moved onto a cloud server.

| Cloud native practice | How LearnHub applies it |
|---|---|
| **Decoupled frontend and backend** | The React SPA talks to the Flask API over REST/JSON. Each can be deployed and scaled on its own. |
| **Stateless services** | The API keeps no session state (admin uses signed tokens), so more web nodes can be added behind a load balancer. |
| **Twelve-factor configuration** | All settings come from environment variables. The same code runs on SQLite locally and MariaDB on AWS, with only `DATABASE_URL` changing. |
| **Health probes** | `/api/healthz` (liveness) and `/api/readyz` (readiness, includes a DB check), the same contract used by load balancers and Kubernetes. |
| **Observability** | Structured logs written to `/var/log/learnhub`. The UI footer shows which server handled the request and the database status. |
| **Infrastructure as Code** | All three EC2 servers are configured from code with Ansible, so they can be rebuilt the same way at any time. |
| **Containers** | Dockerfiles for the frontend, API and worker, plus `docker-compose.yml` for running the whole stack locally. |
| **Automated testing and CI** | Unit, integration, end-to-end and infrastructure tests (see §10) run in GitHub Actions on every push. |
| **Separation of workloads** | User traffic (web), state (DB) and background jobs (worker) run on separate machines. |

---

## 4. Functional Requirements

### 4.1 Home and Course Catalogue
- Landing page with platform statistics (courses, students, enrollments, instructors).
- Course cards showing title, category, instructor, difficulty, duration and seats left.
- Live search plus filters by category and difficulty.

### 4.2 Course Details and Enrollment
- Page for each course with full information.
- Enrollment form asking for name and email.
- Enrollments saved to the database, duplicates blocked, and course capacity enforced.

### 4.3 Student Dashboard ("My Learning")
- Look up a student by email.
- Show their enrolled courses, enrollment dates and status.
- No complex authentication.

### 4.4 Admin Dashboard
- Simple admin login (token-based).
- Total students, courses and enrollments.
- Enrollments by category and top courses, shown as charts.
- Recent enrollments table.
- Add, edit and delete courses (full CRUD).

### 4.5 System Status
- Footer or status badge showing the serving host, the database engine and whether the API is ready.
- Shows the deployment working across EC2 instances during the demo.

### Out of Scope
Payment gateways, video streaming, quizzes, certificates, complex authentication, messaging and AI recommendations.

---

## 5. System Architecture

```
                 Students / Administrator (browser)
                               │  HTTP :80
                               ▼
┌───────────────────────────────────────────────────────┐
│ EC2 – Webserver                                       │
│  Nginx ── serves React build (static files)           │
│    └── /api/* reverse proxy ──► Gunicorn + Flask API  │
└───────────────────────────┬───────────────────────────┘
                            │ SQL :3306 (private subnet only)
                            ▼
┌──────────────────────────┐        ┌──────────────────────────┐
│ EC2 – DB Server          │◄───────│ EC2 – Worker             │
│ MariaDB  (learnhub_db)   │        │ systemd timer → Python:  │
│ courses, students,       │        │  • daily enrollment CSV  │
│ enrollments              │        │  • nightly mysqldump     │
└──────────────────────────┘        └──────────────────────────┘

All three are configured over SSH by the Ansible control node (WSL Ubuntu).
```

| EC2 instance | What Ansible configures |
|---|---|
| Webserver | Python, Git, Nginx, the React build, Flask API, Gunicorn systemd service, log directories |
| Database | MariaDB, `learnhub_db`, app user with least privilege, bind to private IP, firewall rules |
| Worker | Python, Java, Git, report and backup scripts, systemd timer, report and backup directories |

**Security groups:** port 80 is open to the public on the webserver only. Port 3306 on the DB is reachable only from the webserver and worker. Port 22 is reachable only from the control node's IP.

---

## 6. Database Design

**DBMS:** MariaDB  **Database:** `learnhub_db`

| Table | Purpose | Columns |
|---|---|---|
| `courses` | Course catalogue | `course_id` (PK), `code` (UNIQUE, e.g. CND-401), `title`, `description`, `category`, `instructor`, `difficulty`, `duration_weeks`, `capacity`, `created_at` |
| `students` | Student information | `student_id` (PK), `name`, `email` (UNIQUE), `created_at` |
| `enrollments` | Links students to courses | `enrollment_id` (PK), `student_id` (FK), `course_id` (FK), `enrollment_date`, `status`; UNIQUE(`student_id`, `course_id`) |

**Relationships:** This is a many-to-many relationship. A student can enroll in many courses, and a course can have many students. The `enrollments` table connects the two. Deleting a course also deletes its enrollments.

| Operation | Use in the application |
|---|---|
| CREATE | Register students, enroll them, add courses |
| READ | Course catalogue, student dashboard, admin statistics |
| UPDATE | Edit course details |
| DELETE | Remove courses |

---

## 7. REST API Design

| Method | Endpoint | Purpose | Auth |
|---|---|---|---|
| GET | `/api/courses?q=&category=&difficulty=` | List, search and filter courses | — |
| GET | `/api/courses/{id}` | Course details | — |
| GET | `/api/meta` | Categories, difficulties, platform stats | — |
| POST | `/api/enrollments` | Enroll a student (creates the student if new) | — |
| GET | `/api/students/{email}/enrollments` | Student dashboard | — |
| POST | `/api/admin/login` | Get an admin token | — |
| GET | `/api/admin/stats` | Dashboard totals, charts, recent enrollments | Admin |
| GET | `/api/admin/enrollments?q=&course_id=&format=csv` | Enrollment records, searchable, with CSV export | Admin |
| POST / PUT / DELETE | `/api/admin/courses[/{id}]` | Course CRUD | Admin |
| GET | `/api/healthz` | Liveness probe | — |
| GET | `/api/readyz` | Readiness probe: DB check and latency, serving host, version (503 when DB is down) | — |

---

## 8. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React 18 + TypeScript, Vite, React Router | Single-page application |
| Data fetching | TanStack Query | Caching, loading and error states |
| UI | Tailwind CSS v4, shadcn/ui (Radix), Recharts, Lucide icons | Accessible components, dashboards and charts |
| Forms | react-hook-form + zod | Client-side validation |
| Backend | Python Flask (REST API) | Application logic |
| ORM / driver | Flask-SQLAlchemy, PyMySQL | Database access |
| Database | MariaDB (SQLite for local development) | Persistent storage |
| App server | Gunicorn | Runs the API in production |
| Web server / proxy | Nginx | Serves the React build, proxies `/api` |
| Process management | systemd (services and timers) | Service lifecycle and scheduled jobs |
| Automation | Ansible, ansible-vault | Configures all servers, encrypts secrets |
| Cloud | AWS EC2 (Ubuntu), Security Groups | Hosting |
| Containers | Docker, Docker Compose | Portable local stack |
| Testing | pytest, Vitest, React Testing Library, MSW, Playwright, Molecule, testinfra, ansible-lint | Unit, integration, end-to-end and infrastructure tests |
| CI | GitHub Actions | Lint, test and build on every push |
| Version control | GitHub | Source control |

---

## 9. Repository Structure

The project root contains four folders and two files. A hidden `.github/` folder holds only the CI workflow, because GitHub runs workflows from that location only.

| Item | Contents |
|---|---|
| `client/` | Frontend: the React + TypeScript single-page application |
| `server/` | Backend: the Flask REST API |
| `cloud/` | Cloud features: Ansible automation, worker jobs, Docker setup, AWS notes |
| `test/` | Unit, integration, end-to-end and infrastructure tests for all three |
| `ps.md` | This problem statement |
| `idea.jpg` | The case study brief |

```
CND/
├── ps.md                         # Problem statement (this document)
├── idea.jpg                      # Case study brief
├── .github/workflows/ci.yml      # CI pipeline (hidden folder)
│
├── client/                       # Frontend – React + TypeScript (Vite)
│   ├── src/
│   │   ├── pages/                # Catalogue, CourseDetail, MyLearning, admin/{Login,Overview,Courses,Enrollments}
│   │   ├── components/           # CatalogueCard, SeatMeter, StatTile, CourseSheet, StatusBadge, ui/ (shadcn)
│   │   ├── lib/                  # api.ts (REST client), types.ts, format.ts
│   │   ├── styles/tokens.css     # Design tokens (colour, type, spacing)
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts            # Also points Vitest at ../test/client
│   ├── nginx.conf                # Serves the build and proxies /api in production
│   └── Dockerfile
│
├── server/                       # Backend – Flask REST API
│   ├── app/
│   │   ├── __init__.py           # App factory, logging, error handling
│   │   ├── config.py             # Environment-based configuration
│   │   ├── models.py             # courses, students, enrollments
│   │   ├── auth.py               # Admin token auth
│   │   ├── services/             # Enrollment and statistics logic
│   │   ├── routes/               # public.py, admin.py, health.py
│   │   └── seed.py               # Sample courses, students and enrollments
│   ├── wsgi.py                   # Gunicorn entry point
│   ├── requirements.txt
│   ├── .env.example
│   └── Dockerfile
│
├── cloud/                        # Cloud features
│   ├── ansible/                  # Infrastructure as Code (the case study)
│   │   ├── ansible.cfg
│   │   ├── inventory.logical.ini     # 15 hosts, 3 groups (case study Q1)
│   │   ├── inventory.aws.ini         # 3 real EC2 hosts
│   │   ├── inventory.lab.ini         # 3 local containers that behave like the EC2 hosts
│   │   ├── requirements.yml          # Ansible collections
│   │   ├── group_vars/               # all (+ encrypted vault.yml), webservers, dbservers, workers
│   │   ├── playbooks/                # site, users, software, logging, database, application, workers, ping
│   │   ├── roles/                    # common, users, python, java, git, logging, nginx, mariadb,
│   │   │                             # learnhub_api, learnhub_web, worker
│   │   └── docs/troubleshooting-unreachable.md   # case study Q4
│   ├── worker/                   # Background jobs for the worker EC2 node
│   │   ├── enrollment_report.py      # Daily enrollment CSV report
│   │   ├── backup_db.sh              # Nightly mysqldump backup
│   │   ├── scheduler.sh              # Runs both jobs on a timer inside the container
│   │   └── Dockerfile
│   ├── docker/                   # docker-compose.yml: MariaDB, init job, 2 API replicas, Nginx, worker
│   ├── aws/README.md             # EC2 and security group setup
│   └── scripts/
│       ├── setup-wsl.sh              # Installs Docker, Ansible and test tools on the control node
│       ├── init-vault.sh             # Creates the vault password and encrypted secrets
│       ├── ansible.sh                # Runs Ansible against lab / aws / logical inventories
│       └── lab-up.sh, lab-down.sh    # Start and remove the local three-machine lab
│
├── .github/workflows/ci.yml      # CI pipeline
│
└── test/                         # All automated tests (see test/README.md)
    ├── server/                   # pytest: unit/ and integration/
    ├── client/                   # Vitest + Testing Library + MSW: unit/, integration/; Playwright: e2e/
    └── cloud/                    # worker/, smoke/, infra/ (testinfra), molecule/ (base and mariadb scenarios)
```

---

## 10. Testing Strategy

Testing is treated as part of the cloud deliverable: every layer, including the infrastructure code, is tested automatically in CI.

| Level | Server | Client | Cloud |
|---|---|---|---|
| **Unit** | Validation, auth tokens, config, model constraints, statistics service (pytest) | Components such as CatalogueCard, SeatMeter, StatTile; form validation; API client (Vitest + React Testing Library) | Worker report script against sample data (pytest); YAML and Ansible lint, playbook syntax check |
| **Integration** | Full HTTP flows through the Flask test client on SQLite, then repeated against a real MariaDB container | Pages with routing and a mocked API (MSW): filter catalogue, enroll, admin CRUD | Molecule runs the roles on fresh Ubuntu containers and checks a second run changes nothing; testinfra checks users, permissions, packages, log directories, services and ports on the real hosts |
| **End-to-end** | — | Playwright drives a running deployment in a real browser: browse → enroll → My learning (desktop and mobile); admin login → add → edit → delete course → CSV export | Post-deployment smoke tests against Docker Compose, the lab or AWS: readiness probe, course list, Nginx proxy, separate DB host, headers and caching |

**Key scenarios covered:** duplicate enrollment is rejected (409), a full course is rejected (409), deleting a course removes its enrollments, admin endpoints refuse requests without a token (401), the readiness probe reports 503 when the database is down, the API starts and recovers when the database is unreachable, students cannot sudo or write logs, and a second Ansible run reports no changes (idempotence).

**Quality gates:** server coverage at least 80%; client coverage thresholds in `vite.config.ts`; client lint and type check clean; `ansible-lint` at the `production` profile; all CI jobs green before deployment.

### Verified results (29 Nov 2026)

| Suite | Result |
|---|---|
| Server unit and integration | 107 passed, 98% coverage |
| Client unit and integration | 60 passed, 97.6% coverage; type check and lint clean |
| Client end-to-end (Playwright, Edge) | 5 passed (student journey on desktop and mobile, no sideways scrolling, admin journey) |
| Worker report | 7 passed |
| Smoke tests | 10 passed against the Docker Compose stack, 10 against the Ansible lab |
| Infrastructure (testinfra) | 101 passed across the three lab hosts |
| Molecule | `base` (27 tests) and `mariadb` (6 tests) pass; second run changes nothing |
| `ansible-lint` | 0 failures at the `production` profile |
| `site.yml` on the lab | Full deployment succeeds; repeat run reports `changed=0` on every host |
| UNREACHABLE drill (Q4) | Stopped host reported, diagnosed with `-vvvv`, fixed and resumed with `--limit @retry/ping.retry` |

The end-to-end tests were run against the development servers on Windows, because the connection
from Windows to the Docker containers in WSL became unreliable after the Docker daemon restarted.
In CI they run against the Docker Compose stack. The Nginx and MariaDB path is covered by the smoke tests.

---

## 11. Development Roadmap

0. **Environment.** Install Docker, Ansible and test tools on the WSL control node.
1. **Server.** Models, REST endpoints, validation, health probes, seed data.
2. **Client.** Design tokens and components, all pages and dashboards wired to the API.
3. **Cloud.** Ansible inventories, playbooks and roles; worker scripts; Docker Compose; CI workflow; AWS notes.
4. **Tests.** Unit, integration and end-to-end suites for server, client and cloud.
5. **Deploy and demo.** Launch three EC2 instances, run `site.yml`, verify with infrastructure and smoke tests, rehearse the demo.

**Status:** steps 0 to 4 are done and verified locally. Step 5 on real AWS is not done yet: it needs
your AWS account (`cloud/aws/README.md`). Until then, the three-container lab (`cloud/scripts/lab-up.sh`)
runs the same playbooks, tests and demo on your machine.

---

## 12. Demo Plan (for the examiner)

1. Show the inventory with `ansible-inventory --graph`, then run `site.yml` with all tasks idempotent and `changed=0` on the second run.
2. SSH into a server to show the `student` users, their permissions and the log directories.
3. Open LearnHub in the browser: search courses, enroll, try a duplicate enrollment and see it rejected.
4. As admin, add, edit and delete a course and watch the dashboard update.
5. Show the readiness endpoint and status badge reporting the serving host and DB connection.
6. Run the worker job and show the generated CSV report and backup file.
7. Stop SSH on one host, rerun the playbook, show UNREACHABLE, troubleshoot it and recover.
