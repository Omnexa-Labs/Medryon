"""Clinical kernel, receipts and stable outbox envelopes."""
import importlib.util
from pathlib import Path

from alembic import context, op

revision = "fos_tenant_0001"
down_revision = None
branch_labels = ("tenant",)
depends_on = None


def snapshot():
    spec = importlib.util.spec_from_file_location("fos_tenant_v1", Path(__file__).parents[1] / "schema_tenant_v1.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.Base.metadata


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError("Tenant migration requires explicit store=tenant and authority selection")
    bind = op.get_bind()
    snapshot().create_all(bind, checkfirst=False)
    if bind.dialect.name == "postgresql":
        op.execute("""CREATE FUNCTION fos_reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
                      BEGIN RAISE EXCEPTION 'immutable facility clinical evidence'; END; $$""")
        for table in ("fos_signed_note", "fos_observation", "fos_audit", "fos_receipt"):
            op.execute(f"CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON {table} "
                       "FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()")
            op.execute(f"CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON {table} "
                       "FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()")


def downgrade():
    raise RuntimeError("Signed clinical evidence cannot be removed by an automatic downgrade")
