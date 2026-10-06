"""Orders, specimens, verified laboratory results and owned result review."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import ClassVar

from .records import Record, now

# Work still to be fulfilled; a reported order's remaining work is its result review.
OPEN_ORDER = {"requested", "collected", "in_progress"}
OPEN_REVIEW = {"open", "acknowledged"}


@dataclass(kw_only=True)
class Order(Record):
    kind: ClassVar[str] = "order"
    patient_id: str
    visit_id: str
    category: str
    test_name: str
    priority: str
    clinical_note: str
    specimen_type: str
    performing_service: str
    requester_id: str
    requester_service: str
    # Accountable for the result; moves with accepted responsibility, never by itself.
    owner_id: str
    encounter_id: str | None = None
    code_system: str | None = None
    code: str | None = None
    code_version: str | None = None
    status: str = "requested"
    requested_at: datetime = field(default_factory=now)
    ended_at: datetime | None = None
    ended_by: str | None = None
    ended_reason: str = ""


@dataclass(kw_only=True)
class Specimen(Record):
    kind: ClassVar[str] = "specimen"
    patient_id: str
    visit_id: str
    order_id: str
    specimen_type: str
    accession: str
    collected_by: str
    collected_at: datetime
    status: str = "collected"
    received_by: str | None = None
    received_at: datetime | None = None
    rejected_by: str | None = None
    rejected_at: datetime | None = None
    rejected_reason: str = ""


@dataclass(kw_only=True)
class LabReport(Record):
    """Working entry by the laboratory. It is not a result until it is verified."""

    kind: ClassVar[str] = "lab_report"
    patient_id: str
    visit_id: str
    order_id: str
    specimen_id: str
    values: list[dict]
    comment: str
    entered_by: str
    entered_at: datetime = field(default_factory=now)
    status: str = "preliminary"
    amendment_reason: str = ""


@dataclass(kw_only=True)
class LabResult(Record):
    """A verified report version. Append-only: an amendment is a new revision."""

    kind: ClassVar[str] = "lab_result"
    patient_id: str
    visit_id: str
    order_id: str
    specimen_id: str
    report_id: str
    revision: int
    status: str
    values: list[dict]
    comment: str
    critical: bool
    entered_by: str
    verified_by: str
    verifier_name: str
    self_verified: bool
    amendment_reason: str = ""
    verified_at: datetime = field(default_factory=now)


@dataclass(kw_only=True)
class ResultReview(Record):
    """The obligation to act on one result version, owned by a named clinician."""

    kind: ClassVar[str] = "result_review"
    patient_id: str
    visit_id: str
    order_id: str
    result_id: str
    result_revision: int
    critical: bool
    owner_id: str
    service: str
    status: str = "open"
    created_at: datetime = field(default_factory=now)
    acknowledged_by: str | None = None
    acknowledged_at: datetime | None = None
    resolved_by: str | None = None
    resolved_at: datetime | None = None
    outcome: str = ""
    resolution: str = ""


ORDER_RECORDS = {cls.kind: cls for cls in (Order, Specimen, LabReport, LabResult, ResultReview)}
