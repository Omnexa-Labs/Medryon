"""Add clinic sessions, appointments, routing history and service capacity settings."""

import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic import context, op

revision = "fos_tenant_0007"
down_revision = "fos_tenant_0006"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    # No capacity is set by the upgrade; services stay unlimited until configured.
    op.add_column("fos_service", sa.Column("queue_capacity", sa.Integer()))
    op.add_column("fos_service", sa.Column("clinician_capacity", sa.Integer()))
    op.add_column(
        "fos_visit", sa.Column("capacity_override", sa.Text(), nullable=False, server_default="")
    )
    spec = importlib.util.spec_from_file_location(
        "fos_scheduling_v7", Path(__file__).parents[1] / "schema_scheduling_v7.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_visit_route FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()"
        )
        op.execute(
            "CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_visit_route FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()"
        )


def downgrade():
    raise RuntimeError("Appointment and routing evidence cannot be removed automatically")
