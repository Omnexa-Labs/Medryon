"""Local configuration and workforce tables."""

from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from .base import Base


class RecordColumns:
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)


class FacilityRow(RecordColumns, Base):
    __tablename__ = "fos_facility"
    display_name: Mapped[str] = mapped_column(Text)
    organization_name: Mapped[str] = mapped_column(Text)
    country: Mapped[str] = mapped_column(String(2))
    timezone: Mapped[str] = mapped_column(String(64))
    registration_reference: Mapped[str] = mapped_column(Text)
    __table_args__ = (UniqueConstraint("facility_id"),)


class UnitRow(RecordColumns, Base):
    __tablename__ = "fos_unit"
    code: Mapped[str] = mapped_column(String(64))
    display_name: Mapped[str] = mapped_column(Text)
    active: Mapped[bool] = mapped_column(Boolean)
    __table_args__ = (
        UniqueConstraint("facility_id", "code"),
        UniqueConstraint("id", "facility_id"),
    )


class ServiceRow(RecordColumns, Base):
    __tablename__ = "fos_service"
    code: Mapped[str] = mapped_column(String(64))
    display_name: Mapped[str] = mapped_column(Text)
    unit_id: Mapped[str] = mapped_column(String(64))
    active: Mapped[bool] = mapped_column(Boolean)
    waiting_limits: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    queue_capacity: Mapped[int | None] = mapped_column(Integer)
    clinician_capacity: Mapped[int | None] = mapped_column(Integer)
    escalation_lead_id: Mapped[str | None] = mapped_column(String(64))
    escalation_after_minutes: Mapped[int | None] = mapped_column(Integer)
    result_limit_minutes: Mapped[int | None] = mapped_column(Integer)
    __table_args__ = (
        UniqueConstraint("facility_id", "code"),
        ForeignKeyConstraint(["unit_id", "facility_id"], ["fos_unit.id", "fos_unit.facility_id"]),
    )


class CredentialReviewRow(RecordColumns, Base):
    __tablename__ = "fos_credential_review"
    membership_id: Mapped[str] = mapped_column(String(64))
    reviewer_id: Mapped[str] = mapped_column(String(64))
    evidence_reference: Mapped[str] = mapped_column(Text)
    decision: Mapped[str] = mapped_column(String(32))
    reason: Mapped[str] = mapped_column(Text)
    assertion_hash: Mapped[str] = mapped_column(String(64))
    issuer: Mapped[str] = mapped_column(Text)
    sequence: Mapped[int] = mapped_column(Integer)
    eligibility_snapshot: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    reviewed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        ForeignKeyConstraint(
            ["membership_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["reviewer_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        Index("ix_fos_review_member", "facility_id", "membership_id", "id"),
    )


class CoverageCaseRow(RecordColumns, Base):
    __tablename__ = "fos_coverage_case"
    membership_id: Mapped[str] = mapped_column(String(64))
    service: Mapped[str] = mapped_column(String(64))
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_by: Mapped[str | None] = mapped_column(String(64))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        ForeignKeyConstraint(
            ["membership_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        Index("ix_fos_coverage_queue", "facility_id", "service", "status", "id"),
    )


ADMIN_MODELS = {
    c.__tablename__.removeprefix("fos_"): c
    for c in (FacilityRow, UnitRow, ServiceRow, CredentialReviewRow, CoverageCaseRow)
}
