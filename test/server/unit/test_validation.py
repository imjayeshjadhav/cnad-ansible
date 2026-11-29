"""Input validation is pure Python: no database, no Flask."""
import pytest

from app.errors import ValidationError
from app.services.validation import validate_course, validate_enrollment


class TestEnrollmentValidation:
    def test_accepts_and_normalises_valid_input(self):
        clean = validate_enrollment({"name": "  Asha Rao ", "email": " Asha.Rao@MITAOE.ac.in ", "course_id": 3})
        assert clean == {"name": "Asha Rao", "email": "asha.rao@mitaoe.ac.in", "course_id": 3}

    @pytest.mark.parametrize(
        ("payload", "field"),
        [
            ({"name": "A", "email": "a@b.co", "course_id": 1}, "name"),
            ({"name": "x" * 101, "email": "a@b.co", "course_id": 1}, "name"),
            ({"name": "Asha", "email": "not-an-email", "course_id": 1}, "email"),
            ({"name": "Asha", "email": "a@b", "course_id": 1}, "email"),
            ({"name": "Asha", "email": "a@b.co", "course_id": "1"}, "course_id"),
            ({"name": "Asha", "email": "a@b.co", "course_id": True}, "course_id"),
            ({"name": "Asha", "email": "a@b.co"}, "course_id"),
        ],
    )
    def test_rejects_each_invalid_field(self, payload, field):
        with pytest.raises(ValidationError) as excinfo:
            validate_enrollment(payload)
        assert field in excinfo.value.fields

    def test_reports_every_invalid_field_at_once(self):
        with pytest.raises(ValidationError) as excinfo:
            validate_enrollment({})
        assert set(excinfo.value.fields) == {"name", "email", "course_id"}
        assert excinfo.value.status == 400


class TestCourseValidation:
    def full(self, **overrides):
        data = {
            "code": "cnd-401", "title": "Cloud", "description": "Desc", "category": "Cloud",
            "instructor": "Dr. X", "difficulty": "Advanced", "duration_weeks": "12", "capacity": 60,
        }
        data.update(overrides)
        return data

    def test_cleans_a_complete_course(self):
        clean = validate_course(self.full())
        assert clean["code"] == "CND-401"  # upper-cased
        assert clean["duration_weeks"] == 12  # coerced from string
        assert clean["capacity"] == 60

    @pytest.mark.parametrize(
        ("overrides", "field"),
        [
            ({"code": "CND401"}, "code"),
            ({"code": "TOOLONG-001"}, "code"),
            ({"title": "   "}, "title"),
            ({"description": "x" * 2001}, "description"),
            ({"difficulty": "Expert"}, "difficulty"),
            ({"duration_weeks": 0}, "duration_weeks"),
            ({"duration_weeks": 53}, "duration_weeks"),
            ({"capacity": "many"}, "capacity"),
            ({"capacity": 501}, "capacity"),
            ({"capacity": True}, "capacity"),
        ],
    )
    def test_rejects_invalid_values(self, overrides, field):
        with pytest.raises(ValidationError) as excinfo:
            validate_course(self.full(**overrides))
        assert field in excinfo.value.fields

    def test_partial_update_checks_only_supplied_fields(self):
        assert validate_course({"title": "Renamed"}, partial=True) == {"title": "Renamed"}

    def test_partial_update_still_rejects_bad_values(self):
        with pytest.raises(ValidationError) as excinfo:
            validate_course({"capacity": -5}, partial=True)
        assert list(excinfo.value.fields) == ["capacity"]

    def test_full_validation_requires_every_field(self):
        with pytest.raises(ValidationError) as excinfo:
            validate_course({})
        assert {"code", "title", "description", "category", "instructor",
                "difficulty", "duration_weeks", "capacity"} <= set(excinfo.value.fields)
