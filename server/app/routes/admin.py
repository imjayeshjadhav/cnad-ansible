import csv
import io

from flask import Blueprint, Response, current_app, jsonify, request
from sqlalchemy import or_

from ..auth import admin_required, check_credentials, issue_token
from ..limits import rate_limit
from .. import replica
from ..models import Course, Enrollment, Student
from ..services import courses as course_service
from ..services.stats import overview

bp = Blueprint("admin", __name__, url_prefix="/api/admin")


@bp.post("/login")
@rate_limit("login")
def login():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", ""))
    if not check_credentials(username, str(data.get("password", ""))):
        current_app.logger.warning("failed admin login user=%r ip=%s", username, request.remote_addr)
        return jsonify(error="Incorrect username or password."), 401
    current_app.logger.info("admin login user=%s", username)
    return jsonify(token=issue_token(username), username=username)


@bp.get("/stats")
@admin_required
def stats():
    with replica.read_session() as session:
        return jsonify(overview(session))


@bp.get("/enrollments")
@admin_required
def enrollments():
    q = request.args.get("q", "").strip()
    course_id = request.args.get("course_id", type=int)
    as_csv = request.args.get("format") == "csv"

    # A heavy, lag-tolerant read: served by the replica when it is healthy. Everything is
    # turned into plain data inside the block, while the session is still open.
    with replica.read_session() as session:
        query = session.query(Enrollment).join(Student).join(Course)
        if q:
            like = f"%{q}%"
            query = query.filter(or_(
                Student.name.ilike(like), Student.email.ilike(like),
                Course.title.ilike(like), Course.code.ilike(like),
            ))
        if course_id:
            query = query.filter(Enrollment.course_id == course_id)
        rows = query.order_by(Enrollment.enrollment_date.desc()).all()
        if as_csv:
            records = [[e.enrollment_id, e.enrollment_date.isoformat(timespec="seconds"), e.status,
                        e.student.name, e.student.email, e.course.code, e.course.title, e.course.category]
                       for e in rows]
        else:
            payload = [e.to_dict() for e in rows]

    if as_csv:
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(["enrollment_id", "enrollment_date", "status", "student_name",
                         "student_email", "course_code", "course_title", "category"])
        writer.writerows(records)
        return Response(
            buffer.getvalue(), mimetype="text/csv",
            headers={"Content-Disposition": "attachment; filename=learnhub-enrollments.csv"},
        )
    return jsonify(payload)


@bp.post("/courses")
@admin_required
def create_course():
    course = course_service.create_course(request.get_json(silent=True) or {})
    current_app.logger.info("course created code=%s", course.code)
    return jsonify(course.to_dict()), 201


@bp.put("/courses/<int:course_id>")
@admin_required
def update_course(course_id: int):
    course = course_service.update_course(course_id, request.get_json(silent=True) or {})
    current_app.logger.info("course updated code=%s", course.code)
    return jsonify(course.to_dict())


@bp.delete("/courses/<int:course_id>")
@admin_required
def delete_course(course_id: int):
    course_service.delete_course(course_id)
    current_app.logger.info("course deleted id=%s", course_id)
    return "", 204
