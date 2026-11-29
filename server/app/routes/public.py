from flask import Blueprint, current_app, jsonify, request

from .. import cache
from ..limits import rate_limit
from ..models import DIFFICULTIES, Course, Enrollment, Student, db
from ..services import courses as course_service
from ..services.enrollment import enroll_student, student_enrollments

bp = Blueprint("public", __name__, url_prefix="/api")


@bp.get("/courses")
def list_courses():
    return cache.cached_json(lambda: course_service.search_courses(
        q=request.args.get("q", ""),
        category=request.args.get("category", ""),
        difficulty=request.args.get("difficulty", ""),
    ))


@bp.get("/courses/<int:course_id>")
def get_course(course_id: int):
    return cache.cached_json(lambda: course_service.get_course(course_id).to_dict())


@bp.get("/meta")
def meta():
    return cache.cached_json(lambda: {
        "categories": course_service.categories(),
        "difficulties": list(DIFFICULTIES),
        "stats": {
            "courses": Course.query.count(),
            "students": Student.query.count(),
            "enrollments": Enrollment.query.count(),
            "instructors": db.session.query(Course.instructor).distinct().count(),
        },
    })


@bp.post("/enrollments")
@rate_limit("enroll")
def create_enrollment():
    enrollment = enroll_student(request.get_json(silent=True) or {})
    current_app.logger.info(
        "enrollment created student=%s course=%s",
        enrollment.student.email, enrollment.course.code,
    )
    return jsonify(enrollment.to_dict()), 201


@bp.get("/students/<path:email>/enrollments")
def get_student_enrollments(email: str):
    student, rows = student_enrollments(email)
    return jsonify(student=student.to_dict(), enrollments=[e.to_dict() for e in rows])
