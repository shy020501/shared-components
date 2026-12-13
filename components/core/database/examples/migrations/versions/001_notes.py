"""Create the host's example table."""

import sqlalchemy as sa
from alembic import op

revision = "001_notes"
down_revision = None


def upgrade() -> None:
    op.create_table(
        "notes",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("title", sa.String(64), nullable=False, unique=True),
    )


def downgrade() -> None:
    op.drop_table("notes")
