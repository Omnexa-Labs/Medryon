"""Frozen orders and laboratory schema."""

from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


EXISTING = {
    "fos_membership": ("id", "facility_id"),
    "fos_visit": ("id", "patient_id", "facility_id"),
    "fos_encounter": ("id", "patient_id", "facility_id"),
}
for name, columns in EXISTING.items():
    Table(
        name,
        Base.metadata,
        *(Column(c, String(64), primary_key=c == "id") for c in columns),
        UniqueConstraint(*columns),
    )

MEMBER = ["fos_membership.id", "fos_membership.facility_id"]
VISIT = ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"]
ORDER = ["fos_order.id", "fos_order.patient_id", "fos_order.facility_id"]
SPECIMEN = ["fos_specimen.id", "fos_specimen.order_id", "fos_specimen.facility_id"]


class Columns:
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)


class OrderRow(Columns, Base):
    __tablename__ = "fos_order"
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    test_name: Mapped[str] = mapped_column(Text, nullable=False)
    priority: Mapped[str] = mapped_column(String(16), nullable=False)
    clinical_note: Mapped[str] = mapped_column(Text, nullable=False)
    specimen_type: Mapped[str] = mapped_column(Text, nullable=False)
    performing_service: Mapped[str] = mapped_column(String(64), nullable=False)
    requester_id: Mapped[str] = mapped_column(String(64), nullable=False)
    requester_service: Mapped[str] = mapped_column(String(64), nullable=False)
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    encounter_id: Mapped[str | None] = mapped_column(String(64))
    code_system: Mapped[str | None] = mapped_column(Text)
    code: Mapped[str | None] = mapped_column(Text)
    code_version: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str | None] = mapped_column(String(64))
    ended_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        UniqueConstraint("id", "patient_id", "facility_id"),
        ForeignKeyConstraint(["visit_id", "patient_id", "facility_id"], VISIT),
        ForeignKeyConstraint(["requester_id", "facility_id"], MEMBER),
        ForeignKeyConstraint(["owner_id", "facility_id"], MEMBER),
        ForeignKeyConstraint(
            ["encounter_id", "patient_id", "facility_id"],
            ["fos_encounter.id", "fos_encounter.patient_id", "fos_encounter.facility_id"],
        ),
        CheckConstraint("category IN ('laboratory')"),
        CheckConstraint("priority IN ('routine', 'urgent', 'stat')"),
        CheckConstraint(
            "status IN ('requested', 'collected', 'in_progress', 'reported', 'cancelled')"
        ),
        CheckConstraint("(status = 'cancelled') = (ended_at IS NOT NULL)"),
        CheckConstraint(
            "(code_system IS NULL AND code IS NULL AND code_version IS NULL) OR (code_system IS NOT NULL AND code IS NOT NULL AND code_version IS NOT NULL)"
        ),
        Index("ix_fos_order_visit", "facility_id", "visit_id", "id"),
        Index("ix_fos_order_owner", "facility_id", "owner_id", "status"),
        Index(
            "ix_fos_order_worklist",
            "facility_id",
            "performing_service",
            "status",
            "requested_at",
            "id",
        ),
    )


class SpecimenRow(Columns, Base):
    __tablename__ = "fos_specimen"
    order_id: Mapped[str] = mapped_column(String(64), nullable=False)
    specimen_type: Mapped[str] = mapped_column(Text, nullable=False)
    accession: Mapped[str] = mapped_column(String(32), nullable=False)
    collected_by: Mapped[str] = mapped_column(String(64), nullable=False)
    collected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    received_by: Mapped[str | None] = mapped_column(String(64))
    received_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejected_by: Mapped[str | None] = mapped_column(String(64))
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejected_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        UniqueConstraint("id", "order_id", "facility_id"),
        ForeignKeyConstraint(["order_id", "patient_id", "facility_id"], ORDER),
        ForeignKeyConstraint(["collected_by", "facility_id"], MEMBER),
        UniqueConstraint("facility_id", "accession"),
        CheckConstraint("status IN ('collected', 'received', 'rejected')"),
        CheckConstraint("(status = 'rejected') = (rejected_at IS NOT NULL)"),
        Index("ix_fos_specimen_order", "facility_id", "order_id", "id"),
        # One usable specimen per order; a rejected one is replaced by recollection.
        Index(
            "uq_fos_specimen_usable",
            "order_id",
            unique=True,
            postgresql_where=text("status != 'rejected'"),
            sqlite_where=text("status != 'rejected'"),
        ),
    )


