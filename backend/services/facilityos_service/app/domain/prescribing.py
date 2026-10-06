"""Prescriptions: an editable draft, a frozen review and an immutable issued record."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import ClassVar

from .frontdoor import name_key
from .records import Record, now

# What this increment can and cannot check. Nothing here is a knowledge source.
CHECKS = {
    "allergy_name_match": "literal_name_comparison",
    "interactions": "unavailable",
    "duplicate_therapy": "unavailable",
    "dose_range": "unavailable",
    "knowledge_source": "none_approved",
}


@dataclass(kw_only=True)
class Prescription(Record):
    kind: ClassVar[str] = "prescription"
    patient_id: str
    visit_id: str
    prescriber_id: str
    items: list[dict]
    valid_until: str
    repeats_allowed: int
    note: str
    encounter_id: str | None = None
    replaces_id: str | None = None
    status: str = "draft"
    created_at: datetime = field(default_factory=now)
    ended_at: datetime | None = None
    ended_by: str | None = None
    ended_reason: str = ""


@dataclass(kw_only=True)
class PrescriptionIntent(Record):
    """The exact content and safety information shown to the prescriber before issuing."""

    kind: ClassVar[str] = "prescription_intent"
    patient_id: str
    visit_id: str
    prescription_id: str
    author_id: str
    challenge: str
    payload_hash: str
    prescription_version: int
    chart_revision: int
    scope_id: str
    scope_version: int
    membership_version: int
    signing_key_id: str
    signing_scheme: str
    signing_approval_reference: str
    safety: dict
    expires_at: datetime
    status: str = "frozen"


@dataclass(kw_only=True)
class IssuedPrescription(Record):
    kind: ClassVar[str] = "issued_prescription"
    patient_id: str
    visit_id: str
    prescription_id: str
    intent_id: str
    prescriber_id: str
    prescriber_name: str
    items: list[dict]
    valid_until: str
    repeats_allowed: int
    note: str
    safety: dict
    safety_override_reason: str
    payload_hash: str
    signature: str
    signing_key_id: str
    signing_scheme: str
    signing_approval_reference: str
    replaces_id: str | None = None
    issued_at: datetime = field(default_factory=now)


PRESCRIBING_RECORDS = {
    cls.kind: cls for cls in (Prescription, PrescriptionIntent, IssuedPrescription)
}


def words(text: str) -> set[str]:
    # Short words such as "mg" or "of" would match almost anything.
    return {w for w in name_key(text).split() if len(w) >= 4}


def name_matches(items: list[dict], allergies) -> list[dict]:
    """Recorded allergies whose name shares a whole word with a prescribed medication.

    A literal comparison only. No match is not evidence that the medication is safe.
    """
    return [
        {
            "item": index,
            "medication": item["medication"],
            "allergy_id": allergy.id,
            "allergy": allergy.label,
        }
        for index, item in enumerate(items)
        for allergy in allergies
        if words(item["medication"]) & words(allergy.label)
    ]
