"""Pure input validation — no database access, so it is easy to unit test."""
import re

from ..errors import ValidationError
from ..models import DIFFICULTIES

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
CODE_RE = re.compile(r"^[A-Z]{2,4}-\d{3}$")

COURSE_TEXT_FIELDS = {
    "code": 12,
    "title": 150,
    "description": 2000,
    "category": 60,
    "instructor": 100,
}


def _int(value, field, errors, minimum, maximum):
    if isinstance(value, bool):
        errors[field] = "Enter a whole number."
        return None
    try:
        number = int(value)
    except (TypeError, ValueError):
        errors[field] = "Enter a whole number."
        return None
    if not minimum <= number <= maximum:
        errors[field] = f"Enter a number from {minimum} to {maximum}."
        return None
    return number


def validate_enrollment(data: dict) -> dict:
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    course_id = data.get("course_id")

    errors = {}
    if len(name) < 2:
        errors["name"] = "Enter your full name."
    elif len(name) > 100:
        errors["name"] = "Name must be 100 characters or fewer."
    if not EMAIL_RE.match(email):
        errors["email"] = "Enter a valid email address, like name@university.edu."
    if isinstance(course_id, bool) or not isinstance(course_id, int):
        errors["course_id"] = "Choose a course."
    if errors:
        raise ValidationError("Check the highlighted fields.", errors)
    return {"name": name, "email": email, "course_id": course_id}


def validate_course(data: dict, partial: bool = False) -> dict:
    """Return cleaned course fields. With partial=True only supplied fields are checked."""
    errors: dict[str, str] = {}
    clean: dict = {}

    for field, max_len in COURSE_TEXT_FIELDS.items():
        if partial and field not in data:
            continue
        value = str(data.get(field, "")).strip()
        if not value:
            errors[field] = "This field is required."
        elif len(value) > max_len:
            errors[field] = f"Must be {max_len} characters or fewer."
        else:
            clean[field] = value

    if "code" in clean:
        clean["code"] = clean["code"].upper()
        if not CODE_RE.match(clean["code"]):
            errors["code"] = "Use a code like CND-401."
            del clean["code"]

    if not partial or "difficulty" in data:
        difficulty = str(data.get("difficulty", "")).strip()
        if difficulty not in DIFFICULTIES:
            errors["difficulty"] = "Choose Beginner, Intermediate or Advanced."
        else:
            clean["difficulty"] = difficulty

    for field, low, high in (("duration_weeks", 1, 52), ("capacity", 1, 500)):
        if not partial or field in data:
            number = _int(data.get(field), field, errors, low, high)
            if number is not None:
                clean[field] = number

    if errors:
        raise ValidationError("Check the highlighted fields.", errors)
    return clean
