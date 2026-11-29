"""Admin Monitoring page: summary, charts, logs and traces for the whole stack."""
from flask import Blueprint, jsonify, request

from ..auth import admin_required
from ..services import observability

bp = Blueprint("monitoring", __name__, url_prefix="/api/admin/monitoring")


@bp.get("/summary")
@admin_required
def summary():
    return jsonify(observability.summary())


@bp.get("/series")
@admin_required
def series():
    return jsonify(observability.series(request.args.get("range", "1h")))


@bp.get("/logs")
@admin_required
def logs():
    return jsonify(observability.logs(
        service=request.args.get("service", ""), level=request.args.get("level", ""),
        text=request.args.get("q", ""), minutes=request.args.get("minutes", 15, type=int),
        limit=request.args.get("limit", 100, type=int),
    ))


@bp.get("/traces")
@admin_required
def traces():
    return jsonify(observability.traces(limit=request.args.get("limit", 20, type=int),
                                        lookback=request.args.get("lookback", "1h")))


@bp.get("/traces/<trace_id>")
@admin_required
def trace(trace_id: str):
    return jsonify(observability.trace_detail(trace_id))
