"""Frozen MedAPP account link schema."""

from datetime import datetime

from sqlalchemy import (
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


class PatientLinkRow(Base):
    __tablename__ = "fos_patient_link"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    requested_by: Mapped[str] = mapped_column(String(64), nullable=False)
    requested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    medapp_subject: Mapped[str | None] = mapped_column(String(64))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str | None] = mapped_column(String(64))
    ended_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(["patient_id", "facility_id"], PATIENT),
        ForeignKeyConstraint(["requested_by", "facility_id"], MEMBER),
        CheckConstraint("status IN ('pending', 'active', 'ended')"),
        # The account identity is set only by its holder's confirmation.
        CheckConstraint(
            "(status = 'pending') = (confirmed_at IS NULL AND ended_at IS NULL) OR status = 'ended'"
        ),
        CheckConstraint("status != 'active' OR medapp_subject IS NOT NULL"),
        CheckConstraint("(status = 'ended') = (ended_at IS NOT NULL)"),
        UniqueConstraint("code_hash"),
        Index("ix_fos_patient_link_patient", "facility_id", "patient_id", "id"),
        Index(
            "uq_fos_patient_link_current",
            "patient_id",
            unique=True,
            postgresql_where=text("status != 'ended'"),
            sqlite_where=text("status != 'ended'"),
        ),
        Index(
            "uq_fos_patient_link_account",
            "facility_id",
            "medapp_subject",
            unique=True,
            postgresql_where=text("status = 'active'"),
            sqlite_where=text("status = 'active'"),
        ),
    )
