"""Count link-code confirmation attempts per account."""

import importlib.util
from pathlib import Path

from alembic import context, op

revision = "fos_control_0002"
down_revision = "fos_control_0001"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store", "control") != "control":
        raise RuntimeError("Control migration cannot run on a clinical tenant database")
    spec = importlib.util.spec_from_file_location(
        "fos_control_v2", Path(__file__).parents[1] / "schema_control_v2.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.ControlBase.metadata.create_all(op.get_bind(), checkfirst=False)


def downgrade():
    op.drop_table("fos_link_attempt")
