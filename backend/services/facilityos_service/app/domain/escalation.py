"""Overdue accountable work raised to a service. Thresholds are facility configuration."""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import ClassVar

from .records import Record, Task, Visit, now

# A waiting class is the triaged category, or how the visit arrived before triage.
WAITING_CLASSES = ("emergency", "very_urgent", "urgent", "routine", "untriaged")


@dataclass(kw_only=True)
class Escalation(Record):
    kind: ClassVar[str] = "escalation"
    patient_id: str
    visit_id: str
    service: str
    subject_kind: str
    subject_id: str
    due_at: datetime
    limit_minutes: int | None = None
    opened_at: datetime = field(default_factory=now)
    status: str = "open"
    acknowledged_by: str | None = None
    acknowledged_at: datetime | None = None
    acknowledgement_note: str = ""
    resolved_at: datetime | None = None
    resolution: str = ""
    # Level 2 means nobody acknowledged in time and it was raised beyond the service inbox.
    level: int = 1
    escalated_at: datetime | None = None
    escalated_to: str | None = None


@dataclass(kw_only=True)
class Notification(Record):
    """A pointer for one member to look at something. It carries no patient content."""

    kind: ClassVar[str] = "notification"
    recipient_id: str
    category: str
    service: str
    reference_kind: str
    reference_id: str
    created_at: datetime = field(default_factory=now)
    read_at: datetime | None = None


ESCALATION_RECORDS = {cls.kind: cls for cls in (Escalation, Notification)}


def waiting_class(visit: Visit) -> str:
    if visit.acuity:
        return visit.acuity
    return "emergency" if visit.arrival_mode == "emergency" else "untriaged"


def waiting_due(visit: Visit, limits: dict) -> tuple[datetime, int] | None:
    """When a waiting visit breaches its configured limit; None without a configured limit."""
    minutes = limits.get(waiting_class(visit))
    if visit.status != "registered" or not minutes:
        return None
    return visit.registered_at + timedelta(minutes=minutes), minutes


def task_due(task: Task) -> datetime | None:
    return task.due_at if task.required and task.status != "completed" else None
