"""Add the worker heartbeat; no clinical record changes."""

import importlib.util
from pathlib import Path

from alembic import context, op

revision = "fos_tenant_0010"
down_revision = "fos_tenant_0009"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    spec = importlib.util.spec_from_file_location(
        "fos_operations_v10", Path(__file__).parents[1] / "schema_operations_v10.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.Base.metadata.create_all(op.get_bind(), checkfirst=False)


def downgrade():
    op.drop_table("fos_heartbeat")
