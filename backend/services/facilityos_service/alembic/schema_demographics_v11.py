"""Frozen demographic correction history schema."""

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


class DemographicChangeRow(Base):
    __tablename__ = "fos_demographic_change"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    before: Mapped[dict] = mapped_column(JSON, nullable=False)
    after: Mapped[dict] = mapped_column(JSON, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    changed_by: Mapped[str] = mapped_column(String(64), nullable=False)
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    __table_args__ = (
        CheckConstraint("version = 1"),
        ForeignKeyConstraint(["patient_id", "facility_id"], PATIENT),
        ForeignKeyConstraint(["changed_by", "facility_id"], MEMBER),
        CheckConstraint("length(reason) > 0"),
        Index("ix_fos_demographic_change_patient", "facility_id", "patient_id", "changed_at"),
    )
