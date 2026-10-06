"""Add second-level escalation, service leads and in-app notifications."""

import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic import context, op

revision = "fos_tenant_0008"
down_revision = "fos_tenant_0007"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    # No lead or time is configured by the upgrade; nothing is raised until both are set.
    op.add_column("fos_service", sa.Column("escalation_lead_id", sa.String(64)))
    op.add_column("fos_service", sa.Column("escalation_after_minutes", sa.Integer()))
    op.add_column(
        "fos_escalation", sa.Column("level", sa.Integer(), nullable=False, server_default="1")
    )
    op.add_column("fos_escalation", sa.Column("escalated_at", sa.DateTime(timezone=True)))
    op.add_column("fos_escalation", sa.Column("escalated_to", sa.String(64)))
    op.create_check_constraint(
        "ck_fos_escalation_level",
        "fos_escalation",
        "level IN (1, 2) AND (level = 2) = (escalated_at IS NOT NULL)",
    )
    spec = importlib.util.spec_from_file_location(
        "fos_notifications_v8", Path(__file__).parents[1] / "schema_notifications_v8.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)


def downgrade():
    raise RuntimeError("Escalation evidence cannot be removed by an automatic downgrade")
