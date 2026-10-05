"""Add structured chart evidence; existing clinical data and privileges are preserved."""

import importlib.util
from pathlib import Path
from alembic import context, op

revision = "fos_tenant_0003"
down_revision = "fos_tenant_0002"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    op.create_unique_constraint(
        "uq_fos_encounter_patient_context", "fos_encounter", ["id", "patient_id", "facility_id"]
    )
    spec = importlib.util.spec_from_file_location(
        "fos_chart_v3", Path(__file__).parents[1] / "schema_chart_v3.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name in {"fos_membership", "fos_visit", "fos_encounter"}:
            continue
        table.create(bind, checkfirst=False)
        if bind.dialect.name == "postgresql":
            op.execute(
                f"CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON {table.name} FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()"
            )
            op.execute(
                f"CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON {table.name} FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()"
            )


def downgrade():
    raise RuntimeError("Structured chart evidence cannot be removed by an automatic downgrade")
