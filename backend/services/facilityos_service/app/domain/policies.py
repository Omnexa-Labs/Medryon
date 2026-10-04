from dataclasses import dataclass
from datetime import datetime

from .errors import require
from .records import Membership


@dataclass(frozen=True)
class Actor:
    subject: str
    membership_id: str
    facility_id: str
    authority_id: str
    epoch: int
    purpose: str = "direct_care"


ROLE_ACTIONS = {
    "registrar": {"patient.register", "patient.list", "visit.create", "visit.assign", "visit.list"},
    "nurse": {
        "patient.list",
        "visit.list",
        "observation.record",
        "chart.read",
        "work.read",
        "task.complete",
    },
    "clinician": {
        "patient.list",
        "visit.list",
        "chart.read",
        "encounter.start",
        "note.edit",
        "note.update",
        "note.freeze",
        "note.sign",
        "observation.record",
        "task.create",
        "task.complete",
        "work.read",
        "handoff.offer",
        "handoff.accept",
        "visit.complete",
    },
    "administrator": {"workforce.read"},
}
CLINICAL_ROLES = {"clinician", "nurse"}


def authorize(member: Membership, actor: Actor, action: str, at: datetime) -> None:
    require(
        member.active
        and member.subject == actor.subject
        and member.facility_id == actor.facility_id,
        "membership_inactive",
        403,
    )
    require(actor.purpose == "direct_care", "purpose_disallowed", 403)
    require(action in ROLE_ACTIONS.get(member.role, set()), "action_disallowed", 403)
    if member.role in CLINICAL_ROLES:
        eligible(member, at)
        require(action in member.privileges, "privilege_disallowed", 403)


def eligible(member: Membership, at: datetime) -> None:
    require(is_eligible(member, at), "professional_eligibility_unavailable", 403)


def is_eligible(member: Membership, at: datetime) -> bool:
    return bool(
        member.active
        and member.on_duty
        and bool(member.practitioner_id)
        and bool(member.credential_reference)
        and bool(member.credential_version)
        and member.eligible_until is not None
        and member.eligible_until > at
    )
