from app.services.stats import by_category, course_fill, daily_series, overview


def test_daily_series_covers_thirty_days_including_empty_ones(ctx):
    series = daily_series(30)
    assert len(series) == 30
    assert all(day["count"] == 0 for day in series)
    assert series[0]["date"] < series[-1]["date"]


def test_daily_series_buckets_by_day(make_course, make_student, enroll):
    course = make_course(capacity=10)
    enroll(make_student(), course, days_ago=0)
    enroll(make_student(), course, days_ago=0)
    enroll(make_student(), course, days_ago=3)
    enroll(make_student(), course, days_ago=45)  # outside the window
    counts = [d["count"] for d in daily_series(30)]
    assert counts[-1] == 2
    assert counts[-4] == 1
    assert sum(counts) == 3


def test_by_category_includes_categories_without_enrollments(make_course, make_student, enroll):
    popular = make_course(category="Cloud")
    make_course(category="Empty")
    enroll(make_student(), popular)
    rows = by_category()
    assert rows[0] == {"category": "Cloud", "count": 1}
    assert {"category": "Empty", "count": 0} in rows


def test_course_fill_sorts_by_demand(make_course, make_student, enroll):
    half = make_course(code="HAL-101", capacity=2)
    full = make_course(code="FUL-101", capacity=1)
    enroll(make_student(), half)
    enroll(make_student(), full)
    rows = course_fill()
    assert [r["code"] for r in rows] == ["FUL-101", "HAL-101"]
    assert rows[0]["fill_rate"] == 1.0
    assert rows[1]["fill_rate"] == 0.5


def test_overview_totals_and_trend(make_course, make_student, enroll):
    course = make_course(capacity=10)
    for days in (1, 2, 9):
        enroll(make_student(), course, days_ago=days)
    data = overview()
    assert data["totals"]["students"] == 3
    assert data["totals"]["enrollments"] == 3
    assert data["totals"]["last_7_days"] == 2
    assert data["totals"]["prev_7_days"] == 1
    assert data["totals"]["avg_fill_rate"] == 0.3
    assert len(data["recent"]) == 3


def test_overview_with_an_empty_database(ctx):
    data = overview()
    assert data["totals"]["courses"] == 0
    assert data["totals"]["avg_fill_rate"] == 0
    assert data["recent"] == []
