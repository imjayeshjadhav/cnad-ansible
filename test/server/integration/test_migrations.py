"""Alembic migrations: the schema is versioned, reversible and adopts older databases.

Runs against a temporary SQLite file by default, or against TEST_DATABASE_URL (the
MariaDB service in CI) so the same migrations are proven on the production engine.
"""
import pytest
from flask_migrate import check, downgrade, upgrade
from sqlalchemy import inspect, text

from app import create_app
from app.config import TestConfig
from app.dbtools import MIGRATIONS_DIR, current_revision, head_revision
from app.models import db

DIRECTORY = str(MIGRATIONS_DIR)


def _wipe():
    db.session.remove()
    db.metadata.drop_all(db.engine)
    with db.engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS alembic_version"))


@pytest.fixture()
def migrating_app(tmp_path):
    uri = TestConfig.SQLALCHEMY_DATABASE_URI
    if uri.startswith("sqlite:///:memory:"):
        uri = f"sqlite:///{tmp_path / 'migrations.db'}"

    class MigrationConfig(TestConfig):
        SQLALCHEMY_DATABASE_URI = uri
        AUTO_CREATE_TABLES = False  # the schema must come from migrations only

    app = create_app(MigrationConfig)
    with app.app_context():
        _wipe()
    yield app
    with app.app_context():
        _wipe()


def columns(table):
    return {c["name"] for c in inspect(db.engine).get_columns(table)}


def init_db(app):
    return app.test_cli_runner().invoke(args=["init-db"])


def test_upgrade_from_an_empty_database_reaches_head(migrating_app):
    with migrating_app.app_context():
        upgrade(directory=DIRECTORY)
        assert current_revision() == head_revision() == "0002"
        assert {"courses", "students", "enrollments", "alembic_version"} <= set(inspect(db.engine).get_table_names())
        assert "updated_at" in columns("courses")


def test_models_and_migrations_agree(migrating_app):
    """Fails when someone changes a model and forgets to write a migration."""
    with migrating_app.app_context():
        upgrade(directory=DIRECTORY)
        check(directory=DIRECTORY)  # raises if autogenerate would produce any change


def test_downgrade_then_upgrade_again(migrating_app):
    with migrating_app.app_context():
        upgrade(directory=DIRECTORY)
        downgrade(directory=DIRECTORY, revision="0001")
        assert current_revision() == "0001"
        assert "updated_at" not in columns("courses")
        upgrade(directory=DIRECTORY)
        assert "updated_at" in columns("courses")


def test_new_column_is_backfilled_for_existing_rows(migrating_app):
    with migrating_app.app_context():
        upgrade(directory=DIRECTORY, revision="0001")
        db.session.execute(text(
            "INSERT INTO courses (code, title, description, category, instructor, difficulty,"
            " duration_weeks, capacity, created_at) VALUES ('OLD-101', 'Old', 'd', 'c', 'i', 'Beginner',"
            " 4, 10, '2026-01-02 03:04:05')"))
        db.session.commit()
        upgrade(directory=DIRECTORY)
        row = db.session.execute(text("SELECT created_at, updated_at FROM courses")).one()
        assert row.updated_at is not None
        assert str(row.updated_at) == str(row.created_at)


def test_database_created_before_migrations_is_adopted_and_upgraded(migrating_app):
    """A pre-Alembic database (tables, no alembic_version) is stamped, then upgraded."""
    with migrating_app.app_context():
        upgrade(directory=DIRECTORY, revision="0001")
        db.session.execute(text("DROP TABLE alembic_version"))
        db.session.commit()
    result = init_db(migrating_app)
    assert result.exit_code == 0, result.output
    assert "schema 0001 -> 0002" in result.output
    with migrating_app.app_context():
        assert current_revision() == "0002"
        assert "updated_at" in columns("courses")


def test_database_created_from_current_models_is_stamped_at_head(migrating_app):
    with migrating_app.app_context():
        db.metadata.create_all(db.engine)
    result = init_db(migrating_app)
    assert result.exit_code == 0, result.output
    assert "schema unchanged at 0002" in result.output


def test_init_db_reports_changes_then_nothing(migrating_app):
    first = init_db(migrating_app)
    second = init_db(migrating_app)
    assert "schema none -> 0002; seeded courses=12 enrollments=300" in first.output
    assert "schema unchanged at 0002; seeded courses=0 enrollments=0" in second.output
