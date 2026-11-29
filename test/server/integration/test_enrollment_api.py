from app.models import Enrollment, Student


def enroll(client, **overrides):
    body = {"name": "Asha Rao", "email": "asha.rao@mitaoe.ac.in", "course_id": 1}
    body.update(overrides)
    return client.post("/api/enrollments", json=body)


def test_enrollment_is_created(client, seeded):
    response = enroll(client)
    assert response.status_code == 201
    data = response.get_json()
    assert data["status"] == "active"
    assert data["course"]["code"] == "CND-401"
    assert data["student"]["email"] == "asha.rao@mitaoe.ac.in"


def test_new_student_record_is_created_once(client, seeded, ctx):
    enroll(client, course_id=1)
    enroll(client, course_id=2, name="Asha R.")
    students = Student.query.filter_by(email="asha.rao@mitaoe.ac.in").all()
    assert len(students) == 1
    assert len(students[0].enrollments) == 2


def test_duplicate_enrollment_is_rejected_with_409(client, seeded):
    assert enroll(client).status_code == 201
    response = enroll(client, email="ASHA.RAO@mitaoe.ac.in")  # same email, other case
    assert response.status_code == 409
    assert "already enrolled" in response.get_json()["error"]


def test_full_course_is_rejected_with_409(client, make_course):
    course = make_course(capacity=1)
    assert enroll(client, course_id=course.course_id, email="first@test.edu").status_code == 201
    response = enroll(client, course_id=course.course_id, email="second@test.edu")
    assert response.status_code == 409
    assert "is full" in response.get_json()["error"]


def test_rejected_enrollment_leaves_no_partial_student(client, make_course, ctx):
    course = make_course(capacity=1)
    enroll(client, course_id=course.course_id, email="first@test.edu")
    enroll(client, course_id=course.course_id, email="late@test.edu")
    assert Student.query.filter_by(email="late@test.edu").first() is None


def test_invalid_input_returns_field_errors(client, seeded):
    response = client.post("/api/enrollments", json={"name": "A", "email": "nope"})
    assert response.status_code == 400
    assert set(response.get_json()["fields"]) == {"name", "email", "course_id"}


def test_missing_body_is_handled(client, seeded):
    response = client.post("/api/enrollments", data="not json", content_type="text/plain")
    assert response.status_code == 400


def test_unknown_course_returns_404(client, seeded):
    assert enroll(client, course_id=9999).status_code == 404


def test_student_dashboard_lists_newest_first(client, seeded):
    enroll(client, course_id=1)
    enroll(client, course_id=2)
    response = client.get("/api/students/Asha.Rao@mitaoe.ac.in/enrollments")
    assert response.status_code == 200
    data = response.get_json()
    assert data["student"]["name"] == "Asha Rao"
    dates = [e["enrollment_date"] for e in data["enrollments"]]
    assert dates == sorted(dates, reverse=True)


def test_unknown_student_returns_404(client, seeded):
    response = client.get("/api/students/nobody@test.edu/enrollments")
    assert response.status_code == 404
    assert "No student found" in response.get_json()["error"]


def test_enrollment_count_updates_course_seats(client, seeded, ctx):
    before = client.get("/api/courses/2").get_json()
    enroll(client, course_id=2)
    after = client.get("/api/courses/2").get_json()
    assert after["enrolled"] == before["enrolled"] + 1
    assert after["seats_left"] == before["seats_left"] - 1
    assert Enrollment.query.count() == 301
