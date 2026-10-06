"""Frozen front-door schema: patient identifiers, duplicate reviews and triage evidence."""

from datetime import datetime

from sqlalchemy import (
    JSON,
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
    "fos_patient": ("id", "facility_id"),
    "fos_visit": ("id", "patient_id", "facility_id"),
}
for name, columns in EXISTING.items():
    Table(
        name,
        Base.metadata,
        *(Column(c, String(64), primary_key=c == "id") for c in columns),
        UniqueConstraint(*columns),
    )

PATIENT = ["fos_patient.id", "fos_patient.facility_id"]
MEMBER = ["fos_membership.id", "fos_membership.facility_id"]


class PatientIdentifierRow(Base):
    __tablename__ = "fos_patient_identifier"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    system: Mapped[str] = mapped_column(String(32), nullable=False)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    normalized: Mapped[str] = mapped_column(String(128), nullable=False)
    recorded_by: Mapped[str] = mapped_column(String(64), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    retired_by: Mapped[str | None] = mapped_column(String(64))
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retired_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(["patient_id", "facility_id"], PATIENT),
        ForeignKeyConstraint(["recorded_by", "facility_id"], MEMBER),
        ForeignKeyConstraint(["retired_by", "facility_id"], MEMBER),
        CheckConstraint("system IN ('national_id', 'health_insurance', 'external_mrn', 'phone')"),
        CheckConstraint(
            "(status = 'active' AND retired_by IS NULL AND retired_at IS NULL AND retired_reason = '') OR (status = 'retired' AND retired_by IS NOT NULL AND retired_at IS NOT NULL AND length(retired_reason) > 0)"
        ),
        Index("ix_fos_identifier_patient", "facility_id", "patient_id", "id"),
        Index("ix_fos_identifier_match", "facility_id", "system", "normalized"),
        Index(
            "uq_fos_identifier_active",
            "patient_id",
            "system",
            "normalized",
            unique=True,
            postgresql_where=text("status = 'active'"),
            sqlite_where=text("status = 'active'"),
        ),
    )


class IdentityReviewRow(Base):
    __tablename__ = "fos_identity_review"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    candidate_id: Mapped[str] = mapped_column(String(64), nullable=False)
    reasons: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    opened_by: Mapped[str] = mapped_column(String(64), nullable=False)
    opened_reason: Mapped[str] = mapped_column(Text, nullable=False)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    surviving_id: Mapped[str | None] = mapped_column(String(64))
    history: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(["patient_id", "facility_id"], PATIENT),
        ForeignKeyConstraint(["candidate_id", "facility_id"], PATIENT),
        ForeignKeyConstraint(["opened_by", "facility_id"], MEMBER),
        CheckConstraint("patient_id != candidate_id"),
        CheckConstraint("status IN ('open', 'distinct', 'duplicate')"),
        CheckConstraint(
            "(status = 'duplicate') = (surviving_id IS NOT NULL) AND (surviving_id IS NULL OR surviving_id IN (patient_id, candidate_id))"
        ),
        UniqueConstraint("patient_id", "candidate_id"),
        Index("ix_fos_identity_review_queue", "facility_id", "status", "id"),
        Index("ix_fos_identity_review_candidate", "facility_id", "candidate_id"),
    )


class TriageRow(Base):
    __tablename__ = "fos_triage"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    chief_complaint: Mapped[str] = mapped_column(Text, nullable=False)
    duration: Mapped[str] = mapped_column(Text, nullable=False)
    acuity: Mapped[str] = mapped_column(String(16), nullable=False)
    acuity_reason: Mapped[str] = mapped_column(Text, nullable=False)
    consciousness: Mapped[str] = mapped_column(String(16), nullable=False)
    pain_score: Mapped[int | None] = mapped_column(Integer)
    red_flags: Mapped[str] = mapped_column(Text, nullable=False)
    population_note: Mapped[str] = mapped_column(Text, nullable=False)
    performer_id: Mapped[str] = mapped_column(String(64), nullable=False)
    performer_role: Mapped[str] = mapped_column(String(32), nullable=False)
    performer_name: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    __table_args__ = (
        CheckConstraint("version = 1"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(["performer_id", "facility_id"], MEMBER),
        UniqueConstraint("visit_id", "revision"),
        CheckConstraint("revision > 0 AND (revision = 1 OR length(acuity_reason) > 0)"),
        CheckConstraint("performer_role IN ('nurse', 'clinician')"),
        CheckConstraint("acuity IN ('emergency', 'very_urgent', 'urgent', 'routine')"),
        CheckConstraint("consciousness IN ('alert', 'voice', 'pain', 'unresponsive')"),
        CheckConstraint("pain_score IS NULL OR pain_score BETWEEN 0 AND 10"),
        Index("ix_fos_triage_visit", "facility_id", "visit_id", "revision"),
    )
