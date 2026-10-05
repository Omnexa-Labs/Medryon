"""Add local facility/workforce administration without rewriting clinical evidence."""

import importlib.util
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5
from alembic import context, op
import sqlalchemy as sa

revision = "fos_tenant_0002"
down_revision = "fos_tenant_0001"
branch_labels = None
depends_on = None


def upgrade():
    if context.get_x_argument(as_dictionary=True).get("store") != "tenant":
        raise RuntimeError(
            "Tenant migration requires explicit store=tenant and authority selection"
        )
    for column in (
        sa.Column("display_name", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(32), nullable=False, server_default="active"),
        sa.Column("invitation_expires_at", sa.DateTime(timezone=True)),
        sa.Column("invited_by", sa.String(64)),
        sa.Column("accepted_at", sa.DateTime(timezone=True)),
        sa.Column("duty_until", sa.DateTime(timezone=True)),
        sa.Column("credential_status", sa.String(32), nullable=False, server_default="legacy"),
        sa.Column("credential_sequence", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("credential_actions", sa.JSON(), nullable=False, server_default="[]"),
        sa.Column("status_reason", sa.Text(), nullable=False, server_default=""),
    ):
        op.add_column("fos_membership", column)
    op.execute("UPDATE fos_membership SET status='suspended', on_duty=false WHERE active=false")
    op.create_index("ix_fos_membership_subject", "fos_membership", ["subject", "facility_id"])
    op.create_index("ix_fos_membership_facility", "fos_membership", ["facility_id", "id"])
    op.create_index(
        "ix_fos_duty_expiry",
        "fos_membership",
        ["duty_until", "id"],
        postgresql_where=sa.text("active AND on_duty AND duty_until IS NOT NULL"),
    )
    op.create_index(
        "ix_fos_credential_expiry",
        "fos_membership",
        ["eligible_until", "id"],
        postgresql_where=sa.text("active AND on_duty AND role IN ('clinician', 'nurse')"),
    )
    spec = importlib.util.spec_from_file_location(
        "fos_admin_v2", Path(__file__).parents[1] / "schema_administration_v2.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    bind = op.get_bind()
    for table in module.Base.metadata.sorted_tables:
        if table.name != "fos_membership":
            table.create(bind, checkfirst=False)
    # Preserve existing authority/membership identities and service codes. The
    # administration UI asks the operator to complete these imported details.
    facilities = (
        bind.execute(
            sa.text(
                "SELECT DISTINCT facility_id FROM fos_membership UNION SELECT DISTINCT facility_id FROM fos_patient"
            )
        )
        .scalars()
        .all()
    )
    for id in facilities:
        bind.execute(
            module.FacilityRow.__table__.insert().values(
                id=id,
                facility_id=id,
                version=1,
                display_name="Imported facility",
                organization_name="Needs configuration",
                country="ZZ",
                timezone="UTC",
                registration_reference="Needs operator review",
            )
        )
        unit_id = str(uuid5(NAMESPACE_URL, "facilityos/import/unit/" + id))
        bind.execute(
            module.UnitRow.__table__.insert().values(
                id=unit_id,
                facility_id=id,
                version=1,
                code="general",
                display_name="General unit",
                active=True,
            )
        )
        codes = (
            bind.execute(
                sa.text(
                    "SELECT service FROM fos_membership WHERE facility_id=:id UNION SELECT service FROM fos_visit WHERE facility_id=:id"
                ),
                {"id": id},
            )
            .scalars()
            .all()
        )
        for code in codes:
            bind.execute(
                module.ServiceRow.__table__.insert().values(
                    id=str(uuid5(NAMESPACE_URL, "facilityos/import/service/" + id + "/" + code)),
                    facility_id=id,
                    version=1,
                    code=code,
                    display_name=code,
                    unit_id=unit_id,
                    active=True,
                )
            )
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON fos_credential_review FOR EACH ROW EXECUTE FUNCTION fos_reject_mutation()"
        )
        op.execute(
            "CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON fos_credential_review FOR EACH STATEMENT EXECUTE FUNCTION fos_reject_mutation()"
        )


def downgrade():
    raise RuntimeError("Workforce review evidence cannot be removed by an automatic downgrade")
