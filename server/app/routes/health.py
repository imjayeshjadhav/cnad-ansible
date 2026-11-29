"""Liveness and readiness probes — the contract used by load balancers,
Docker healthchecks and Kubernetes."""
import socket
import time

from flask import Blueprint, current_app, jsonify
from sqlalchemy import text

from .. import cache, replica
from ..models import db

bp = Blueprint("health", __name__, url_prefix="/api")
STARTED_AT = time.time()


@bp.get("/healthz")
def liveness():
    """The process is up. Never touches the database."""
    return jsonify(status="ok")


@bp.get("/readyz")
def readiness():
    """The process can serve traffic: the database answers."""
    started = time.perf_counter()
    try:
        db.session.execute(text("SELECT 1"))
        connected, error = True, None
    except Exception as exc:  # noqa: BLE001 — any DB failure means not ready
        db.session.rollback()
        connected, error = False, str(exc).splitlines()[0][:200]
    latency_ms = round((time.perf_counter() - started) * 1000, 1)

    url = db.engine.url
    body = {
        "status": "ready" if connected else "unavailable",
        "version": current_app.config["APP_VERSION"],
        "served_by": socket.gethostname(),
        "uptime_seconds": int(time.time() - STARTED_AT),
        "redis": cache.status(),
        "replica": replica.status(),
        "database": {
            "connected": connected,
            "engine": url.get_backend_name(),
            "host": url.host or "local",
            "latency_ms": latency_ms,
            "error": error,
        },
    }
    return jsonify(body), 200 if connected else 503
