def test_lists_every_course_sorted_by_code(client, seeded):
    response = client.get("/api/courses")
    assert response.status_code == 200
    codes = [c["code"] for c in response.get_json()]
    assert len(codes) == 12
    assert codes == sorted(codes)


def test_search_matches_title_code_and_instructor(client, seeded):
    by_title = client.get("/api/courses?q=ansible").get_json()
    by_code = client.get("/api/courses?q=cnd-401").get_json()
    by_instructor = client.get("/api/courses?q=Mehta").get_json()
    assert [c["code"] for c in by_title] == ["DEV-310"]
    assert [c["code"] for c in by_code] == ["CND-401"]
    assert {c["code"] for c in by_instructor} == {"AIM-330", "AIM-440"}


def test_filters_combine(client, seeded):
    rows = client.get("/api/courses?category=DevOps&difficulty=Advanced").get_json()
    assert [c["code"] for c in rows] == ["DEV-410"]


def test_search_with_no_match_returns_an_empty_list(client, seeded):
    response = client.get("/api/courses?q=underwater+basket+weaving")
    assert response.status_code == 200
    assert response.get_json() == []


def test_course_detail_includes_seat_counts(client, seeded):
    course = client.get("/api/courses/1").get_json()
    assert course["code"] == "CND-401"
    assert course["enrolled"] + course["seats_left"] == course["capacity"]


def test_unknown_course_is_a_json_404(client, seeded):
    response = client.get("/api/courses/9999")
    assert response.status_code == 404
    assert response.get_json() == {"error": "Course not found."}


def test_meta_lists_filters_and_platform_stats(client, seeded):
    meta = client.get("/api/meta").get_json()
    assert meta["difficulties"] == ["Beginner", "Intermediate", "Advanced"]
    assert "DevOps" in meta["categories"]
    assert meta["stats"] == {"courses": 12, "students": 70, "enrollments": 300, "instructors": 9}
