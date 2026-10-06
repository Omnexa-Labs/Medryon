"""Add durable escalation, service waiting limits and history indexes; nothing is rewritten."""

import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic import context, op

revision = "fos_tenant_0005"
down_revision = "fos_tenant_0004"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    # No limit is configured by the upgrade; waiting escalation starts only after approval.
    op.add_column(
        "fos_service", sa.Column("waiting_limits", sa.JSON(), nullable=False, server_default="{}")
    )
    op.create_index(
        "ix_fos_visit_recent", "fos_visit", ["facility_id", "patient_id", "registered_at", "id"]
    )
    op.create_index(
        "ix_fos_task_due",
        "fos_task",
        ["due_at", "id"],
        postgresql_where=sa.text("status != 'completed' AND required"),
    )
    spec = importlib.util.spec_from_file_location(
        "fos_escalation_v5", Path(__file__).parents[1] / "schema_escalation_v5.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)


def downgrade():
    raise RuntimeError("Escalation evidence cannot be removed by an automatic downgrade")
