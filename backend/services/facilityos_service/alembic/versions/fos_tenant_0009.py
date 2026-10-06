"""Add orders, specimens, laboratory reports, immutable results and result reviews."""

import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic import context, op

revision = "fos_tenant_0009"
down_revision = "fos_tenant_0008"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    # No result waiting time is configured by the upgrade.
    op.add_column("fos_service", sa.Column("result_limit_minutes", sa.Integer()))
    spec = importlib.util.spec_from_file_location(
        "fos_orders_v9", Path(__file__).parents[1] / "schema_orders_v9.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_lab_result FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()"
        )
        op.execute(
            "CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_lab_result FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()"
        )


def downgrade():
    raise RuntimeError("Order and result evidence cannot be removed by an automatic downgrade")
