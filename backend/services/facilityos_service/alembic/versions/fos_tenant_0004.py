"""Add patient identity control, arrival queue and triage; existing records are preserved."""

import importlib.util
import re
import unicodedata
from pathlib import Path

import sqlalchemy as sa
from alembic import context, op

revision = "fos_tenant_0004"
down_revision = "fos_tenant_0003"
branch_labels = None
depends_on = None


def name_key(display_name):
    # Frozen copy of the registration comparison key used when this revision shipped.
    value = unicodedata.normalize("NFKD", display_name).casefold()
    value = "".join(c for c in value if not unicodedata.combining(c))
    return " ".join(sorted(re.findall(r"[^\W_]+", value)))


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    for column in (
        sa.Column("sex", sa.String(16), nullable=False, server_default="unknown"),
        sa.Column("name_key", sa.Text(), nullable=False, server_default=""),
        sa.Column("record_status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("duplicate_of", sa.String(64)),
    ):
        op.add_column("fos_patient", column)
    for column in (
        sa.Column("arrival_mode", sa.String(16), nullable=False, server_default="walk_in"),
        sa.Column("acuity", sa.String(16)),
        sa.Column("queue_priority", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("triaged_at", sa.DateTime(timezone=True)),
    ):
        op.add_column("fos_visit", column)
    bind = op.get_bind()
    # Existing patients become searchable and comparable; no duplicate is decided here.
    for id, display_name in bind.execute(sa.text("SELECT id, display_name FROM fos_patient")):
        bind.execute(
            sa.text("UPDATE fos_patient SET name_key=:key WHERE id=:id"),
            {"key": name_key(display_name), "id": id},
        )
    op.create_index("ix_fos_patient_name_key", "fos_patient", ["facility_id", "name_key"])
    op.create_foreign_key(
        "fk_fos_patient_duplicate_of",
        "fos_patient",
        "fos_patient",
        ["duplicate_of", "facility_id"],
        ["id", "facility_id"],
    )
    op.create_check_constraint(
        "ck_fos_patient_record_status",
        "fos_patient",
        "(record_status = 'active' AND duplicate_of IS NULL) OR (record_status = 'duplicate' AND duplicate_of IS NOT NULL AND duplicate_of != id)",
    )
    op.create_index(
        "ix_fos_visit_queue",
        "fos_visit",
        ["facility_id", "status", "queue_priority", "registered_at", "id"],
    )
    spec = importlib.util.spec_from_file_location(
        "fos_frontdoor_v4", Path(__file__).parents[1] / "schema_frontdoor_v4.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    for table in module.Base.metadata.sorted_tables:
        if table.name not in module.EXISTING:
            table.create(bind, checkfirst=False)
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_triage FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()"
        )
        op.execute(
            "CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_triage FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()"
        )


def downgrade():
    raise RuntimeError("Identity and triage evidence cannot be removed by an automatic downgrade")
