from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from .. import cache, metrics
from ..errors import ConflictError, NotFoundError, ServiceError
from ..models import Course, Enrollment, Student, db
from .validation import validate_enrollment


def enrollment_counts(session=None) -> dict[int, int]:
    """course_id -> number of enrollments, in one query."""
    rows = (
        (session or db.session).query(Enrollment.course_id, func.count(Enrollment.enrollment_id))
        .group_by(Enrollment.course_id)
        .all()
    )
    return {course_id: count for course_id, count in rows}


def enroll_student(data: dict) -> Enrollment:
    try:
        clean = validate_enrollment(data)
    except ServiceError:
        metrics.count_enrollment("invalid")
        raise

    course = db.session.get(Course, clean["course_id"])
    if course is None:
        raise NotFoundError("That course no longer exists.")

    student = Student.query.filter_by(email=clean["email"]).first()
    if student is None:
        student = Student(name=clean["name"], email=clean["email"])
        db.session.add(student)
        db.session.flush()

    duplicate = Enrollment.query.filter_by(
        student_id=student.student_id, course_id=course.course_id
    ).first()
    if duplicate:
        db.session.rollback()
        metrics.count_enrollment("duplicate")
        raise ConflictError(f"{clean['email']} is already enrolled in {course.title}.")

    taken = Enrollment.query.filter_by(course_id=course.course_id).count()
    if taken >= course.capacity:
        db.session.rollback()
        metrics.count_enrollment("full")
        raise ConflictError(f"{course.title} is full. Choose another course.")

    enrollment = Enrollment(student_id=student.student_id, course_id=course.course_id)
    db.session.add(enrollment)
    try:
        db.session.commit()
    except IntegrityError:
        # Two web nodes raced on the same student/course: the DB constraint wins.
        db.session.rollback()
        raise ConflictError(f"{clean['email']} is already enrolled in {course.title}.")
    cache.invalidate_catalogue()  # seats left changed
    metrics.count_enrollment("created")
    return enrollment


def student_enrollments(email: str) -> tuple[Student, list[Enrollment]]:
    student = Student.query.filter_by(email=email.strip().lower()).first()
    if student is None:
        raise NotFoundError("No student found with that email. Enroll in a course to get started.")
    rows = sorted(student.enrollments, key=lambda e: e.enrollment_date, reverse=True)
    return student, rows
