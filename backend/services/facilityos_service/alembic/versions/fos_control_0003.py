"""Erasure fence of the control store (shared.erasure).

One row per MedApp account FacilityOS has purged, written by the account purge in
the same transaction as the deletion of its context grants, facility contexts and
link attempts. An old access token of the account gets no facility context again.
"""

import sqlalchemy as sa
from alembic import context, op

revision = "fos_control_0003"
down_revision = "fos_control_0002"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store", "control") != "control":
        raise RuntimeError("Control migration cannot run on a clinical tenant database")
    op.create_table(
        "erasure_fences",
        sa.Column("subject_id", sa.String(length=64), primary_key=True),
        sa.Column("request_id", sa.String(length=64), nullable=True),
        sa.Column("fenced_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    raise RuntimeError("Erasure fences cannot be removed by an automatic downgrade")
