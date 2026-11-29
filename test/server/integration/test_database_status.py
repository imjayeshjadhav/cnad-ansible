"""Admin Database page API, with the MariaDB monitoring queries answered by a fake connection."""
import pytest
from sqlalchemy.exc import OperationalError

from app import create_app
from app.config import TestConfig
from app.seed import seed_all
from app.services import database

URL = {"MONITOR_URL": "mysql+pymysql://monitor:x@mariadb:3306/", "MONITOR_REPLICA_URL": "mysql+pymysql://monitor:x@mariadb-replica:3306/"}


class Rows:
    def __init__(self, rows):
        self.rows = rows

    def scalar(self):
        return self.rows[0][0] if self.rows else None

    def one(self):
        return self.rows[0]

    def all(self):
        return self.rows

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None


class FakeEngine:
    """Answers the monitoring queries by recognising the SQL text."""

    def __init__(self, host, answers, error=None):
        self.url = type("U", (), {"host": host})()
        self.answers, self.error = answers, error

    def connect(self):
        engine = self

        class Conn:
            def __enter__(self):
                if engine.error:
                    raise engine.error
                return self

            def __exit__(self, *_):
                return False

            def execute(self, sql):
                text = str(sql)
                for needle, rows in engine.answers.items():
                    if needle in text:
                        return Rows(rows)
                raise AssertionError(f"unexpected monitoring query: {text}")

        return Conn()


PRIMARY = {
    "VERSION()": [("11.4.5-MariaDB",)], "@@global.read_only": [(0,)], "@@have_ssl": [("YES",)],
    "gtid_binlog_pos": [("1-1-45",)], "'Uptime'": [("Uptime", "3720")], "'Threads_connected'": [("Threads_connected", "7")],
    "FROM mysql.user": [("learnhub", "%", ""), ("learnhub_report", "%", ""), ("repl", "%", "ANY"),
                        ("monitor", "%", ""), ("alice", "172.%", "ANY")],
}
REPLICA = {
    "SHOW REPLICA STATUS": [{"Slave_IO_Running": "Yes", "Slave_SQL_Running": "Yes", "Seconds_Behind_Master": 1,
                             "Last_SQL_Error": "", "Last_IO_Error": ""}],
    "@@global.read_only": [(1,)], "gtid_slave_pos": [("1-1-45",)],
}


@pytest.fixture()
def page(monkeypatch):
    engines = {"primary": FakeEngine("mariadb", PRIMARY), "replica": FakeEngine("mariadb-replica", REPLICA)}
    monkeypatch.setattr(database, "_engine", lambda key, setting: engines.get(key))
    app = create_app(type("C", (TestConfig,), URL))
    with app.app_context():
        seed_all()
    client = app.test_client()
    token = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"}).get_json()["token"]
    return type("D", (), {"client": client, "engines": engines, "headers": {"Authorization": f"Bearer {token}"},
                          "get": lambda self: client.get("/api/admin/database", headers={"Authorization": f"Bearer {token}"})})()


def test_requires_an_admin(client):
    assert client.get("/api/admin/database").status_code == 401


def test_unconfigured_is_a_503_with_a_hint(client, admin_headers):
    response = client.get("/api/admin/database", headers=admin_headers)
    assert response.status_code == 503 and "stack.sh up" in response.get_json()["error"]


def test_primary_details(page):
    data = page.get().get_json()
    assert data["primary"] == {"host": "mariadb", "version": "11.4.5-MariaDB", "uptime_seconds": 3720,
                               "read_only": False, "tls": True, "gtid": "1-1-45", "connections": 7}


def test_replica_details(page):
    replica = page.get().get_json()["replica"]
    assert replica == {"host": "mariadb-replica", "connected": True, "io_running": True, "sql_running": True,
                       "lag_seconds": 1, "read_only": True, "gtid": "1-1-45", "last_error": None}


def test_accounts_are_labelled_by_role_and_tls(page):
    accounts = {a["user"]: a for a in page.get().get_json()["accounts"]}
    assert accounts["learnhub"]["role"] == "application" and accounts["learnhub"]["ssl_required"] is False
    assert accounts["learnhub_report"]["role"] == "reporting"
    assert accounts["repl"]["role"] == "replication" and accounts["repl"]["ssl_required"] is True
    assert accounts["monitor"]["role"] == "monitoring"
    assert accounts["alice"] == {"user": "alice", "host": "172.%", "role": "personal", "ssl_required": True}


def test_schema_and_runbook(page):
    data = page.get().get_json()
    assert data["schema"]["head"] == "0002"
    assert data["schema"]["tables"] == {"courses": 12, "students": 70, "enrollments": 300}
    assert [step["title"] for step in data["runbook"]][1].startswith("Run the whole failover drill")
    assert all(step["command"] for step in data["runbook"])


def test_no_replica_configured_is_null(page):
    page.engines["replica"] = None
    assert page.get().get_json()["replica"] is None


def test_a_replica_that_is_not_replicating_says_so(page):
    page.engines["replica"] = FakeEngine("mariadb-replica", {**REPLICA, "SHOW REPLICA STATUS": []})
    replica = page.get().get_json()["replica"]
    assert replica["connected"] is True and replica["io_running"] is False
    assert "not replicating" in replica["last_error"]


def test_replication_errors_are_surfaced(page):
    broken = {"Slave_IO_Running": "Yes", "Slave_SQL_Running": "No", "Seconds_Behind_Master": None,
              "Last_SQL_Error": "Duplicate entry '5' for key 'PRIMARY'", "Last_IO_Error": ""}
    page.engines["replica"] = FakeEngine("mariadb-replica", {**REPLICA, "SHOW REPLICA STATUS": [broken]})
    replica = page.get().get_json()["replica"]
    assert replica["sql_running"] is False and replica["lag_seconds"] is None
    assert "Duplicate entry" in replica["last_error"]


def test_an_unreachable_replica_is_reported_not_fatal(page):
    page.engines["replica"] = FakeEngine("mariadb-replica", {}, error=OperationalError("x", {}, Exception("connection refused")))
    response = page.get()
    assert response.status_code == 200
    replica = response.get_json()["replica"]
    assert replica["connected"] is False and "Cannot connect to the replica" in replica["last_error"]


def test_an_unreachable_primary_is_a_503(page):
    page.engines["primary"] = FakeEngine("mariadb", {}, error=OperationalError("x", {}, Exception("refused")))
    response = page.get()
    assert response.status_code == 503 and "monitor account" in response.get_json()["error"]
