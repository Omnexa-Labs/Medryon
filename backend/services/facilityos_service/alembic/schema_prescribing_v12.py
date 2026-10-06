"""Frozen prescribing schema."""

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
PRESCRIPTION = [
    "fos_prescription.id",
    "fos_prescription.patient_id",
    "fos_prescription.facility_id",
]


class Columns:
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)


class PrescriptionRow(Columns, Base):
    __tablename__ = "fos_prescription"
    prescriber_id: Mapped[str] = mapped_column(String(64), nullable=False)
    items: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    valid_until: Mapped[str] = mapped_column(String(10), nullable=False)
    repeats_allowed: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    encounter_id: Mapped[str | None] = mapped_column(String(64))
    replaces_id: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str | None] = mapped_column(String(64))
    ended_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        UniqueConstraint("id", "patient_id", "facility_id"),
        ForeignKeyConstraint(["visit_id", "patient_id", "facility_id"], VISIT),
        ForeignKeyConstraint(["prescriber_id", "facility_id"], MEMBER),
        ForeignKeyConstraint(
            ["encounter_id", "patient_id", "facility_id"],
            ["fos_encounter.id", "fos_encounter.patient_id", "fos_encounter.facility_id"],
        ),
        ForeignKeyConstraint(["replaces_id", "patient_id", "facility_id"], PRESCRIPTION),
        CheckConstraint("status IN ('draft', 'issued', 'cancelled', 'replaced')"),
        CheckConstraint("repeats_allowed BETWEEN 0 AND 11"),
        CheckConstraint("(status IN ('cancelled', 'replaced')) = (ended_at IS NOT NULL)"),
        Index("ix_fos_prescription_visit", "facility_id", "visit_id", "id"),
    )


class PrescriptionIntentRow(Columns, Base):
    __tablename__ = "fos_prescription_intent"
    prescription_id: Mapped[str] = mapped_column(String(64), nullable=False)
    author_id: Mapped[str] = mapped_column(String(64), nullable=False)
    challenge: Mapped[str] = mapped_column(Text, nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    prescription_version: Mapped[int] = mapped_column(Integer, nullable=False)
    chart_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    scope_id: Mapped[str] = mapped_column(String(64), nullable=False)
    scope_version: Mapped[int] = mapped_column(Integer, nullable=False)
    membership_version: Mapped[int] = mapped_column(Integer, nullable=False)
    signing_key_id: Mapped[str] = mapped_column(String(64), nullable=False)
    signing_scheme: Mapped[str] = mapped_column(Text, nullable=False)
    signing_approval_reference: Mapped[str] = mapped_column(Text, nullable=False)
    safety: Mapped[dict] = mapped_column(JSON, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        UniqueConstraint("id", "patient_id", "facility_id"),
        ForeignKeyConstraint(["prescription_id", "patient_id", "facility_id"], PRESCRIPTION),
        ForeignKeyConstraint(["author_id", "facility_id"], MEMBER),
        CheckConstraint("status IN ('frozen', 'consumed')"),
        Index("ix_fos_prescription_intent", "facility_id", "prescription_id", "id"),
    )


class IssuedPrescriptionRow(Columns, Base):
    __tablename__ = "fos_issued_prescription"
    prescription_id: Mapped[str] = mapped_column(String(64), nullable=False)
    intent_id: Mapped[str] = mapped_column(String(64), nullable=False)
    prescriber_id: Mapped[str] = mapped_column(String(64), nullable=False)
    prescriber_name: Mapped[str] = mapped_column(Text, nullable=False)
    items: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
    valid_until: Mapped[str] = mapped_column(String(10), nullable=False)
    repeats_allowed: Mapped[int] = mapped_column(Integer, nullable=False)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    safety: Mapped[dict] = mapped_column(JSON, nullable=False)
    safety_override_reason: Mapped[str] = mapped_column(Text, nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    signature: Mapped[str] = mapped_column(Text, nullable=False)
    signing_key_id: Mapped[str] = mapped_column(String(64), nullable=False)
    signing_scheme: Mapped[str] = mapped_column(Text, nullable=False)
    signing_approval_reference: Mapped[str] = mapped_column(Text, nullable=False)
    replaces_id: Mapped[str | None] = mapped_column(String(64))
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    __table_args__ = (
        CheckConstraint("version = 1"),
        ForeignKeyConstraint(["prescription_id", "patient_id", "facility_id"], PRESCRIPTION),
        ForeignKeyConstraint(
            ["intent_id", "patient_id", "facility_id"],
            [
                "fos_prescription_intent.id",
                "fos_prescription_intent.patient_id",
                "fos_prescription_intent.facility_id",
            ],
        ),
        ForeignKeyConstraint(["prescriber_id", "facility_id"], MEMBER),
        # A draft is issued once, from one frozen review.
        UniqueConstraint("prescription_id"),
        UniqueConstraint("intent_id"),
        Index("ix_fos_issued_prescription_visit", "facility_id", "visit_id", "id"),
    )
