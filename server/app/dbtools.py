"""Schema management helpers around Alembic, used by `flask init-db`.

Alembic is driven through Flask-Migrate (see create_app). These helpers add the
two things the release step needs: knowing which revision a database is at, and
adopting databases that were created before migrations existed.
"""
from pathlib import Path

from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from flask_migrate import stamp, upgrade
from sqlalchemy import inspect, text

from .models import db

MIGRATIONS_DIR = Path(__file__).resolve().parent.parent / "migrations"

# Before migrations existed, tables came from db.create_all(): exactly revision 0001.
LEGACY_BASELINE = "0001"
# The first revision that added a column: lets us tell the old schema from a newer one.
FIRST_COLUMN_REVISION = ("0002", "courses", "updated_at")


def head_revision() -> str:
    config = AlembicConfig()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    return ScriptDirectory.from_config(config).get_current_head()


def current_revision() -> str | None:
    """The revision recorded in the database, or None if it has never been migrated."""
    if "alembic_version" not in inspect(db.engine).get_table_names():
        return None
    return db.session.execute(text("SELECT version_num FROM alembic_version")).scalar()


def adopt_unversioned_database() -> str | None:
    """Record a revision for tables created without Alembic, so upgrade() will not
    try to create them again. Returns the revision stamped, or None if nothing to do."""
    inspector = inspect(db.engine)
    tables = set(inspector.get_table_names())
    if "alembic_version" in tables or "courses" not in tables:
        return None
    revision, table, column = FIRST_COLUMN_REVISION
    has_column = column in {c["name"] for c in inspector.get_columns(table)}
    chosen = revision if has_column else LEGACY_BASELINE
    stamp(directory=str(MIGRATIONS_DIR), revision=chosen)
    return chosen


def migrate_to_head() -> tuple[str | None, str]:
    """Bring the database to the latest revision. Returns (revision before, revision after)."""
    adopt_unversioned_database()
    before = current_revision()
    upgrade(directory=str(MIGRATIONS_DIR))
    db.session.remove()
    return before, current_revision() or head_revision()
