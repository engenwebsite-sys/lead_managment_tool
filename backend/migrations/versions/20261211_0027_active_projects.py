"""Add independent projects, explicit viewers and retained progress/change history."""
import sqlalchemy as sa
from alembic import op

revision = "20261211_0027"
down_revision = "20261209_0026"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("projects",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("reference", sa.String(20), nullable=False, unique=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("company", sa.String(120), nullable=False),
        sa.Column("division", sa.String(50), nullable=False),
        sa.Column("linked_lead_id", sa.String(36), sa.ForeignKey("leads.id", ondelete="RESTRICT")),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("expected_end_date", sa.Date()),
        sa.Column("actual_completion_date", sa.Date()),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("in_charge_key", sa.String(50), nullable=False),
        sa.Column("in_charge_name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(36), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True)),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.CheckConstraint("status IN ('Not started', 'Active', 'On hold', 'Completed', 'Cancelled')", name="ck_projects_status"),
        sa.CheckConstraint("expected_end_date IS NULL OR expected_end_date >= start_date", name="ck_projects_end_date"),
        sa.CheckConstraint("actual_completion_date IS NULL OR actual_completion_date >= start_date", name="ck_projects_completion_date"))
    op.create_index("ix_projects_division_status", "projects", ["division", "status"])
    op.create_index("ix_projects_linked_lead_id", "projects", ["linked_lead_id"])
    op.create_index("ix_projects_archived_at", "projects", ["archived_at"])
    op.create_table("project_viewers",
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projects.id", ondelete="RESTRICT"), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="RESTRICT"), primary_key=True))
    op.create_index("ix_project_viewers_user_id", "project_viewers", ["user_id"])
    op.create_table("project_updates",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("author", sa.String(120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False))
    op.create_index("ix_project_updates_project_id", "project_updates", ["project_id"])
    op.create_table("project_changes",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("project_id", sa.String(36), sa.ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("message", sa.String(200), nullable=False),
        sa.Column("actor", sa.String(120), nullable=False),
        sa.Column("changes", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_project_changes_project_id", "project_changes", ["project_id"])


def downgrade():
    # Empty installations remain reversible. Never silently drop business history.
    connection = op.get_bind()
    tables = ("project_changes", "project_updates", "project_viewers", "projects")
    if any(connection.scalar(sa.text(f"SELECT count(*) FROM {table}")) for table in tables):
        raise RuntimeError("Active Projects contains records; preserve/export project data before downgrading")
    for table in tables:
        op.drop_table(table)
