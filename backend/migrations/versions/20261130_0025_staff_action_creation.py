"""Let the Owner explicitly grant Staff permission to add actions.

Existing accounts default to denied; lead and action assignments stay unchanged.
"""
import sqlalchemy as sa
from alembic import op

revision = "20261130_0025"
down_revision = "20261127_0024"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("can_create_follow_ups", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    with op.batch_alter_table("users") as batch:
        batch.drop_column("can_create_follow_ups")
