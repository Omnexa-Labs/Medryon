"""Clinical values. No transport, persistence or vendor dependencies."""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import ClassVar
from uuid import uuid4


def identifier() -> str:
    return str(uuid4())


def now() -> datetime:
    return datetime.now(UTC)


@dataclass(kw_only=True)
class Record:
    kind: ClassVar[str]
    id: str = field(default_factory=identifier)
    version: int = 1
    facility_id: str


@dataclass(kw_only=True)
class Membership(Record):
    kind = "membership"
    subject: str
    role: str
    service: str
    active: bool = True
    on_duty: bool = True
    practitioner_id: str | None = None
    credential_reference: str | None = None
    credential_version: str | None = None
    eligible_until: datetime | None = None
    privileges: list[str] = field(default_factory=list)
    display_name: str = ""
    status: str = "active"
    invitation_expires_at: datetime | None = None
    invited_by: str | None = None
    accepted_at: datetime | None = None
    duty_until: datetime | None = None
    credential_status: str = "legacy"
    credential_sequence: int = 0
    credential_actions: list[str] = field(default_factory=list)
    status_reason: str = ""


@dataclass(kw_only=True)
class Patient(Record):
    kind = "patient"
    mrn: str
    display_name: str
    date_of_birth: str | None = None
    identity_certainty: str = "patient_reported"
    chart_revision: int = 1
    sex: str = "unknown"
    name_key: str = ""
    record_status: str = "active"
    duplicate_of: str | None = None


@dataclass(kw_only=True)
class Visit(Record):
    kind = "visit"
    patient_id: str
    service: str
    reason: str
    status: str = "registered"
    registered_at: datetime = field(default_factory=now)
    disposition: str | None = None
    arrival_mode: str = "walk_in"
    acuity: str | None = None
    queue_priority: int = 2
    triaged_at: datetime | None = None
    capacity_override: str = ""


@dataclass(kw_only=True)
class Scope(Record):
    kind = "scope"
    patient_id: str
    visit_id: str
    service: str
    holder_id: str
    started_at: datetime = field(default_factory=now)
    ended_at: datetime | None = None


@dataclass(kw_only=True)
class Encounter(Record):
    kind = "encounter"
    patient_id: str
    visit_id: str
    scope_id: str
    author_id: str
    status: str = "in_progress"
    started_at: datetime = field(default_factory=now)


@dataclass(kw_only=True)
class Observation(Record):
    kind = "observation"
    patient_id: str
    visit_id: str
    concept: str
    value: str
    unit: str
    effective_at: datetime
    performer_id: str
    recorded_at: datetime = field(default_factory=now)
    status: str = "final"
    amends_id: str | None = None


@dataclass(kw_only=True)
class Draft(Record):
    kind = "draft"
    patient_id: str
    visit_id: str
    encounter_id: str
    author_id: str
    content: str
    status: str = "draft"
    amends_id: str | None = None


@dataclass(kw_only=True)
class SignIntent(Record):
    kind = "sign_intent"
    patient_id: str
    visit_id: str
    draft_id: str
    author_id: str
    challenge: str
    payload_hash: str
    draft_version: int
    chart_revision: int
    scope_id: str
    scope_version: int
    membership_version: int
    signing_key_id: str
    signing_scheme: str
    signing_approval_reference: str
    expires_at: datetime
    status: str = "frozen"


@dataclass(kw_only=True)
class SignedNote(Record):
    kind = "signed_note"
    patient_id: str
    visit_id: str
    encounter_id: str
    draft_id: str
    intent_id: str
    author_id: str
    content: str
    payload_hash: str
    signature: str
    signing_key_id: str
    signing_scheme: str
    signing_approval_reference: str
    signed_at: datetime = field(default_factory=now)
    amends_id: str | None = None


@dataclass(kw_only=True)
class Task(Record):
    kind = "task"
    patient_id: str
    visit_id: str
    owner_id: str
    service: str
    title: str
    due_at: datetime
    required: bool = True
    status: str = "requested"
    completion_evidence: str | None = None
    completed_at: datetime | None = None


@dataclass(kw_only=True)
class Handoff(Record):
    kind = "handoff"
    patient_id: str
    visit_id: str
    scope_id: str
    scope_version: int
    sender_id: str
    receiver_id: str
    summary: str
    status: str = "offered"
    accepted_at: datetime | None = None


RECORD_TYPES = {
    cls.kind: cls
    for cls in (
        Membership,
        Patient,
        Visit,
        Scope,
        Encounter,
        Observation,
        Draft,
        SignIntent,
        SignedNote,
        Task,
        Handoff,
    )
}
