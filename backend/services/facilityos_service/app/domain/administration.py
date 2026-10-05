"""Facility configuration and workforce evidence, independent of adapters."""

from dataclasses import dataclass, field
from datetime import datetime

from .records import Record, now


@dataclass(kw_only=True)
class Facility(Record):
    kind = "facility"
    display_name: str
    organization_name: str
    country: str
    timezone: str
    registration_reference: str


@dataclass(kw_only=True)
class Unit(Record):
    kind = "unit"
    code: str
    display_name: str
    active: bool = True


@dataclass(kw_only=True)
class Service(Record):
    kind = "service"
    code: str
    display_name: str
    unit_id: str
    active: bool = True


@dataclass(kw_only=True)
class CredentialReview(Record):
    kind = "credential_review"
    membership_id: str
    reviewer_id: str
    evidence_reference: str
    decision: str
    reason: str
    assertion_hash: str
    issuer: str
    sequence: int
    reviewed_at: datetime = field(default_factory=now)
    eligibility_snapshot: dict = field(default_factory=dict)


@dataclass(kw_only=True)
class CoverageCase(Record):
    kind = "coverage_case"
    membership_id: str
    service: str
    reason: str
    status: str = "awaiting_acceptance"
    created_at: datetime = field(default_factory=now)
    accepted_by: str | None = None
    accepted_at: datetime | None = None


@dataclass(frozen=True)
class EligibilityEvidence:
    subject: str
    facility_id: str
    role: str
    service: str
    practitioner_id: str
    reference: str
    sequence: int
    status: str
    expires_at: datetime
    actions: list[str]
    issuer: str
    assertion_hash: str
    key_id: str = ""


ADMIN_RECORDS = {c.kind: c for c in (Facility, Unit, Service, CredentialReview, CoverageCase)}
