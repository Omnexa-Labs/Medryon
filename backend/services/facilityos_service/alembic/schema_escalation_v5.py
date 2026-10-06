"""Frozen escalation schema: one durable escalation per overdue subject."""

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
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


EXISTING = {
    "fos_membership": ("id", "facility_id"),
    "fos_visit": ("id", "patient_id", "facility_id"),
}
for name, columns in EXISTING.items():
    Table(
        name,
        Base.metadata,
        *(Column(c, String(64), primary_key=c == "id") for c in columns),
        UniqueConstraint(*columns),
    )


class EscalationRow(Base):
    __tablename__ = "fos_escalation"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(String(64), nullable=False)
    subject_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    subject_id: Mapped[str] = mapped_column(String(64), nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    limit_minutes: Mapped[int | None] = mapped_column(Integer)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    acknowledged_by: Mapped[str | None] = mapped_column(String(64))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledgement_note: Mapped[str] = mapped_column(Text, nullable=False)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolution: Mapped[str] = mapped_column(String(64), nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["acknowledged_by", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        # A subject escalates once; the record then carries acknowledgement and resolution.
        UniqueConstraint("subject_kind", "subject_id"),
        CheckConstraint(
            "subject_kind IN ('visit_waiting', 'task_overdue', 'result_unacknowledged')"
        ),
        CheckConstraint("status IN ('open', 'resolved')"),
        CheckConstraint("(acknowledged_by IS NULL) = (acknowledged_at IS NULL)"),
        CheckConstraint(
            "(status = 'open' AND resolved_at IS NULL AND resolution = '') OR (status = 'resolved' AND resolved_at IS NOT NULL AND length(resolution) > 0)"
        ),
        Index("ix_fos_escalation_inbox", "facility_id", "service", "status", "due_at", "id"),
    )
