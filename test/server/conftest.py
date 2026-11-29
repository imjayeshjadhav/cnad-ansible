"""Shared fixtures for the LearnHub API tests.

By default every test gets a fresh in-memory SQLite database. Set
TEST_DATABASE_URL (e.g. a MariaDB URL in CI) to run the same tests against a
real server database; tables are dropped after each test.
"""
from datetime import timedelta

import pytest

from app import create_app
from app.auth import issue_token
from app.config import TestConfig
from app.models import Course, Enrollment, Student, db, utcnow
from app.seed import seed_all

USING_SQLITE = TestConfig.SQLALCHEMY_DATABASE_URI.startswith("sqlite")


def pytest_collection_modifyitems(config, items):
    if USING_SQLITE:
        return
    skip = pytest.mark.skip(reason="SQLite-specific test; running against TEST_DATABASE_URL")
    for item in items:
        if "sqlite_only" in item.keywords:
            item.add_marker(skip)


@pytest.fixture()
def app():
    application = create_app(TestConfig)
    yield application
    with application.app_context():
        db.session.remove()
        db.metadata.drop_all(db.engine)


@pytest.fixture()
def ctx(app):
    """An application context, for tests that call services or models directly."""
    with app.app_context():
        yield app


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def seeded(ctx):
    """The demo data set: 12 courses, 70 students, 300 enrollments."""
    return seed_all()


@pytest.fixture()
def admin_headers(ctx):
    return {"Authorization": f"Bearer {issue_token('admin')}"}


@pytest.fixture()
def make_course(ctx):
    counter = {"n": 0}

    def _make(**overrides):
        counter["n"] += 1
        fields = {
            "code": f"TST-{100 + counter['n']}",
            "title": f"Test course {counter['n']}",
            "description": "A course used by the test suite.",
            "category": "Testing",
            "instructor": "Dr. Test",
            "difficulty": "Beginner",
            "duration_weeks": 6,
            "capacity": 30,
        }
        fields.update(overrides)
        course = Course(**fields)
        db.session.add(course)
        db.session.commit()
        return course

    return _make


@pytest.fixture()
def make_student(ctx):
    counter = {"n": 0}

    def _make(**overrides):
        counter["n"] += 1
        fields = {"name": f"Student {counter['n']}", "email": f"student{counter['n']}@test.edu"}
        fields.update(overrides)
        student = Student(**fields)
        db.session.add(student)
        db.session.commit()
        return student

    return _make


@pytest.fixture()
def enroll(ctx):
    def _enroll(student, course, days_ago=0, status="active"):
        enrollment = Enrollment(
            student_id=student.student_id,
            course_id=course.course_id,
            enrollment_date=utcnow() - timedelta(days=days_ago),
            status=status,
        )
        db.session.add(enrollment)
        db.session.commit()
        return enrollment

    return _enroll


def valid_course_payload(**overrides):
    payload = {
        "code": "NEW-101",
        "title": "New Course",
        "description": "Something worth learning.",
        "category": "Testing",
        "instructor": "Prof. New",
        "difficulty": "Intermediate",
        "duration_weeks": 8,
        "capacity": 40,
    }
    payload.update(overrides)
    return payload


@pytest.fixture()
def course_payload():
    return valid_course_payload


@pytest.fixture(autouse=True)
def _isolate_env(monkeypatch):
    """Tests must not depend on a developer's shell environment."""
    for key in ("SEED_ON_START", "LOG_DIR", "DATABASE_URL"):
        monkeypatch.delenv(key, raising=False)
