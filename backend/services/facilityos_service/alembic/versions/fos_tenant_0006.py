"""Add MedAPP account links. Merged chart views need no schema change."""

import importlib.util
from pathlib import Path

from alembic import context, op

revision = "fos_tenant_0006"
down_revision = "fos_tenant_0005"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    spec = importlib.util.spec_from_file_location(
        "fos_links_v6", Path(__file__).parents[1] / "schema_links_v6.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)


def downgrade():
    raise RuntimeError("Account link evidence cannot be removed by an automatic downgrade")
