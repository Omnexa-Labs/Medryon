"""Erasure fence of a clinical store (shared.erasure).

One row per MedApp account this clinical authority has been purged of, written by
the account purge in the same transaction as the de-identification of its
memberships and the end of its patient links. Nothing re-attaches the account here.
"""

import sqlalchemy as sa
from alembic import context, op

revision = "fos_tenant_0013"
down_revision = "fos_tenant_0012"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    op.create_table(
        "erasure_fences",
        sa.Column("subject_id", sa.String(length=64), primary_key=True),
        sa.Column("request_id", sa.String(length=64), nullable=True),
        sa.Column("fenced_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    raise RuntimeError("Erasure fences cannot be removed by an automatic downgrade")
