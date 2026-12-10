"""Add non-login assignee names and explicit delegation grants; keep legacy assignments."""
import sqlalchemy as sa
from alembic import op

revision = "20261209_0026"
down_revision = "20261130_0025"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("team_members",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("phone", sa.String(40), nullable=False),
        sa.Column("divisions", sa.JSON(), nullable=False),
        sa.Column("linked_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="RESTRICT"), unique=True),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.add_column("users", sa.Column("action_assignees", sa.JSON(), nullable=False, server_default="[]"))
    with op.batch_alter_table("follow_ups") as batch:
        batch.add_column(sa.Column("assignee_member_id", sa.String(36), nullable=True))
        batch.add_column(sa.Column("created_by_user_id", sa.String(36), nullable=True))
        batch.create_foreign_key("fk_follow_ups_member", "team_members", ["assignee_member_id"], ["id"], ondelete="RESTRICT")
        batch.create_foreign_key("fk_follow_ups_creator", "users", ["created_by_user_id"], ["id"], ondelete="RESTRICT")
        batch.create_index("ix_follow_ups_assignee_member_id", ["assignee_member_id"])
        batch.create_index("ix_follow_ups_created_by_user_id", ["created_by_user_id"])
        batch.create_check_constraint("ck_follow_ups_one_assignee", "assignee_user_id IS NULL OR assignee_member_id IS NULL")


def downgrade():
    with op.batch_alter_table("follow_ups") as batch:
        batch.drop_constraint("ck_follow_ups_one_assignee", type_="check")
        batch.drop_index("ix_follow_ups_created_by_user_id")
        batch.drop_index("ix_follow_ups_assignee_member_id")
        batch.drop_constraint("fk_follow_ups_creator", type_="foreignkey")
        batch.drop_constraint("fk_follow_ups_member", type_="foreignkey")
        batch.drop_column("created_by_user_id")
        batch.drop_column("assignee_member_id")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("action_assignees")
    op.drop_table("team_members")
