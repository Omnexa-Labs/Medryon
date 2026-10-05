"""Manual structured facts. Each revision is evidence, never an in-place edit."""

from dataclasses import dataclass, field
from datetime import datetime
from typing import ClassVar

from .records import Record, now


@dataclass(kw_only=True)
class Fact(Record):
    patient_id: str
    visit_id: str
    root_id: str
    revision: int
    label: str
    status: str
    certainty: str
    source: str
    source_detail: str
    effective_at: datetime
    performer_id: str
    performer_role: str
    performer_name: str
    recorded_at: datetime = field(default_factory=now)
    amends_id: str | None = None
    correction_reason: str = ""
    code_system: str | None = None
    code: str | None = None
    code_version: str | None = None


@dataclass(kw_only=True)
class Allergy(Fact):
    kind: ClassVar[str] = "allergy"
    reaction: str
    severity: str


@dataclass(kw_only=True)
class Medication(Fact):
    kind: ClassVar[str] = "medication"
    dose: str
    route: str
    frequency: str


@dataclass(kw_only=True)
class History(Fact):
    kind: ClassVar[str] = "history"
    category: str
    detail: str


@dataclass(kw_only=True)
class Condition(Fact):
    kind: ClassVar[str] = "condition"
    classification: str
    encounter_id: str | None = None


@dataclass(kw_only=True)
class ChartReview(Record):
    kind: ClassVar[str] = "chart_review"
    patient_id: str
    visit_id: str
    section: str
    decision: str
    facts_hash: str
    fact_ids: list[str]
    source: str
    source_detail: str
    performer_id: str
    performer_role: str
    performer_name: str
    recorded_at: datetime = field(default_factory=now)


FACT_TYPES = {cls.kind: cls for cls in (Allergy, Medication, History, Condition)}
CHART_RECORDS = {**FACT_TYPES, ChartReview.kind: ChartReview}
MAX_SECTION_HEADS = 500


def current_concern(fact: Fact) -> bool:
    return fact.certainty != "refuted" and fact.status in {"active", "taking", "unknown"}
