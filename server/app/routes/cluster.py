"""Admin "Load balancing" page: replicas, the autoscaler, and the load generator."""
from flask import Blueprint, current_app, jsonify, request

from ..auth import admin_required
from ..services import cluster

bp = Blueprint("cluster", __name__, url_prefix="/api/admin/cluster")


@bp.get("/status")
@admin_required
def status():
    return jsonify(cluster.status())


@bp.post("/scale")
@admin_required
def scale():
    result = cluster.scale((request.get_json(silent=True) or {}).get("replicas"))
    current_app.logger.info("admin scaled the API to %s replicas", request.get_json()["replicas"])
    return jsonify(result)


@bp.post("/autoscale")
@admin_required
def autoscale():
    return jsonify(cluster.autoscale((request.get_json(silent=True) or {}).get("enabled")))


@bp.post("/loadtest")
@admin_required
def loadtest():
    body = request.get_json(silent=True) or {}
    result = cluster.start_loadtest(body.get("pattern"), body.get("peak_rps"), body.get("duration_seconds"))
    current_app.logger.info("admin started a %s load test", body.get("pattern"))
    return jsonify(result)


@bp.post("/loadtest/stop")
@admin_required
def loadtest_stop():
    return jsonify(cluster.stop_loadtest())
