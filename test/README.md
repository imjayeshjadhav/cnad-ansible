# LearnHub tests

Three folders, one per part of the project. Every suite also runs in CI (`.github/workflows/ci.yml`).

| Folder | Level | Tool | What it proves |
|---|---|---|---|
| `server/unit` | Unit | pytest | Validation, auth tokens, config, models and constraints, statistics, seed data |
| `server/integration` | Integration | pytest + Flask test client | Every REST endpoint end to end; 409 for duplicate and full courses; 401 without a token; 503 when the DB is down; safe start-up |
| `client/unit` | Unit | Vitest + Testing Library | Format helpers, schemas, API client, components (seat meter, catalogue card, stat tile) |
| `client/integration` | Integration | Vitest + Testing Library + MSW | Real pages and routes against a mocked API: search, filters, enrollment, My learning, admin sign-in, course add/edit/delete, CSV export |
| `client/e2e` | End-to-end | Playwright | A browser drives a running deployment: student journey (desktop and mobile), admin journey |
| `cloud/worker` | Unit | pytest | The daily enrollment report: SQL, CSV writing, retention, failure handling |
| `cloud/smoke` | Smoke | pytest + requests | A running deployment serves the app, the API is ready, the DB is on another host, headers and caching are right |
| `cloud/infra` | Infrastructure | testinfra | The servers' real state: users and permissions (Q2), software (Q3), log directories, services, ports, DB grants, timers |
| `cloud/molecule` | Role tests | Molecule (Docker) | Roles converge on a fresh Ubuntu host, a second run changes nothing, then `infra` tests verify it |

## Running them

**Server** (Windows or WSL, from the repository root):

```bash
pip install -r test/server/requirements.txt
pytest test/server --cov=server/app            # 107 tests, coverage gate 80%
# Same integration tests against a real MariaDB:
TEST_DATABASE_URL=mysql+pymysql://learnhub:pw@127.0.0.1:3307/learnhub_test pytest test/server/integration
```

**Client** (from `client/`):

```bash
npm test                       # unit + integration
npm run test:coverage          # with coverage report and thresholds
E2E_BASE_URL=http://localhost:8080 npm run test:e2e
# Use the installed Edge instead of downloading Chromium:
E2E_BROWSER_CHANNEL=msedge E2E_BASE_URL=http://localhost:8080 npm run test:e2e
```

`npm test` first links `test/client/node_modules` to `client/node_modules`, so the tests in
this folder can import the client's packages.

**Cloud** (WSL, with `~/.venvs/learnhub-cloud` active):

```bash
pip install -r test/cloud/requirements.txt                       # once: pytest, testinfra, SQLAlchemy, PyMySQL
pytest test/cloud/worker                                         # no servers needed

docker compose -f cloud/docker/docker-compose.yml up -d --build --wait
BASE_URL=http://localhost:8080 pytest test/cloud/smoke             # Docker Compose
BASE_URL=http://172.30.0.10    pytest test/cloud/smoke             # local lab
BASE_URL=http://<web01 IP>     pytest test/cloud/smoke             # AWS

export ANSIBLE_CONFIG=$PWD/cloud/ansible/ansible.cfg
pytest test/cloud/infra --connection=ansible --sudo \
  --ansible-inventory=cloud/ansible/inventory.lab.ini              # or inventory.aws.ini

cd test/cloud && molecule test --all                               # base and mariadb scenarios
```
