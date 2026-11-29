#!/usr/bin/env python3
"""Daily enrollment report — runs on the worker node (systemd timer) or in Docker.

Writes one CSV per day to REPORT_DIR:
    enrollment-summary-YYYY-MM-DD.csv   one row per course

and deletes reports older than REPORT_RETENTION_DAYS. Connects with the
read-only reporting account, so it can never change application data.

Environment:
    DATABASE_URL            e.g. mysql+pymysql://learnhub_report:***@10.0.2.11:3306/learnhub_db
    REPORT_DIR              default ./reports
    REPORT_RETENTION_DAYS   default 30
    LOG_DIR                 optional; logs to stdout as well
"""
from __future__ import annotations

import csv
import logging
import os
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError

log = logging.getLogger("learnhub.report")

SUMMARY_SQL = text(
    """
    SELECT c.code,
           c.title,
           c.category,
           c.instructor,
           c.capacity,
           COUNT(e.enrollment_id)                                        AS enrolled,
           SUM(CASE WHEN e.enrollment_date >= :since THEN 1 ELSE 0 END)  AS new_last_24h,
           SUM(CASE WHEN e.status = 'completed' THEN 1 ELSE 0 END)       AS completed
      FROM courses c
      LEFT JOIN enrollments e ON e.course_id = c.course_id
     GROUP BY c.course_id, c.code, c.title, c.category, c.instructor, c.capacity
     ORDER BY c.code
    """
)

FIELDS = ["code", "title", "category", "instructor", "capacity", "enrolled",
          "seats_left", "fill_rate", "new_last_24h", "completed"]


def configure_logging() -> None:
    handlers: list[logging.Handler] = [logging.StreamHandler(sys.stdout)]
    log_dir = os.getenv("LOG_DIR")
    if log_dir:
        Path(log_dir).mkdir(parents=True, exist_ok=True)
        handlers.append(logging.FileHandler(Path(log_dir) / "report.log"))
    logging.basicConfig(level=logging.INFO, handlers=handlers,
                        format="%(asctime)s %(levelname)s %(name)s %(message)s")


def fetch_rows(database_url: str, now: datetime, retries: int = 5) -> list[dict]:
    engine = create_engine(database_url, pool_pre_ping=True)
    since = now - timedelta(hours=24)
    for attempt in range(1, retries + 1):
        try:
            with engine.connect() as conn:
                result = conn.execute(SUMMARY_SQL, {"since": since})
                return [dict(row._mapping) for row in result]
        except OperationalError as exc:
            log.warning("database not reachable (attempt %d/%d): %s", attempt, retries,
                        str(exc.orig).splitlines()[0] if exc.orig else exc)
            if attempt == retries:
                raise
            time.sleep(2 * attempt)
    return []


def build_report(rows: list[dict]) -> list[dict]:
    report = []
    for row in rows:
        capacity = int(row["capacity"] or 0)
        enrolled = int(row["enrolled"] or 0)
        report.append({
            "code": row["code"],
            "title": row["title"],
            "category": row["category"],
            "instructor": row["instructor"],
            "capacity": capacity,
            "enrolled": enrolled,
            "seats_left": max(capacity - enrolled, 0),
            "fill_rate": f"{enrolled / capacity:.3f}" if capacity else "0.000",
            "new_last_24h": int(row["new_last_24h"] or 0),
            "completed": int(row["completed"] or 0),
        })
    return report


def write_csv(report: list[dict], out_dir: Path, day: date) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"enrollment-summary-{day.isoformat()}.csv"
    tmp = path.with_suffix(".csv.tmp")
    with tmp.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(report)
    tmp.replace(path)  # atomic: readers never see a half-written file
    return path


def prune(out_dir: Path, keep_days: int, today: date) -> int:
    cutoff = today - timedelta(days=keep_days)
    removed = 0
    for path in out_dir.glob("enrollment-summary-*.csv"):
        try:
            stamp = date.fromisoformat(path.stem.removeprefix("enrollment-summary-"))
        except ValueError:
            continue
        if stamp < cutoff:
            path.unlink()
            removed += 1
    return removed


def main() -> int:
    configure_logging()
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        log.error("DATABASE_URL is not set")
        return 2
    out_dir = Path(os.getenv("REPORT_DIR", "reports"))
    keep_days = int(os.getenv("REPORT_RETENTION_DAYS", "30"))
    now = datetime.now(timezone.utc).replace(tzinfo=None)  # DB stores naive UTC

    try:
        rows = fetch_rows(database_url, now)
    except OperationalError:
        log.error("giving up: database unavailable")
        return 1

    report = build_report(rows)
    path = write_csv(report, out_dir, now.date())
    removed = prune(out_dir, keep_days, now.date())
    total = sum(r["enrolled"] for r in report)
    log.info("report written path=%s courses=%d enrollments=%d pruned=%d",
             path, len(report), total, removed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
