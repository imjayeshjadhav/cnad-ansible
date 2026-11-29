import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Enrollment, Student, db


def test_course_to_dict_reports_seats(make_course, make_student, enroll):
    course = make_course(capacity=2)
    enroll(make_student(), course)
    data = course.to_dict()
    assert data["enrolled"] == 1
    assert data["seats_left"] == 1


def test_seats_left_never_goes_negative(make_course):
    assert make_course(capacity=1).to_dict(enrolled=5)["seats_left"] == 0


def test_student_email_is_unique(make_student):
    make_student(email="same@test.edu")
    with pytest.raises(IntegrityError):
        db.session.add(Student(name="Copy", email="same@test.edu"))
        db.session.commit()
    db.session.rollback()


def test_database_blocks_duplicate_enrollment(make_course, make_student, enroll):
    """The unique constraint is the last line of defence when web nodes race."""
    course, student = make_course(), make_student()
    enroll(student, course)
    with pytest.raises(IntegrityError):
        db.session.add(Enrollment(student_id=student.student_id, course_id=course.course_id))
        db.session.commit()
    db.session.rollback()


def test_course_code_is_unique(make_course):
    make_course(code="DUP-101")
    with pytest.raises(IntegrityError):
        make_course(code="DUP-101")
    db.session.rollback()


def test_deleting_a_course_deletes_its_enrollments(make_course, make_student, enroll):
    course = make_course()
    enroll(make_student(), course)
    enroll(make_student(), course)
    db.session.delete(course)
    db.session.commit()
    assert Enrollment.query.count() == 0
    assert Student.query.count() == 2  # students are kept


def test_updated_at_changes_when_a_course_is_edited(make_course):
    from datetime import timedelta

    from app.models import utcnow

    course = make_course()
    old = utcnow() - timedelta(days=1)
    course.updated_at = old
    db.session.commit()
    course.title = "Renamed"
    db.session.commit()
    assert course.updated_at > old
    assert course.to_dict()["updated_at"] == course.updated_at.isoformat()


def test_enrollment_to_dict_embeds_student_and_course(make_course, make_student, enroll):
    enrollment = enroll(make_student(name="Ravi"), make_course(code="EMB-101"))
    data = enrollment.to_dict()
    assert data["student"]["name"] == "Ravi"
    assert data["course"]["code"] == "EMB-101"
    assert data["status"] == "active"
