"""Admin Database page: primary, replica, schema and accounts."""
from flask import Blueprint, jsonify

from ..auth import admin_required
from ..services import database

bp = Blueprint("database", __name__, url_prefix="/api/admin")


@bp.get("/database")
@admin_required
def database_status():
    return jsonify(database.status())
