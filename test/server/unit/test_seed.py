from app.models import Course, Enrollment, Student
from app.seed import seed_all


def test_seed_loads_the_demo_data(ctx):
    assert seed_all() == {"courses": 12, "enrollments": 300}
    assert Course.query.count() == 12
    assert Student.query.count() == 70


def test_seed_is_idempotent(ctx):
    seed_all()
    assert seed_all() == {"courses": 0, "enrollments": 0}
    assert Enrollment.query.count() == 300


def test_seed_respects_course_capacity(ctx):
    seed_all()
    for course in Course.query.all():
        assert len(course.enrollments) <= course.capacity


def test_seed_is_deterministic(app):
    """Every environment shows the same demo numbers."""
    with app.app_context():
        seed_all()
        first = sorted((c.code, len(c.enrollments)) for c in Course.query.all())
    from app.models import db

    with app.app_context():
        db.metadata.drop_all(db.engine)
        db.metadata.create_all(db.engine)
        seed_all()
        second = sorted((c.code, len(c.enrollments)) for c in Course.query.all())
    assert first == second
