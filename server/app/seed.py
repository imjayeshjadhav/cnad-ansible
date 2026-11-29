"""Demo data so the catalogue and dashboards look real on first start.

Deterministic (fixed random seed) so every environment shows the same numbers.
"""
import random
from datetime import timedelta

from .models import Course, Enrollment, Student, db, utcnow

COURSES = [
    # code, title, category, instructor, difficulty, weeks, capacity, description
    ("CND-401", "Cloud Native Application Development", "Cloud Computing", "Dr. Anita Kulkarni",
     "Intermediate", 12, 60,
     "Design, package and operate applications built for the cloud: twelve-factor apps, "
     "stateless services, health probes, observability and automated delivery."),
    ("DEV-310", "Infrastructure as Code with Ansible", "DevOps", "Prof. Rahul Deshmukh",
     "Intermediate", 8, 45,
     "Automate server provisioning with inventories, playbooks, roles and vaults, and keep "
     "fleets of Linux machines consistent and repeatable."),
    ("DEV-320", "Containers and Kubernetes", "DevOps", "Prof. Sneha Patil", "Intermediate", 10, 50,
     "Build container images, compose multi-service applications and deploy them to "
     "Kubernetes with Deployments, Services and Ingress."),
    ("CLD-201", "AWS Cloud Foundations", "Cloud Computing", "Dr. Vikram Joshi", "Beginner", 6, 80,
     "The core AWS services — EC2, S3, VPC, IAM and RDS — with hands-on labs and the shared "
     "responsibility model."),
    ("DBS-210", "Database Management Systems", "Databases", "Dr. Meera Iyer", "Beginner", 12, 70,
     "Relational modelling, normalisation, SQL, transactions and indexing, taught with MariaDB."),
    ("AIM-330", "Machine Learning with Python", "Artificial Intelligence", "Dr. Arjun Mehta",
     "Intermediate", 14, 60,
     "Supervised and unsupervised learning with scikit-learn, model evaluation and putting "
     "models behind an API."),
    ("WEB-220", "Full-Stack Web Development", "Web Development", "Prof. Kavya Nair", "Beginner",
     10, 75,
     "Modern front-end development with React and TypeScript, routing, state and REST API "
     "integration."),
    ("SYS-200", "Linux System Administration", "Systems", "Prof. Sameer Kale", "Beginner", 8, 40,
     "Users and permissions, systemd services, networking, logs and shell scripting for "
     "production Linux servers."),
    ("DEV-410", "CI/CD Pipelines", "DevOps", "Prof. Rahul Deshmukh", "Advanced", 6, 25,
     "Automate testing, building and deployment with GitHub Actions: workflows, runners, "
     "secrets and environment protection."),
    ("SEC-240", "Cyber Security Fundamentals", "Security", "Dr. Pooja Shinde", "Beginner", 10, 60,
     "Threat modelling, applied cryptography, network security and secure coding practice."),
    ("SYS-420", "Distributed Systems", "Systems", "Dr. Vikram Joshi", "Advanced", 12, 30,
     "Consistency, replication, consensus and fault tolerance in large-scale systems."),
    ("AIM-440", "Deep Learning", "Artificial Intelligence", "Dr. Arjun Mehta", "Advanced", 14, 40,
     "Convolutional and recurrent networks and transformers with PyTorch, from fundamentals "
     "to GPU training."),
]

FIRST = ["Aarav", "Aditi", "Rohan", "Sanya", "Kabir", "Ishita", "Vivaan", "Ananya", "Arjun",
         "Meera", "Siddharth", "Riya", "Omkar", "Tanvi", "Yash", "Pooja", "Nikhil", "Sneha",
         "Harsh", "Kavya"]
LAST = ["Patil", "Joshi", "Kulkarni", "Deshpande", "Shah", "Iyer", "Nair", "Mehta", "Rao",
        "Gupta"]

# Popularity weights so the dashboard has a believable spread
WEIGHTS = {"CND-401": 9, "DEV-310": 7, "DEV-320": 7, "CLD-201": 8, "DBS-210": 5, "AIM-330": 8,
           "WEB-220": 6, "SYS-200": 4, "DEV-410": 4, "SEC-240": 3, "SYS-420": 2, "AIM-440": 5}


def seed_courses() -> int:
    if Course.query.first():
        return 0
    for code, title, cat, inst, diff, weeks, cap, desc in COURSES:
        db.session.add(Course(code=code, title=title, description=desc, category=cat,
                              instructor=inst, difficulty=diff, duration_weeks=weeks,
                              capacity=cap))
    db.session.commit()
    return len(COURSES)


def seed_enrollments(students: int = 70, target: int = 300) -> int:
    if Student.query.first():
        return 0
    rng = random.Random(42)
    now = utcnow()
    courses = Course.query.all()
    weights = [WEIGHTS.get(c.code, 3) for c in courses]

    people = []
    seen = set()
    while len(people) < students:
        first, last = rng.choice(FIRST), rng.choice(LAST)
        email = f"{first}.{last}@mitaoe.ac.in".lower()
        if email in seen:
            continue
        seen.add(email)
        joined = now - timedelta(days=rng.randint(10, 40))
        people.append(Student(name=f"{first} {last}", email=email, created_at=joined))
    db.session.add_all(people)
    db.session.flush()

    taken = {c.course_id: 0 for c in courses}
    pairs = set()
    created = 0
    attempts = 0
    while created < target and attempts < target * 20:
        attempts += 1
        student = rng.choice(people)
        course = rng.choices(courses, weights=weights)[0]
        key = (student.student_id, course.course_id)
        if key in pairs or taken[course.course_id] >= course.capacity:
            continue
        pairs.add(key)
        taken[course.course_id] += 1
        # More recent days get more enrollments, like a term filling up
        days_ago = int(abs(rng.triangular(0, 29, 0)))
        when = now - timedelta(days=days_ago, hours=rng.randint(0, 10), minutes=rng.randint(0, 59))
        status = "completed" if days_ago > 24 and rng.random() < 0.3 else "active"
        db.session.add(Enrollment(student_id=student.student_id, course_id=course.course_id,
                                  enrollment_date=when, status=status))
        created += 1
    db.session.commit()
    return created


def seed_all() -> dict:
    return {"courses": seed_courses(), "enrollments": seed_enrollments()}
