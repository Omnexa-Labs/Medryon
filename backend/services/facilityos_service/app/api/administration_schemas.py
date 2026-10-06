from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AwareDatetime, Field, field_validator

from .schemas import Identifier, Input, ShortText

Code = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_-]{0,63}$")]
Reason = Annotated[str, Field(min_length=3, max_length=1000)]
Role = Literal[
    "administrator", "credential_reviewer", "registrar", "nurse", "clinician", "lab_technician"
]


class FacilityInput(Input):
    display_name: ShortText
    organization_name: ShortText
    country: Annotated[str, Field(pattern=r"^[A-Z]{2}$")]
    timezone: Annotated[str, Field(min_length=1, max_length=64)]
    registration_reference: ShortText

    @field_validator("timezone")
    @classmethod
    def valid_zone(cls, value):
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Unknown timezone") from exc
        return value


class UnitInput(Input):
    code: Code
    display_name: ShortText


class UnitUpdate(Input):
    display_name: ShortText
    active: bool


# Institution-approved minutes before a waiting visit is escalated; absent means none.
WaitingLimits = dict[
    Literal["emergency", "very_urgent", "urgent", "routine", "untriaged"],
    Annotated[int, Field(ge=1, le=1440)],
]


Capacity = Annotated[int, Field(ge=1, le=10000)] | None
Minutes = Annotated[int, Field(ge=1, le=1440)]


class ServiceInput(UnitInput):
    unit_id: Identifier
    waiting_limits: WaitingLimits = Field(default_factory=dict)
    queue_capacity: Capacity = None
    clinician_capacity: Capacity = None
    escalation_lead_id: Identifier | None = None
    escalation_after_minutes: Minutes | None = None
    result_limit_minutes: Minutes | None = None


class ServiceUpdate(UnitUpdate):
    unit_id: Identifier
    # Required, so an update can never clear approved limits by omission.
    waiting_limits: WaitingLimits
    queue_capacity: Capacity
    clinician_capacity: Capacity
    escalation_lead_id: Identifier | None
    escalation_after_minutes: Minutes | None
    result_limit_minutes: Minutes | None


class InviteInput(Input):
    subject: Identifier
    display_name: ShortText
    role: Role
    service: Code
    expires_at: AwareDatetime

    @field_validator("subject")
    @classmethod
    def canonical_subject(cls, value):
        return str(UUID(value))


class RespondInput(Input):
    accept: bool


class StatusInput(Input):
    status: Literal["active", "leave", "suspended", "terminated"]
    reason: Reason


class PrivilegeInput(Input):
    privileges: Annotated[list[ShortText], Field(max_length=50)]
    reason: Reason


class DutyInput(Input):
    on_duty: bool
    until: AwareDatetime | None = None
    reason: Reason


class ReviewInput(Input):
    assertion: Annotated[str, Field(min_length=20, max_length=16000)]
    evidence_reference: ShortText
    decision: Literal["approved", "rejected"]
    reason: Reason
