import csv
import io

import pytest

from app.models import Enrollment


class TestAuthentication:
    def test_login_returns_a_token(self, client):
        response = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"})
        assert response.status_code == 200
        assert response.get_json()["token"]

    def test_wrong_password_is_rejected(self, client):
        response = client.post("/api/admin/login", json={"username": "admin", "password": "guess"})
        assert response.status_code == 401
        assert "token" not in response.get_json()

    @pytest.mark.parametrize(
        "headers",
        [{}, {"Authorization": "Token abc"}, {"Authorization": "Bearer not-a-real-token"}],
    )
    def test_admin_endpoints_require_a_valid_token(self, client, headers):
        assert client.get("/api/admin/stats", headers=headers).status_code == 401
        assert client.post("/api/admin/courses", json={}, headers=headers).status_code == 401
        assert client.delete("/api/admin/courses/1", headers=headers).status_code == 401

    def test_token_from_login_unlocks_admin_endpoints(self, client, seeded):
        token = client.post("/api/admin/login", json={"username": "admin", "password": "admin123"}).get_json()["token"]
        assert client.get("/api/admin/stats", headers={"Authorization": f"Bearer {token}"}).status_code == 200


def test_stats_shape(client, seeded, admin_headers):
    data = client.get("/api/admin/stats", headers=admin_headers).get_json()
    assert data["totals"]["courses"] == 12
    assert data["totals"]["enrollments"] == 300
    assert len(data["daily"]) == 30
    assert len(data["recent"]) == 8
    assert data["course_fill"][0]["fill_rate"] >= data["course_fill"][-1]["fill_rate"]


class TestCourseCrud:
    def test_create(self, client, ctx, admin_headers, course_payload):
        response = client.post("/api/admin/courses", json=course_payload(code="new-101"), headers=admin_headers)
        assert response.status_code == 201
        created = response.get_json()
        assert created["code"] == "NEW-101"
        assert client.get(f"/api/courses/{created['course_id']}").status_code == 200

    def test_create_rejects_duplicate_code(self, client, seeded, admin_headers, course_payload):
        response = client.post("/api/admin/courses", json=course_payload(code="CND-401"), headers=admin_headers)
        assert response.status_code == 409
        assert response.get_json()["fields"] == {"code": "Already in use."}

    def test_create_rejects_invalid_course(self, client, ctx, admin_headers):
        response = client.post("/api/admin/courses", json={"code": "bad"}, headers=admin_headers)
        assert response.status_code == 400
        assert "code" in response.get_json()["fields"]

    def test_update_changes_only_supplied_fields(self, client, seeded, admin_headers):
        response = client.put("/api/admin/courses/1", json={"title": "Cloud Native Apps"}, headers=admin_headers)
        assert response.status_code == 200
        course = response.get_json()
        assert course["title"] == "Cloud Native Apps"
        assert course["code"] == "CND-401"

    def test_update_cannot_take_another_courses_code(self, client, seeded, admin_headers):
        response = client.put("/api/admin/courses/1", json={"code": "DEV-310"}, headers=admin_headers)
        assert response.status_code == 409

    def test_capacity_cannot_drop_below_enrollments(self, client, seeded, admin_headers):
        enrolled = client.get("/api/courses/1").get_json()["enrolled"]
        response = client.put("/api/admin/courses/1", json={"capacity": enrolled - 1}, headers=admin_headers)
        assert response.status_code == 409
        assert "capacity" in response.get_json()["fields"]

    def test_delete_removes_course_and_enrollments(self, client, seeded, admin_headers):
        before = Enrollment.query.count()
        enrolled = client.get("/api/courses/1").get_json()["enrolled"]
        assert client.delete("/api/admin/courses/1", headers=admin_headers).status_code == 204
        assert client.get("/api/courses/1").status_code == 404
        assert Enrollment.query.count() == before - enrolled

    def test_update_and_delete_unknown_course_return_404(self, client, ctx, admin_headers):
        assert client.put("/api/admin/courses/999", json={"title": "x"}, headers=admin_headers).status_code == 404
        assert client.delete("/api/admin/courses/999", headers=admin_headers).status_code == 404


class TestEnrollmentReport:
    def test_lists_all_enrollments_newest_first(self, client, seeded, admin_headers):
        rows = client.get("/api/admin/enrollments", headers=admin_headers).get_json()
        assert len(rows) == 300
        dates = [r["enrollment_date"] for r in rows]
        assert dates == sorted(dates, reverse=True)

    def test_filters_by_course_and_text(self, client, seeded, admin_headers):
        by_course = client.get("/api/admin/enrollments?course_id=1", headers=admin_headers).get_json()
        assert by_course and {r["course"]["code"] for r in by_course} == {"CND-401"}
        by_text = client.get("/api/admin/enrollments?q=DEV-410", headers=admin_headers).get_json()
        assert by_text and {r["course"]["code"] for r in by_text} == {"DEV-410"}

    def test_csv_export(self, client, seeded, admin_headers):
        response = client.get("/api/admin/enrollments?format=csv", headers=admin_headers)
        assert response.status_code == 200
        assert response.mimetype == "text/csv"
        assert "attachment" in response.headers["Content-Disposition"]
        rows = list(csv.DictReader(io.StringIO(response.get_data(as_text=True))))
        assert len(rows) == 300
        assert set(rows[0]) >= {"student_email", "course_code", "enrollment_date"}
