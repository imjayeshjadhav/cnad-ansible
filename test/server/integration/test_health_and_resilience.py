"""Cloud-native behaviour: probes, failure handling and safe start-up."""
import pytest
from sqlalchemy.exc import OperationalError

from app import create_app
from app.config import TestConfig
from app.models import db


def test_liveness_never_touches_the_database(client, monkeypatch):
    def broken(*_args, **_kwargs):
        raise OperationalError("SELECT 1", {}, Exception("db down"))

    monkeypatch.setattr(db.session, "execute", broken)
    assert client.get("/api/healthz").get_json() == {"status": "ok"}


def test_readiness_reports_database_and_host(client):
    response = client.get("/api/readyz")
    assert response.status_code == 200
    data = response.get_json()
    assert data["status"] == "ready"
    assert data["database"]["connected"] is True
    assert data["served_by"]
    assert data["version"] == "2.0.0"


def test_readiness_returns_503_when_the_database_is_down(client, monkeypatch):
    def broken(*_args, **_kwargs):
        raise OperationalError("SELECT 1", {}, Exception("Can't connect to MySQL server"))

    monkeypatch.setattr(db.session, "execute", broken)
    response = client.get("/api/readyz")
    assert response.status_code == 503
    assert response.get_json()["status"] == "unavailable"
    assert "Can't connect" in response.get_json()["database"]["error"]


def test_database_errors_become_a_clear_503(client, seeded, monkeypatch):
    from app.services import courses

    def broken(**_kwargs):
        raise OperationalError("SELECT", {}, Exception("server has gone away"))

    monkeypatch.setattr(courses, "search_courses", broken)
    response = client.get("/api/courses")
    assert response.status_code == 503
    assert "temporarily unavailable" in response.get_json()["error"]


def test_every_response_names_the_serving_node(client):
    assert client.get("/api/healthz").headers["X-Served-By"]


def test_unknown_route_is_a_json_404(client):
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    assert "error" in response.get_json()


def test_unexpected_errors_return_json_500_without_details():
    app = create_app(TestConfig)

    @app.get("/api/boom")
    def boom():
        raise RuntimeError("secret internal detail")

    response = app.test_client().get("/api/boom")
    assert response.status_code == 500
    assert "secret" not in response.get_data(as_text=True)


@pytest.mark.sqlite_only
def test_app_starts_even_when_the_database_is_unreachable(tmp_path):
    class Unreachable(TestConfig):
        SQLALCHEMY_DATABASE_URI = f"sqlite:///{tmp_path / 'missing-dir' / 'x.db'}"

    app = create_app(Unreachable)  # must not raise
    assert app.extensions["learnhub"]["db_ready"] is False
    assert app.test_client().get("/api/healthz").status_code == 200
    assert app.test_client().get("/api/readyz").status_code == 503


def test_init_db_command_seeds_once(app):
    runner = app.test_cli_runner()
    first = runner.invoke(args=["init-db"])
    second = runner.invoke(args=["init-db"])
    assert first.exit_code == 0
    assert "seeded courses=12 enrollments=300" in first.output
    assert "seeded courses=0 enrollments=0" in second.output  # idempotent: Ansible reports no change


def test_seed_on_start_loads_demo_data():
    class Seeding(TestConfig):
        SEED_ON_START = True

    app = create_app(Seeding)
    assert len(app.test_client().get("/api/courses").get_json()) == 12


def test_logs_are_written_to_log_dir(tmp_path):
    class Logging(TestConfig):
        LOG_DIR = str(tmp_path / "api")

    app = create_app(Logging)
    app.test_client().get("/api/courses")
    for handler in app.logger.handlers:
        handler.flush()
    log = (tmp_path / "api" / "app.log").read_text()
    assert "GET /api/courses 200" in log
