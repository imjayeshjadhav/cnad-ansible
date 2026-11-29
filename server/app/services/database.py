"""Facts for the admin Database page: the primary, the replica, the schema and who may connect.

Everything is read through a read-only monitoring account (MONITOR_URL, MONITOR_REPLICA_URL),
never through the application's own account, so the page can show replication details and the
account list without the API holding any extra power.
"""
from flask import current_app
from sqlalchemy import create_engine, func, text
from sqlalchemy.exc import SQLAlchemyError

from ..dbtools import current_revision, head_revision
from ..errors import UpstreamUnavailable
from ..models import Course, Enrollment, Student, db

HINT = ("Database status needs MariaDB and its monitoring account. "
        "Start the Docker stack with: bash cloud/scripts/stack.sh up")
ACCOUNT_ROLES = {"learnhub": "application", "learnhub_report": "reporting", "repl": "replication",
                 "monitor": "monitoring"}

RUNBOOK = [
    {"title": "Check the replica has caught up (lag must be 0)",
     "command": 'docker compose -f cloud/docker/docker-compose.yml exec mariadb-replica sh -c '
                '\'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" -e "SHOW REPLICA STATUS\\G" | grep -E "Running|Behind"\''},
    {"title": "Run the whole failover drill (stop writes, promote, repoint, verify, rejoin)",
     "command": "bash cloud/scripts/db-failover.sh drill"},
    {"title": "Or step by step: stop writes to the old primary",
     "command": "docker compose -f cloud/docker/docker-compose.yml stop server worker"},
    {"title": "Promote the replica to primary",
     "command": "bash cloud/scripts/db-failover.sh promote"},
    {"title": "Point the API and worker at the new primary",
     "command": "DB_PRIMARY_HOST=mariadb-replica DB_REPLICA_URL= docker compose -f cloud/docker/docker-compose.yml "
                "up -d --no-deps --force-recreate server worker"},
    {"title": "Make the old primary a replica of the new one",
     "command": "bash cloud/scripts/db-failover.sh rejoin"},
    {"title": "Return to the normal layout afterwards",
     "command": "bash cloud/scripts/stack.sh down && bash cloud/scripts/stack.sh up"},
]


def _engine(key: str, setting: str):
    url = current_app.config.get(setting)
    if not url:
        return None
    engines = current_app.extensions.setdefault("learnhub_monitor_engines", {})
    if key not in engines:
        engines[key] = create_engine(url, pool_pre_ping=True, pool_recycle=280)
    return engines[key]


def _primary(engine) -> tuple[dict, list[dict]]:
    try:
        with engine.connect() as conn:
            scalar = lambda sql: conn.execute(text(sql)).scalar()  # noqa: E731
            status = lambda name: int(conn.execute(text(f"SHOW GLOBAL STATUS LIKE '{name}'")).one()[1])  # noqa: E731
            primary = {
                "host": engine.url.host, "version": scalar("SELECT VERSION()"),
                "uptime_seconds": status("Uptime"), "read_only": bool(scalar("SELECT @@global.read_only")),
                "tls": scalar("SELECT @@have_ssl") == "YES",
                "gtid": scalar("SELECT @@global.gtid_binlog_pos") or None,
                "connections": status("Threads_connected"),
            }
            rows = conn.execute(text(
                "SELECT User, Host, ssl_type FROM mysql.user "
                "WHERE User NOT IN ('', 'root', 'mariadb.sys', 'PUBLIC', 'healthcheck') ORDER BY User, Host")).all()
    except SQLAlchemyError as exc:
        current_app.logger.warning("database monitor cannot read the primary: %s", exc)
        raise UpstreamUnavailable("The database monitor couldn't connect to the primary. "
                                  "Check the database is running and the monitor account exists.") from exc
    accounts = [{"user": user, "host": host, "role": ACCOUNT_ROLES.get(user, "personal"),
                 "ssl_required": bool(ssl_type)} for user, host, ssl_type in rows]
    return primary, accounts


def _replica(engine) -> dict | None:
    if engine is None:
        return None
    base = {"host": engine.url.host, "connected": False, "io_running": False, "sql_running": False,
            "lag_seconds": None, "read_only": True, "gtid": None, "last_error": None}
    try:
        with engine.connect() as conn:
            row = conn.execute(text("SHOW REPLICA STATUS")).mappings().first()
            read_only = bool(conn.execute(text("SELECT @@global.read_only")).scalar())
            gtid = conn.execute(text("SELECT @@global.gtid_slave_pos")).scalar() or None
    except SQLAlchemyError as exc:
        return {**base, "last_error": f"Cannot connect to the replica: {str(exc.orig or exc).splitlines()[0][:120]}"}
    if row is None:
        return {**base, "connected": True, "read_only": read_only, "gtid": gtid,
                "last_error": "This server is not replicating from a primary."}
    behind = row.get("Seconds_Behind_Master")
    return {**base, "connected": True, "io_running": row.get("Slave_IO_Running") == "Yes",
            "sql_running": row.get("Slave_SQL_Running") == "Yes",
            "lag_seconds": None if behind is None else int(behind), "read_only": read_only, "gtid": gtid,
            "last_error": row.get("Last_SQL_Error") or row.get("Last_IO_Error") or None}


def _schema() -> dict:
    head = head_revision()
    try:
        revision = current_revision()
        tables = {name: db.session.query(func.count(model.__mapper__.primary_key[0])).scalar()
                  for name, model in (("courses", Course), ("students", Student), ("enrollments", Enrollment))}
    except SQLAlchemyError as exc:
        raise UpstreamUnavailable("The application database is not reachable right now.") from exc
    return {"revision": revision, "head": head, "up_to_date": revision == head, "tables": tables}


def status() -> dict:
    primary_engine = _engine("primary", "MONITOR_URL")
    if primary_engine is None:
        raise UpstreamUnavailable(HINT)
    primary, accounts = _primary(primary_engine)
    return {"primary": primary, "replica": _replica(_engine("replica", "MONITOR_REPLICA_URL")),
            "schema": _schema(), "accounts": accounts, "runbook": RUNBOOK}
