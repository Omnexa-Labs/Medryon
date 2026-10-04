"""Separate authority context/control store."""
import importlib.util
from pathlib import Path

from alembic import context, op

revision = "fos_control_0001"
down_revision = None
branch_labels = ("control",)
depends_on = None


def snapshot():
    spec = importlib.util.spec_from_file_location("fos_control_v1", Path(__file__).parents[1] / "schema_control_v1.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.ControlBase.metadata


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store", "control") != "control":
        raise RuntimeError("Control migration cannot run on a clinical tenant database")
    snapshot().create_all(op.get_bind(), checkfirst=False)


def downgrade():
    raise RuntimeError("FacilityOS control rollback requires reviewed context/authority reconciliation")
