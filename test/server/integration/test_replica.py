"""Reading from the replica: only heavy, lag-tolerant admin reads, only while it is healthy.

Two SQLite files stand in for the primary and the replica. The replica is given *different*
data (one course instead of twelve), so every assertion shows which database answered.
"""
import pytest

from app import create_app, replica
from app.config import TestConfig
from app.models import Course, db
from app.seed import seed_all


@pytest.fixture()
def pair(tmp_path, monkeypatch):
    """An app with a primary (12 courses) and a replica (1 course), and a controllable lag."""
    uri = f"sqlite:///{tmp_path / 'replica.db'}"
    config = type("C", (TestConfig,), {
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{tmp_path / 'primary.db'}",
        "SQLALCHEMY_BINDS": {"replica": uri}, "DATABASE_REPLICA_URL": uri, "MONITOR_REPLICA_URL": uri,
        "REPLICA_MAX_LAG": 5.0,
    })
    state = {"lag": 0.0, "calls": 0}

    def fake_lag(_engine):
        state["calls"] += 1
        return state["lag"]

    monkeypatch.setattr(replica, "measure_lag", fake_lag)
    monkeypatch.setattr(replica, "CHECK_EVERY", 0)  # check on every request, so tests can change the lag
    app = create_app(config)
    with app.app_context():
        seed_all()
        db.metadata.create_all(db.engines["replica"])
        from sqlalchemy.orm import Session

        with Session(db.engines["replica"]) as s:
            s.add(Course(code="REP-001", title="Only on the replica", description="d", category="Replica",
                         instructor="Dr. R", difficulty="Beginner", duration_weeks=1, capacity=5))
            s.commit()
    client = app.test_client()
    token = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"}).get_json()["token"]
    return type("P", (), {"client": client, "app": app, "state": state,
                          "headers": {"Authorization": f"Bearer {token}"}})


def courses_in_stats(pair):
    return pair.client.get("/api/admin/stats", headers=pair.headers).get_json()["totals"]["courses"]


def reads(client, target):
    total = 0.0
    for line in client.get("/metrics").get_data(as_text=True).splitlines():
        if line.startswith("db_reads_total{") and f'target="{target}"' in line:
            total += float(line.rsplit(" ", 1)[1])
    return total


def test_admin_statistics_come_from_the_replica_while_it_is_healthy(pair):
    before = reads(pair.client, "replica")
    assert courses_in_stats(pair) == 1  # the replica's data, not the primary's 12
    assert reads(pair.client, "replica") == before + 1


def test_the_csv_export_also_reads_the_replica(pair):
    pair.client.post("/api/enrollments", json={"name": "Asha Rao", "email": "a@test.edu", "course_id": 1})
    rows = pair.client.get("/api/admin/enrollments", headers=pair.headers).get_json()
    assert rows == []  # the replica has no enrollments, the primary has 301


def test_a_lagging_replica_is_skipped(pair):
    pair.state["lag"] = 9.0  # more than REPLICA_MAX_LAG (5 s)
    primary_before = reads(pair.client, "primary")
    assert courses_in_stats(pair) == 12
    assert reads(pair.client, "primary") == primary_before + 1


def test_the_boundary_is_inclusive(pair):
    pair.state["lag"] = 5.0
    assert courses_in_stats(pair) == 1


def test_a_stopped_replication_falls_back_to_the_primary(pair):
    pair.state["lag"] = None  # measure_lag reports replication threads not running
    assert courses_in_stats(pair) == 12


def test_it_recovers_when_the_replica_catches_up(pair):
    pair.state["lag"] = 30.0
    assert courses_in_stats(pair) == 12
    pair.state["lag"] = 0.5
    assert courses_in_stats(pair) == 1


def test_user_facing_reads_never_touch_the_replica(pair):
    """Nobody should see a change they just made vanish because the replica is a moment behind."""
    assert len(pair.client.get("/api/courses").get_json()) == 12
    assert pair.client.get("/api/meta").get_json()["stats"]["courses"] == 12
    enrolled = pair.client.post("/api/enrollments", json={"name": "Asha Rao", "email": "a@test.edu", "course_id": 1})
    assert enrolled.status_code == 201
    assert pair.client.get("/api/students/a@test.edu/enrollments").status_code == 200


def test_health_checks_are_rate_limited_to_one_every_few_seconds(pair, monkeypatch):
    monkeypatch.setattr(replica, "CHECK_EVERY", 60)
    pair.state["calls"] = 0
    for _ in range(5):
        courses_in_stats(pair)
    assert pair.state["calls"] <= 1


def test_readiness_reports_the_replica(pair):
    pair.state["lag"] = 2.0
    body = pair.client.get("/api/readyz").get_json()["replica"]
    assert body == {"configured": True, "usable": True, "lag_seconds": 2.0}
    pair.state["lag"] = 60.0
    assert pair.client.get("/api/readyz").get_json()["replica"]["usable"] is False
    assert pair.client.get("/api/readyz").status_code == 200  # a lagging replica never makes the API unready


def test_without_a_replica_everything_uses_the_primary(client, seeded, admin_headers):
    assert client.get("/api/readyz").get_json()["replica"] == {"configured": False, "usable": False, "lag_seconds": None}
    assert client.get("/api/admin/stats", headers=admin_headers).get_json()["totals"]["courses"] == 12


def test_without_a_monitoring_account_the_replica_is_not_trusted(tmp_path):
    uri = f"sqlite:///{tmp_path / 'r.db'}"
    config = type("C", (TestConfig,), {"SQLALCHEMY_BINDS": {"replica": uri}, "DATABASE_REPLICA_URL": uri,
                                       "MONITOR_REPLICA_URL": None})
    app = create_app(config)
    with app.app_context():
        assert replica.usable() is False  # its lag cannot be measured, so it is never used


class FakeResult:
    def __init__(self, rows):
        self.rows = rows

    def mappings(self):
        return self

    def first(self):
        return self.rows[0] if self.rows else None


class FakeEngine:
    def __init__(self, row=None, error=None):
        self.row, self.error = row, error

    def connect(self):
        engine = self

        class Conn:
            def __enter__(self):
                if engine.error:
                    raise engine.error
                return self

            def __exit__(self, *_):
                return False

            def execute(self, _sql):
                return FakeResult([] if engine.row is None else [engine.row])

        return Conn()


@pytest.mark.parametrize(("row", "expected"), [
    ({"Slave_IO_Running": "Yes", "Slave_SQL_Running": "Yes", "Seconds_Behind_Master": 3}, 3.0),
    ({"Slave_IO_Running": "Yes", "Slave_SQL_Running": "Yes", "Seconds_Behind_Master": 0}, 0.0),
    ({"Slave_IO_Running": "No", "Slave_SQL_Running": "Yes", "Seconds_Behind_Master": 3}, None),
    ({"Slave_IO_Running": "Yes", "Slave_SQL_Running": "No", "Seconds_Behind_Master": None}, None),
    ({"Slave_IO_Running": "Yes", "Slave_SQL_Running": "Yes", "Seconds_Behind_Master": None}, None),
    (None, None),  # a server that is not replicating at all
])
def test_measuring_lag_from_the_replica_status(row, expected):
    assert replica.measure_lag(FakeEngine(row)) == expected


def test_an_unreachable_replica_means_no_lag_figure():
    from sqlalchemy.exc import OperationalError

    assert replica.measure_lag(FakeEngine(error=OperationalError("SHOW", {}, Exception("refused")))) is None
