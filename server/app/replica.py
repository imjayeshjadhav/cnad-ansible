"""Reading from the replica: heavy, lag-tolerant queries go there; everything else stays on the primary.

Only the admin statistics and the enrollment export use the replica. Enrolling, looking up
"my learning", the catalogue and every admin edit read the primary, so nobody ever sees
a change they just made disappear because the replica had not caught up yet.

The replica is used only while it is healthy: both replication threads running and no more
than REPLICA_MAX_LAG seconds behind. The check runs at most every 5 seconds and costs one
query on a read-only monitoring account. If the replica is missing, broken or behind, reads
quietly fall back to the primary: replication trouble never becomes an outage.
"""
import threading
import time
from contextlib import contextmanager

from flask import Flask, current_app
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from . import metrics
from .models import db

CHECK_EVERY = 5  # seconds between health checks


class ReplicaHealth:
    def __init__(self, engine):
        self.engine = engine  # monitoring account on the replica, or None
        self.lock = threading.Lock()
        self.checked_at = 0.0
        self.lag: float | None = None
        self.usable = False


def init_app(app: Flask) -> None:
    url = app.config.get("MONITOR_REPLICA_URL")
    engine = create_engine(url, pool_pre_ping=True, pool_recycle=280) if url else None
    app.extensions["learnhub_replica"] = ReplicaHealth(engine)


def configured(app: Flask | None = None) -> bool:
    app = app or current_app
    return bool(app.config.get("DATABASE_REPLICA_URL"))


def measure_lag(engine) -> float | None:
    """Seconds the replica is behind, or None if replication is not running."""
    try:
        with engine.connect() as conn:
            row = conn.execute(text("SHOW REPLICA STATUS")).mappings().first()
    except SQLAlchemyError:
        return None
    if row is None:
        return None
    io = row.get("Slave_IO_Running") or row.get("Replica_IO_Running")
    sql = row.get("Slave_SQL_Running") or row.get("Replica_SQL_Running")
    behind = row.get("Seconds_Behind_Master", row.get("Seconds_Behind_Source"))
    if io != "Yes" or sql != "Yes" or behind is None:
        return None
    return float(behind)


def health() -> ReplicaHealth:
    return current_app.extensions["learnhub_replica"]


def status() -> dict:
    """For /api/readyz."""
    if not configured():
        return {"configured": False, "usable": False, "lag_seconds": None}
    usable()  # refresh if stale
    state = health()
    return {"configured": True, "usable": state.usable, "lag_seconds": state.lag}


def usable() -> bool:
    if not configured():
        return False
    state = health()
    with state.lock:
        if time.time() - state.checked_at >= CHECK_EVERY:
            state.checked_at = time.time()
            lag = measure_lag(state.engine) if state.engine is not None else None
            state.lag = lag
            state.usable = lag is not None and lag <= current_app.config["REPLICA_MAX_LAG"]
        return state.usable


@contextmanager
def read_session():
    """A session for lag-tolerant reads: the replica when healthy, otherwise the primary.

    Objects loaded from it must be used (serialised) inside the `with` block."""
    if usable():
        session = Session(db.engines["replica"])
        try:
            yield session
            metrics.DB_READS.labels("replica").inc()
        finally:
            session.close()
    else:
        yield db.session
        metrics.DB_READS.labels("primary").inc()
