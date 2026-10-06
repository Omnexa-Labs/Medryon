"""Patient identity evidence, duplicate review and manual triage. No adapters."""

import re
import unicodedata
from dataclasses import dataclass, field
from datetime import datetime
from typing import ClassVar

from .records import Patient, Record, now

# Identifiers that should name one person. A shared family phone is not one.
STRONG_SYSTEMS = {"national_id", "health_insurance", "external_mrn"}
OPEN_VISIT = {"registered", "active"}
# Manual categories chosen by the triaging professional; no score is computed.
ACUITY_PRIORITY = {"emergency": 0, "very_urgent": 1, "urgent": 2, "routine": 3}
# An untriaged arrival has unknown risk and must not sink below routine work.
UNTRIAGED_PRIORITY = 2


@dataclass(kw_only=True)
class PatientIdentifier(Record):
    kind: ClassVar[str] = "patient_identifier"
    patient_id: str
    system: str
    value: str
    normalized: str
    recorded_by: str
    recorded_at: datetime = field(default_factory=now)
    status: str = "active"
    retired_by: str | None = None
    retired_at: datetime | None = None
    retired_reason: str = ""


@dataclass(kw_only=True)
class IdentityReview(Record):
    kind: ClassVar[str] = "identity_review"
    patient_id: str
    candidate_id: str
    reasons: list[str]
    opened_by: str
    opened_reason: str
    opened_at: datetime = field(default_factory=now)
    status: str = "open"
    surviving_id: str | None = None
    history: list[dict] = field(default_factory=list)


@dataclass(kw_only=True)
class Triage(Record):
    kind: ClassVar[str] = "triage"
    patient_id: str
    visit_id: str
    revision: int
    chief_complaint: str
    duration: str
    acuity: str
    acuity_reason: str
    consciousness: str
    pain_score: int | None
    red_flags: str
    population_note: str
    performer_id: str
    performer_role: str
    performer_name: str
    recorded_at: datetime = field(default_factory=now)


@dataclass(kw_only=True)
class PatientLink(Record):
    """A local record linked to a MedAPP account by that account holder's own confirmation."""

    kind: ClassVar[str] = "patient_link"
    patient_id: str
    code_hash: str
    expires_at: datetime
    requested_by: str
    requested_at: datetime = field(default_factory=now)
    status: str = "pending"
    medapp_subject: str | None = None
    confirmed_at: datetime | None = None
    ended_at: datetime | None = None
    ended_by: str | None = None
    ended_reason: str = ""


@dataclass(kw_only=True)
class DemographicChange(Record):
    """What a registered detail was before and after a correction, and why."""

    kind: ClassVar[str] = "demographic_change"
    patient_id: str
    before: dict
    after: dict
    reason: str
    changed_by: str
    changed_at: datetime = field(default_factory=now)


DEMOGRAPHICS = ("display_name", "date_of_birth", "sex", "identity_certainty")
FRONT_DOOR_RECORDS = {
    cls.kind: cls
    for cls in (PatientIdentifier, IdentityReview, Triage, PatientLink, DemographicChange)
}


def name_key(display_name: str) -> str:
    """Order- and punctuation-insensitive comparison key; never shown as the name."""
    text = unicodedata.normalize("NFKD", display_name).casefold()
    text = "".join(c for c in text if not unicodedata.combining(c))
    return " ".join(sorted(re.findall(r"[^\W_]+", text)))


def normalize_identifier(system: str, value: str) -> str:
    if system == "phone":
        digits = re.sub(r"\D", "", value)
        # National and international forms of one number share their trailing digits.
        return digits[-9:] if len(digits) >= 9 else digits
    return re.sub(r"[\s\-./]", "", value).upper()


def match_reasons(
    patient: Patient,
    identifiers: set[tuple[str, str]],
    candidate: Patient,
    candidate_identifiers: set[tuple[str, str]],
) -> list[str]:
    """Why two records may describe one person. An empty list is not proof of difference."""
    reasons = []
    shared = identifiers & candidate_identifiers
    if any(system in STRONG_SYSTEMS for system, _ in shared):
        reasons.append("identifier")
    if patient.name_key and patient.name_key == candidate.name_key:
        if patient.date_of_birth and patient.date_of_birth == candidate.date_of_birth:
            reasons.append("name_and_birth_date")
        if any(system == "phone" for system, _ in shared):
            reasons.append("name_and_phone")
        if not reasons and not (patient.date_of_birth and candidate.date_of_birth):
            reasons.append("name_birth_date_unknown")
    return reasons


def queue_priority(arrival_mode: str, acuity: str | None) -> int:
    if acuity:
        return ACUITY_PRIORITY[acuity]
    return ACUITY_PRIORITY["emergency"] if arrival_mode == "emergency" else UNTRIAGED_PRIORITY
