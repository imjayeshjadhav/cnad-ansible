from datetime import datetime, timezone

from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()

DIFFICULTIES = ("Beginner", "Intermediate", "Advanced")
STATUSES = ("active", "completed")


def utcnow() -> datetime:
    """Naive UTC timestamp (MariaDB DATETIME has no timezone)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Course(db.Model):
    __tablename__ = "courses"

    course_id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(12), nullable=False, unique=True)
    title = db.Column(db.String(150), nullable=False)
    description = db.Column(db.Text, nullable=False)
    category = db.Column(db.String(60), nullable=False, index=True)
    instructor = db.Column(db.String(100), nullable=False)
    difficulty = db.Column(db.String(20), nullable=False, default="Beginner")
    duration_weeks = db.Column(db.Integer, nullable=False, default=8)
    capacity = db.Column(db.Integer, nullable=False, default=60)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow, index=True)

    enrollments = db.relationship(
        "Enrollment", back_populates="course", cascade="all, delete-orphan"
    )

    def to_dict(self, enrolled: int | None = None) -> dict:
        count = len(self.enrollments) if enrolled is None else enrolled
        return {
            "course_id": self.course_id,
            "code": self.code,
            "title": self.title,
            "description": self.description,
            "category": self.category,
            "instructor": self.instructor,
            "difficulty": self.difficulty,
            "duration_weeks": self.duration_weeks,
            "capacity": self.capacity,
            "enrolled": count,
            "seats_left": max(self.capacity - count, 0),
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }

    def summary(self) -> dict:
        return {
            "course_id": self.course_id,
            "code": self.code,
            "title": self.title,
            "category": self.category,
            "instructor": self.instructor,
            "difficulty": self.difficulty,
            "duration_weeks": self.duration_weeks,
        }


class Student(db.Model):
    __tablename__ = "students"

    student_id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(150), nullable=False, unique=True, index=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    enrollments = db.relationship(
        "Enrollment", back_populates="student", cascade="all, delete-orphan"
    )

    def to_dict(self) -> dict:
        return {
            "student_id": self.student_id,
            "name": self.name,
            "email": self.email,
            "created_at": self.created_at.isoformat(),
        }


class Enrollment(db.Model):
    __tablename__ = "enrollments"
    __table_args__ = (
        db.UniqueConstraint("student_id", "course_id", name="uq_student_course"),
    )

    enrollment_id = db.Column(db.Integer, primary_key=True)
    student_id = db.Column(
        db.Integer, db.ForeignKey("students.student_id", ondelete="CASCADE"), nullable=False
    )
    course_id = db.Column(
        db.Integer, db.ForeignKey("courses.course_id", ondelete="CASCADE"), nullable=False, index=True
    )
    enrollment_date = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)
    status = db.Column(db.String(20), nullable=False, default="active")

    student = db.relationship("Student", back_populates="enrollments")
    course = db.relationship("Course", back_populates="enrollments")

    def to_dict(self) -> dict:
        return {
            "enrollment_id": self.enrollment_id,
            "enrollment_date": self.enrollment_date.isoformat(),
            "status": self.status,
            "student": {"student_id": self.student.student_id, "name": self.student.name,
                        "email": self.student.email},
            "course": self.course.summary(),
        }
