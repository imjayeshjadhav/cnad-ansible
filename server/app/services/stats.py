"""Dashboard statistics. Aggregation is done in Python where it keeps SQL portable
between SQLite (local) and MariaDB (AWS).

Every function takes an optional database session, so the admin dashboard can run these
heavy read queries against the read replica (see replica.read_session) while writes and
the user-facing reads stay on the primary.
"""
from datetime import timedelta

from sqlalchemy import func

from ..models import Course, Enrollment, Student, db, utcnow
from .enrollment import enrollment_counts


def daily_series(days: int = 30, s=None) -> list[dict]:
    s = s or db.session
    today = utcnow().date()
    start = today - timedelta(days=days - 1)
    dates = s.query(Enrollment.enrollment_date).filter(Enrollment.enrollment_date >= start).all()
    buckets = {start + timedelta(days=i): 0 for i in range(days)}
    for (stamp,) in dates:
        day = stamp.date()
        if day in buckets:
            buckets[day] += 1
    return [{"date": d.isoformat(), "count": n} for d, n in buckets.items()]


def by_category(s=None) -> list[dict]:
    s = s or db.session
    rows = (
        s.query(Course.category, func.count(Enrollment.enrollment_id))
        .outerjoin(Enrollment, Enrollment.course_id == Course.course_id)
        .group_by(Course.category)
        .all()
    )
    return sorted(
        ({"category": c, "count": n} for c, n in rows), key=lambda r: r["count"], reverse=True
    )


def course_fill(s=None) -> list[dict]:
    s = s or db.session
    counts = enrollment_counts(s)
    rows = []
    for course in s.query(Course).all():
        enrolled = counts.get(course.course_id, 0)
        rows.append({
            **course.summary(),
            "capacity": course.capacity,
            "enrolled": enrolled,
            "fill_rate": round(enrolled / course.capacity, 3) if course.capacity else 0,
        })
    return sorted(rows, key=lambda r: r["fill_rate"], reverse=True)


def overview(s=None) -> dict:
    s = s or db.session
    fill = course_fill(s)
    series = daily_series(30, s)
    last_7 = sum(d["count"] for d in series[-7:])
    prev_7 = sum(d["count"] for d in series[-14:-7])
    recent = s.query(Enrollment).order_by(Enrollment.enrollment_date.desc()).limit(8).all()
    return {
        "totals": {
            "students": s.query(Student).count(),
            "courses": len(fill),
            "enrollments": s.query(Enrollment).count(),
            "avg_fill_rate": round(sum(r["fill_rate"] for r in fill) / len(fill), 3) if fill else 0,
            "last_7_days": last_7,
            "prev_7_days": prev_7,
        },
        "daily": series,
        "by_category": by_category(s),
        "course_fill": fill,
        "recent": [e.to_dict() for e in recent],
    }
