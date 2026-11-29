"""courses.updated_at: when a course was last changed

Adds the column in three steps so it also works on tables that already hold rows:
add it nullable, backfill it from created_at, then make it NOT NULL and indexed.
(Used later as a cache validator.)

Revision ID: 0002
Revises: 0001
Create Date: 2026-11-29 18:20:00
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("courses", schema=None) as batch_op:
        batch_op.add_column(sa.Column("updated_at", sa.DateTime(), nullable=True))

    op.execute("UPDATE courses SET updated_at = created_at")

    with op.batch_alter_table("courses", schema=None) as batch_op:
        batch_op.alter_column("updated_at", existing_type=sa.DateTime(), nullable=False)
        batch_op.create_index(batch_op.f("ix_courses_updated_at"), ["updated_at"], unique=False)


def downgrade():
    with op.batch_alter_table("courses", schema=None) as batch_op:
        batch_op.drop_index(batch_op.f("ix_courses_updated_at"))
        batch_op.drop_column("updated_at")
