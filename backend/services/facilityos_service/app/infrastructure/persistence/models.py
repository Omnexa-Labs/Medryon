"""Tenant-owned SQL models. Composite references preserve clinical context."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from .base import Base


class Authority(Base):
    __tablename__ = "fos_authority"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    epoch: Mapped[int] = mapped_column(Integer)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class MembershipRow(Base):
    __tablename__ = "fos_membership"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    subject: Mapped[str] = mapped_column(String(64), nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    service: Mapped[str] = mapped_column(Text, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False)
    on_duty: Mapped[bool] = mapped_column(Boolean, nullable=False)
    practitioner_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    credential_reference: Mapped[str | None] = mapped_column(Text, nullable=True)
    credential_version: Mapped[str | None] = mapped_column(Text, nullable=True)
    eligible_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    privileges: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    invitation_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    invited_by: Mapped[str | None] = mapped_column(String(64))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duty_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    credential_status: Mapped[str] = mapped_column(String(32), nullable=False, default="legacy")
    credential_sequence: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    credential_actions: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    status_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    __table_args__ = (
        Index("ix_fos_membership_subject", "subject", "facility_id"),
        Index("ix_fos_membership_facility", "facility_id", "id"),
        Index(
            "ix_fos_duty_expiry",
            "duty_until",
            "id",
            postgresql_where=text("active AND on_duty AND duty_until IS NOT NULL"),
        ),
        Index(
            "ix_fos_credential_expiry",
            "eligible_until",
            "id",
            postgresql_where=text("active AND on_duty AND role IN ('clinician', 'nurse')"),
        ),
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        UniqueConstraint("facility_id", "subject", "role", "service"),
    )


class PatientRow(Base):
    __tablename__ = "fos_patient"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    mrn: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    date_of_birth: Mapped[str | None] = mapped_column(Text, nullable=True)
    identity_certainty: Mapped[str] = mapped_column(Text, nullable=False)
    chart_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    sex: Mapped[str] = mapped_column(String(16), nullable=False, default="unknown")
    name_key: Mapped[str] = mapped_column(Text, nullable=False, default="")
    record_status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    duplicate_of: Mapped[str | None] = mapped_column(String(64), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        UniqueConstraint("facility_id", "mrn"),
        Index("ix_fos_patient_list", "facility_id", "id"),
        Index("ix_fos_patient_name_key", "facility_id", "name_key"),
        ForeignKeyConstraint(
            ["duplicate_of", "facility_id"],
            ["fos_patient.id", "fos_patient.facility_id"],
            name="fk_fos_patient_duplicate_of",
        ),
        CheckConstraint(
            "(record_status = 'active' AND duplicate_of IS NULL) OR (record_status = 'duplicate' AND duplicate_of IS NOT NULL AND duplicate_of != id)",
            name="ck_fos_patient_record_status",
        ),
    )


class VisitRow(Base):
    __tablename__ = "fos_visit"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(Text, nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    registered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    disposition: Mapped[str | None] = mapped_column(Text, nullable=True)
    arrival_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="walk_in")
    acuity: Mapped[str | None] = mapped_column(String(16), nullable=True)
    queue_priority: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    triaged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    capacity_override: Mapped[str] = mapped_column(Text, nullable=False, default="")
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_visit_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "patient_id", "facility_id"),
        Index("ix_fos_visit_recent", "facility_id", "patient_id", "registered_at", "id"),
        Index(
            "ix_fos_visit_queue",
            "facility_id",
            "status",
            "queue_priority",
            "registered_at",
            "id",
        ),
    )


class ScopeRow(Base):
    __tablename__ = "fos_scope"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(Text, nullable=False)
    holder_id: Mapped[str] = mapped_column(String(64), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_scope_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        Index(
            "uq_fos_active_scope",
            "visit_id",
            "service",
            unique=True,
            postgresql_where=text("ended_at IS NULL"),
            sqlite_where=text("ended_at IS NULL"),
        ),
        ForeignKeyConstraint(
            ["holder_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
    )


class EncounterRow(Base):
    __tablename__ = "fos_encounter"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    scope_id: Mapped[str] = mapped_column(String(64), nullable=False)
    author_id: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        UniqueConstraint(
            "id", "patient_id", "facility_id", name="uq_fos_encounter_patient_context"
        ),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_encounter_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["author_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["scope_id", "visit_id", "patient_id", "facility_id"],
            ["fos_scope.id", "fos_scope.visit_id", "fos_scope.patient_id", "fos_scope.facility_id"],
        ),
    )


class ObservationRow(Base):
    __tablename__ = "fos_observation"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    concept: Mapped[str] = mapped_column(Text, nullable=False)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    unit: Mapped[str] = mapped_column(Text, nullable=False)
    effective_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    performer_id: Mapped[str] = mapped_column(String(64), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    amends_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_observation_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["performer_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["amends_id", "visit_id", "patient_id", "facility_id"],
            [
                "fos_observation.id",
                "fos_observation.visit_id",
                "fos_observation.patient_id",
                "fos_observation.facility_id",
            ],
        ),
    )


class DraftRow(Base):
    __tablename__ = "fos_draft"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    encounter_id: Mapped[str] = mapped_column(String(64), nullable=False)
    author_id: Mapped[str] = mapped_column(String(64), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    amends_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_draft_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["author_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["encounter_id", "visit_id", "patient_id", "facility_id"],
            [
                "fos_encounter.id",
                "fos_encounter.visit_id",
                "fos_encounter.patient_id",
                "fos_encounter.facility_id",
            ],
        ),
        ForeignKeyConstraint(
            ["amends_id", "visit_id", "patient_id", "facility_id"],
            [
                "fos_signed_note.id",
                "fos_signed_note.visit_id",
                "fos_signed_note.patient_id",
                "fos_signed_note.facility_id",
            ],
        ),
    )


class SignIntentRow(Base):
    __tablename__ = "fos_sign_intent"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    draft_id: Mapped[str] = mapped_column(String(64), nullable=False)
    author_id: Mapped[str] = mapped_column(String(64), nullable=False)
    challenge: Mapped[str] = mapped_column(Text, nullable=False)
    payload_hash: Mapped[str] = mapped_column(Text, nullable=False)
    draft_version: Mapped[int] = mapped_column(Integer, nullable=False)
    chart_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    scope_id: Mapped[str] = mapped_column(String(64), nullable=False)
    scope_version: Mapped[int] = mapped_column(Integer, nullable=False)
    membership_version: Mapped[int] = mapped_column(Integer, nullable=False)
    signing_key_id: Mapped[str] = mapped_column(String(64), nullable=False)
    signing_scheme: Mapped[str] = mapped_column(Text, nullable=False)
    signing_approval_reference: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_sign_intent_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["author_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["scope_id", "visit_id", "patient_id", "facility_id"],
            ["fos_scope.id", "fos_scope.visit_id", "fos_scope.patient_id", "fos_scope.facility_id"],
        ),
        ForeignKeyConstraint(
            ["draft_id", "visit_id", "patient_id", "facility_id"],
            ["fos_draft.id", "fos_draft.visit_id", "fos_draft.patient_id", "fos_draft.facility_id"],
        ),
    )


class SignedNoteRow(Base):
    __tablename__ = "fos_signed_note"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    encounter_id: Mapped[str] = mapped_column(String(64), nullable=False)
    draft_id: Mapped[str] = mapped_column(String(64), nullable=False)
    intent_id: Mapped[str] = mapped_column(String(64), nullable=False)
    author_id: Mapped[str] = mapped_column(String(64), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    payload_hash: Mapped[str] = mapped_column(Text, nullable=False)
    signature: Mapped[str] = mapped_column(Text, nullable=False)
    signing_key_id: Mapped[str] = mapped_column(String(64), nullable=False)
    signing_scheme: Mapped[str] = mapped_column(Text, nullable=False)
    signing_approval_reference: Mapped[str] = mapped_column(Text, nullable=False)
    signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    amends_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_signed_note_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["author_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["encounter_id", "visit_id", "patient_id", "facility_id"],
            [
                "fos_encounter.id",
                "fos_encounter.visit_id",
                "fos_encounter.patient_id",
                "fos_encounter.facility_id",
            ],
        ),
        ForeignKeyConstraint(
            ["draft_id", "visit_id", "patient_id", "facility_id"],
            ["fos_draft.id", "fos_draft.visit_id", "fos_draft.patient_id", "fos_draft.facility_id"],
        ),
        ForeignKeyConstraint(
            ["intent_id", "visit_id", "patient_id", "facility_id"],
            [
                "fos_sign_intent.id",
                "fos_sign_intent.visit_id",
                "fos_sign_intent.patient_id",
                "fos_sign_intent.facility_id",
            ],
        ),
        UniqueConstraint("intent_id"),
        UniqueConstraint("draft_id"),
        ForeignKeyConstraint(
            ["amends_id", "visit_id", "patient_id", "facility_id"],
            [
                "fos_signed_note.id",
                "fos_signed_note.visit_id",
                "fos_signed_note.patient_id",
                "fos_signed_note.facility_id",
            ],
        ),
    )


class TaskRow(Base):
    __tablename__ = "fos_task"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False)
    service: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    required: Mapped[bool] = mapped_column(Boolean, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    completion_evidence: Mapped[str | None] = mapped_column(Text, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_task_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["owner_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        Index(
            "ix_fos_task_due",
            "due_at",
            "id",
            postgresql_where=text("status != 'completed' AND required"),
        ),
    )


class HandoffRow(Base):
    __tablename__ = "fos_handoff"
    id: Mapped[str] = mapped_column(String(64), nullable=False, primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    facility_id: Mapped[str] = mapped_column(String(64), nullable=False)
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False)
    visit_id: Mapped[str] = mapped_column(String(64), nullable=False)
    scope_id: Mapped[str] = mapped_column(String(64), nullable=False)
    scope_version: Mapped[int] = mapped_column(Integer, nullable=False)
    sender_id: Mapped[str] = mapped_column(String(64), nullable=False)
    receiver_id: Mapped[str] = mapped_column(String(64), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    __table_args__ = (
        UniqueConstraint("id", "facility_id"),
        CheckConstraint("version > 0"),
        ForeignKeyConstraint(
            ["patient_id", "facility_id"], ["fos_patient.id", "fos_patient.facility_id"]
        ),
        Index("ix_fos_handoff_patient", "facility_id", "patient_id", "id"),
        UniqueConstraint("id", "visit_id", "patient_id", "facility_id"),
        ForeignKeyConstraint(
            ["visit_id", "patient_id", "facility_id"],
            ["fos_visit.id", "fos_visit.patient_id", "fos_visit.facility_id"],
        ),
        ForeignKeyConstraint(
            ["sender_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["receiver_id", "facility_id"], ["fos_membership.id", "fos_membership.facility_id"]
        ),
        ForeignKeyConstraint(
            ["scope_id", "visit_id", "patient_id", "facility_id"],
            ["fos_scope.id", "fos_scope.visit_id", "fos_scope.patient_id", "fos_scope.facility_id"],
        ),
    )


class Receipt(Base):
    __tablename__ = "fos_receipt"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    authority_id: Mapped[str] = mapped_column(String(64))
    actor: Mapped[str] = mapped_column(String(64))
    membership_id: Mapped[str] = mapped_column(String(64))
    facility_id: Mapped[str] = mapped_column(String(64))
    action: Mapped[str] = mapped_column(String(64))
    key: Mapped[str] = mapped_column(String(128))
    payload_hash: Mapped[str] = mapped_column(String(64))
    patient_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    response: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("authority_id", "actor", "action", "key"),)


class Audit(Base):
    __tablename__ = "fos_audit"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    operation_id: Mapped[str] = mapped_column(String(64), unique=True)
    actor: Mapped[str] = mapped_column(String(64))
    membership_id: Mapped[str] = mapped_column(String(64))
    facility_id: Mapped[str] = mapped_column(String(64))
    patient_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    action: Mapped[str] = mapped_column(String(64))
    resource_id: Mapped[str] = mapped_column(String(64))
    resource_version: Mapped[int] = mapped_column(Integer)
    payload_hash: Mapped[str] = mapped_column(String(64))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Outbox(Base):
    __tablename__ = "fos_outbox"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    envelope: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    lease_token: Mapped[str | None] = mapped_column(String(64), nullable=True)
    leased_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (
        Index(
            "ix_fos_outbox_pending",
            "next_attempt_at",
            "id",
            postgresql_where=text("published_at IS NULL"),
        ),
    )


MODEL_TYPES = {
    cls.__tablename__.removeprefix("fos_"): cls
    for cls in (
        MembershipRow,
        PatientRow,
        VisitRow,
        ScopeRow,
        EncounterRow,
        ObservationRow,
        DraftRow,
        SignIntentRow,
        SignedNoteRow,
        TaskRow,
        HandoffRow,
    )
}

# Configuration/workforce adapters are isolated from the clinical table definitions.
from .administration_models import ADMIN_MODELS  # noqa: E402

MODEL_TYPES.update(ADMIN_MODELS)
from .chart_models import CHART_MODELS  # noqa: E402

MODEL_TYPES.update(CHART_MODELS)
from .frontdoor_models import FRONT_DOOR_MODELS  # noqa: E402

MODEL_TYPES.update(FRONT_DOOR_MODELS)
from .escalation_models import EscalationRow  # noqa: E402

MODEL_TYPES["escalation"] = EscalationRow
from .escalation_models import NotificationRow  # noqa: E402

MODEL_TYPES["notification"] = NotificationRow
from .scheduling_models import SCHEDULING_MODELS  # noqa: E402

MODEL_TYPES.update(SCHEDULING_MODELS)
from . import operations_models  # noqa: E402, F401
from .order_models import ORDER_MODELS  # noqa: E402

MODEL_TYPES.update(ORDER_MODELS)
from .prescribing_models import PRESCRIBING_MODELS  # noqa: E402

MODEL_TYPES.update(PRESCRIBING_MODELS)

# Durable erasure fence of each clinical store (shared.erasure; fos_tenant_0013).
from shared.erasure import install_erasure_fence  # noqa: E402

erasure_fences = install_erasure_fence(Base.metadata)
