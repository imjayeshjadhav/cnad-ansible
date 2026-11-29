"""Unit tests for the worker's daily enrollment report (runs against SQLite)."""
from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import create_engine, text

import enrollment_report as report


@pytest.fixture()
def database_url(tmp_path):
    url = f"sqlite:///{tmp_path / 'learnhub.db'}"
    engine = create_engine(url)
    now = datetime(2026, 11, 29, 12, 0, 0)
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE courses (course_id INTEGER PRIMARY KEY, code TEXT, title TEXT, category TEXT,"
            " instructor TEXT, capacity INTEGER)"))
        conn.execute(text(
            "CREATE TABLE enrollments (enrollment_id INTEGER PRIMARY KEY, student_id INTEGER,"
            " course_id INTEGER, enrollment_date DATETIME, status TEXT)"))
        conn.execute(text(
            "INSERT INTO courses VALUES (1,'CND-401','Cloud Native','Cloud','Dr. A',4),"
            " (2,'DEV-310','Ansible','DevOps','Prof. B',2), (3,'SEC-240','Security','Security','Dr. C',10)"))
        rows = [
            (1, 1, 1, now - timedelta(hours=2), "active"),
            (2, 2, 1, now - timedelta(days=3), "completed"),
            (3, 3, 2, now - timedelta(hours=5), "active"),
            (4, 4, 2, now - timedelta(days=10), "active"),
        ]
        for row in rows:
            conn.execute(text("INSERT INTO enrollments VALUES (:a,:b,:c,:d,:e)"),
                         dict(zip("abcde", row)))
    return url, now


def test_fetch_and_build_report(database_url):
    url, now = database_url
    rows = report.build_report(report.fetch_rows(url, now))
    by_code = {r["code"]: r for r in rows}
    assert list(by_code) == ["CND-401", "DEV-310", "SEC-240"]
    assert by_code["CND-401"] == {
        "code": "CND-401", "title": "Cloud Native", "category": "Cloud", "instructor": "Dr. A",
        "capacity": 4, "enrolled": 2, "seats_left": 2, "fill_rate": "0.500",
        "new_last_24h": 1, "completed": 1,
    }
    assert by_code["DEV-310"]["seats_left"] == 0
    assert by_code["SEC-240"]["enrolled"] == 0  # courses with no enrollments still appear


def test_build_report_handles_zero_capacity():
    rows = report.build_report([{"code": "X-1", "title": "", "category": "", "instructor": "",
                                 "capacity": 0, "enrolled": 0, "new_last_24h": None, "completed": None}])
    assert rows[0]["fill_rate"] == "0.000"
    assert rows[0]["new_last_24h"] == 0


def test_write_csv_is_atomic_and_named_by_day(tmp_path):
    path = report.write_csv([{f: 1 for f in report.FIELDS}], tmp_path / "out", date(2026, 11, 29))
    assert path.name == "enrollment-summary-2026-11-29.csv"
    assert path.read_text().splitlines()[0] == ",".join(report.FIELDS)
    assert not list((tmp_path / "out").glob("*.tmp"))


def test_prune_keeps_recent_reports_only(tmp_path):
    today = date(2026, 11, 29)
    for days in (0, 10, 31, 60):
        (tmp_path / f"enrollment-summary-{(today - timedelta(days=days)).isoformat()}.csv").touch()
    (tmp_path / "enrollment-summary-not-a-date.csv").touch()
    assert report.prune(tmp_path, keep_days=30, today=today) == 2
    remaining = sorted(p.name for p in tmp_path.iterdir())
    assert "enrollment-summary-2026-11-29.csv" in remaining
    assert "enrollment-summary-not-a-date.csv" in remaining  # unknown files are left alone


def test_main_writes_a_report(database_url, tmp_path, monkeypatch):
    url, _ = database_url
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setenv("REPORT_DIR", str(tmp_path / "reports"))
    monkeypatch.delenv("LOG_DIR", raising=False)
    assert report.main() == 0
    [csv_file] = (tmp_path / "reports").glob("*.csv")
    assert len(csv_file.read_text().splitlines()) == 4  # header + 3 courses


def test_main_fails_cleanly_without_configuration(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert report.main() == 2


def test_main_gives_up_when_the_database_is_unreachable(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'no-such-dir' / 'x.db'}")
    monkeypatch.setenv("REPORT_DIR", str(tmp_path / "reports"))
    monkeypatch.setattr(report.time, "sleep", lambda _s: None)
    assert report.main() == 1
    assert not (tmp_path / "reports").exists()
