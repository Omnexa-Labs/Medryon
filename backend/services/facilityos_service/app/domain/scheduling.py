"""Clinic sessions with protected capacity, appointments and service routing."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import ClassVar

from .records import Record, now


@dataclass(kw_only=True)
class ClinicSession(Record):
    kind: ClassVar[str] = "clinic_session"
    service: str
    starts_at: datetime
    ends_at: datetime
    capacity: int
    booked: int = 0
    clinician_id: str | None = None
    status: str = "open"
    note: str = ""


@dataclass(kw_only=True)
class Appointment(Record):
    kind: ClassVar[str] = "appointment"
    patient_id: str
    session_id: str
    service: str
    reason: str
    booked_by: str
    booked_at: datetime = field(default_factory=now)
    status: str = "booked"
    visit_id: str | None = None
    reschedule_of: str | None = None
    ended_at: datetime | None = None
    ended_by: str | None = None
    ended_reason: str = ""


@dataclass(kw_only=True)
class VisitRoute(Record):
    kind: ClassVar[str] = "visit_route"
    patient_id: str
    visit_id: str
    from_service: str
    to_service: str
    reason: str
    capacity_override: str
    routed_by: str
    routed_at: datetime = field(default_factory=now)


SCHEDULING_RECORDS = {cls.kind: cls for cls in (ClinicSession, Appointment, VisitRoute)}
# A place in a session is held until the appointment ends without arrival.
HOLDS_PLACE = {"booked", "arrived", "no_show"}
