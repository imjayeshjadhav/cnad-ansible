from sqlalchemy import or_

from .. import cache
from ..errors import ConflictError, NotFoundError
from ..models import Course, db
from .enrollment import enrollment_counts
from .validation import validate_course


def search_courses(q: str = "", category: str = "", difficulty: str = "") -> list[dict]:
    query = Course.query
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(
            Course.title.ilike(like), Course.description.ilike(like),
            Course.instructor.ilike(like), Course.code.ilike(like),
        ))
    if category:
        query = query.filter(Course.category == category)
    if difficulty:
        query = query.filter(Course.difficulty == difficulty)

    counts = enrollment_counts()
    return [c.to_dict(counts.get(c.course_id, 0)) for c in query.order_by(Course.code).all()]


def get_course(course_id: int) -> Course:
    course = db.session.get(Course, course_id)
    if course is None:
        raise NotFoundError("Course not found.")
    return course


def _ensure_unique_code(code: str, exclude_id: int | None = None) -> None:
    existing = Course.query.filter_by(code=code).first()
    if existing and existing.course_id != exclude_id:
        raise ConflictError(f"Course code {code} is already in use.", {"code": "Already in use."})


def create_course(data: dict) -> Course:
    clean = validate_course(data)
    _ensure_unique_code(clean["code"])
    course = Course(**clean)
    db.session.add(course)
    db.session.commit()
    cache.invalidate_catalogue()
    return course


def update_course(course_id: int, data: dict) -> Course:
    course = get_course(course_id)
    clean = validate_course(data, partial=True)
    if "code" in clean:
        _ensure_unique_code(clean["code"], exclude_id=course_id)
    if "capacity" in clean and clean["capacity"] < len(course.enrollments):
        raise ConflictError(
            "Capacity cannot be lower than the current number of enrollments.",
            {"capacity": f"At least {len(course.enrollments)} students are enrolled."},
        )
    for field, value in clean.items():
        setattr(course, field, value)
    db.session.commit()
    cache.invalidate_catalogue()
    return course


def delete_course(course_id: int) -> None:
    course = get_course(course_id)
    db.session.delete(course)
    db.session.commit()
    cache.invalidate_catalogue()


def categories() -> list[str]:
    return [r[0] for r in db.session.query(Course.category).distinct().order_by(Course.category)]
