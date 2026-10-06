"""Frozen scheduling schema: clinic sessions, appointments and routing history."""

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
    "fos_visit": ("id", "patient_id", "facility_id"),
}
for name, columns in EXISTING.items():
    Table(
        name,
        Base.metadata,
        *(Column(c, String(64), primary_key=c == "id") for c in columns),
        UniqueConstraint(*columns),
    )

MEMBER = ["fos_membership.id", "fos_membership.facility_id"]


class ClinicSessionRow(Base):
    __tablename__ = "fos_clinic_session"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(String(64), nullable=False)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    booked: Mapped[int] = mapped_column(Integer, nullable=False)
    clinician_id: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    note: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        UniqueConstraint("id", "facility_id"),
        ForeignKeyConstraint(["clinician_id", "facility_id"], MEMBER),
        CheckConstraint("ends_at > starts_at"),
        # The ledger is changed only under the session row lock; this is the backstop.
        CheckConstraint("capacity > 0 AND booked >= 0 AND booked <= capacity"),
        CheckConstraint("status IN ('open', 'closed')"),
        Index("ix_fos_session_schedule", "facility_id", "service", "starts_at", "id"),
    )


class AppointmentRow(Base):
    __tablename__ = "fos_appointment"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    session_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(String(64), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    booked_by: Mapped[str] = mapped_column(String(64), nullable=False)
    booked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    visit_id: Mapped[str | None] = mapped_column(String(64))
    reschedule_of: Mapped[str | None] = mapped_column(String(64))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ended_by: Mapped[str | None] = mapped_column(String(64))
    ended_reason: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        CheckConstraint("version > 0"),
        UniqueConstraint("id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        ForeignKeyConstraint(
            ["session_id", "facility_id"],
            ["fos_clinic_session.id", "fos_clinic_session.facility_id"],
        ),
        ForeignKeyConstraint(["booked_by", "facility_id"], MEMBER),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["reschedule_of", "patient_id", "facility_id"],
            ["fos_appointment.id", "fos_appointment.patient_id", "fos_appointment.facility_id"],
        ),
        CheckConstraint("status IN ('booked', 'arrived', 'cancelled', 'rescheduled', 'no_show')"),
        CheckConstraint("(status = 'arrived') = (visit_id IS NOT NULL)"),
        CheckConstraint("(status IN ('booked', 'arrived')) = (ended_at IS NULL)"),
        Index("ix_fos_appointment_session", "facility_id", "session_id", "id"),
        Index("ix_fos_appointment_patient", "facility_id", "patient_id", "id"),
        # One open appointment per patient in a session; a retry cannot take a second place.
        Index(
            "uq_fos_appointment_open",
            "session_id",
            "patient_id",
            unique=True,
            postgresql_where=text("status = 'booked'"),
            sqlite_where=text("status = 'booked'"),
        ),
    )


class VisitRouteRow(Base):
    __tablename__ = "fos_visit_route"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    from_service: Mapped[str] = mapped_column(String(64), nullable=False)
    to_service: Mapped[str] = mapped_column(String(64), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    capacity_override: Mapped[str] = mapped_column(Text, nullable=False)
    routed_by: Mapped[str] = mapped_column(String(64), nullable=False)
    routed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    __table_args__ = (
        CheckConstraint("version = 1"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(["routed_by", "facility_id"], MEMBER),
        CheckConstraint("from_service != to_service"),
        Index("ix_fos_visit_route_visit", "facility_id", "visit_id", "routed_at"),
    )