class LabReportRow(Columns, Base):
    __tablename__ = "fos_lab_report"
    order_id: Mapped[str] = mapped_column(String(64), nullable=False)
    specimen_id: Mapped[str] = mapped_column(String(64), nullable=False)
    values: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False)
    entered_by: Mapped[str] = mapped_column(String(64), nullable=False)
    entered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    amendment_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(["order_id", "patient_id", "facility_id"], ORDER),
        ForeignKeyConstraint(["specimen_id", "order_id", "facility_id"], SPECIMEN),
        ForeignKeyConstraint(["entered_by", "facility_id"], MEMBER),
        CheckConstraint("status IN ('preliminary', 'verified')"),
        Index("ix_fos_lab_report_order", "facility_id", "order_id", "id"),
        # One working entry per order at a time.
        Index(
            "uq_fos_lab_report_open",
            "order_id",
            unique=True,
            postgresql_where=text("status = 'preliminary'"),
            sqlite_where=text("status = 'preliminary'"),
        ),
    )


class LabResultRow(Columns, Base):
    __tablename__ = "fos_lab_result"
    order_id: Mapped[str] = mapped_column(String(64), nullable=False)
    specimen_id: Mapped[str] = mapped_column(String(64), nullable=False)
    report_id: Mapped[str] = mapped_column(String(64), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    values: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False)
    critical: Mapped[bool] = mapped_column(Boolean, nullable=False)
    entered_by: Mapped[str] = mapped_column(String(64), nullable=False)
    verified_by: Mapped[str] = mapped_column(String(64), nullable=False)
    verifier_name: Mapped[str] = mapped_column(Text, nullable=False)
    self_verified: Mapped[bool] = mapped_column(Boolean, nullable=False)
    amendment_reason: Mapped[str] = mapped_column(Text, nullable=False)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    __table_args__ = (
        CheckConstraint("version = 1"),
        UniqueConstraint("id", "patient_id", "facility_id"),
        ForeignKeyConstraint(["order_id", "patient_id", "facility_id"], ORDER),
        ForeignKeyConstraint(["specimen_id", "order_id", "facility_id"], SPECIMEN),
        ForeignKeyConstraint(["verified_by", "facility_id"], MEMBER),
        UniqueConstraint("order_id", "revision"),
        UniqueConstraint("report_id"),
        CheckConstraint(
            "(revision = 1 AND status = 'final' AND amendment_reason = '') OR (revision > 1 AND status = 'amended' AND length(amendment_reason) > 0)"
        ),
        Index("ix_fos_lab_result_visit", "facility_id", "visit_id", "id"),
    )


class ResultReviewRow(Columns, Base):
    __tablename__ = "fos_result_review"
    order_id: Mapped[str] = mapped_column(String(64), nullable=False)
    result_id: Mapped[str] = mapped_column(String(64), nullable=False)
    result_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    critical: Mapped[bool] = mapped_column(Boolean, nullable=False)
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    acknowledged_by: Mapped[str | None] = mapped_column(String(64))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by: Mapped[str | None] = mapped_column(String(64))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[str] = mapped_column(String(16), nullable=False)
    resolution: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["result_id", "patient_id", "facility_id"],
            ["fos_lab_result.id", "fos_lab_result.patient_id", "fos_lab_result.facility_id"],
        ),
        ForeignKeyConstraint(["owner_id", "facility_id"], MEMBER),
        # Each verified version carries exactly one obligation.
        UniqueConstraint("result_id"),
        CheckConstraint("status IN ('open', 'acknowledged', 'resolved', 'superseded')"),
        CheckConstraint("outcome IN ('', 'action_taken', 'no_action')"),
        CheckConstraint(
            "status != 'resolved' OR (resolved_at IS NOT NULL AND outcome != '' AND length(resolution) > 0)"
        ),
        Index("ix_fos_result_review_owner", "facility_id", "owner_id", "status", "id"),
        Index("ix_fos_result_review_due", "facility_id", "service", "status", "created_at"),
    )
