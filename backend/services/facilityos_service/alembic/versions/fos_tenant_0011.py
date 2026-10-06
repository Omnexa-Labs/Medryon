"""Add demographic correction history; patient rows are not rewritten."""

import importlib.util
from pathlib import Path

from alembic import context, op

revision = "fos_tenant_0011"
down_revision = "fos_tenant_0010"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    spec = importlib.util.spec_from_file_location(
        "fos_demographics_v11", Path(__file__).parents[1] / "schema_demographics_v11.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_demographic_change FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()"
        )
        op.execute(
            "CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_demographic_change FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()"
        )


def downgrade():
    raise RuntimeError("Correction history cannot be removed by an automatic downgrade")
