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
    "registrar": {
        "patient.register",
        "patient.list",
        "visit.create",
        "visit.assign",
        "visit.list",
        "patient.match",
        "patient.identify",
        "identifier.retire",
        "identity.read",
        "identity.resolve",
        "patient.correct",
        "link.request",
        "link.end",
        "session.read",
        "session.create",
        "session.update",
        "appointment.read",
        "appointment.book",
        "appointment.cancel",
        "appointment.no_show",
        "appointment.reschedule",
        "appointment.checkin",
        "visit.route",
        "queue.read",
        "visit.close",
    },
    "lab_technician": {
        "lab.read",
        "specimen.collect",
        "specimen.receive",
        "specimen.reject",
        "result.record",
        "result.update",
        "result.verify",
    },
    "nurse": {
        "specimen.collect",
        "visit.route",
        "inbox.read",
        "escalation.acknowledge",
        "triage.record",
        "queue.read",
        "visit.close",
        "patient.list",
        "visit.list",
        "observation.record",
        "chart.read",
        "work.read",
        "task.complete",
        "allergy.record",
        "medication.record",
        "history.record",
        "chart.review",
    },
    "clinician": {
        "prescription.draft",
        "prescription.update",
        "prescription.freeze",
        "prescription.issue",
        "prescription.cancel",
        "order.create",
        "order.cancel",
        "specimen.collect",
        "result.acknowledge",
        "result.resolve",
        "result.take",
        "inbox.read",
        "escalation.acknowledge",
        "triage.record",
        "queue.read",
        "visit.claim",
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
        "coverage.read",
        "coverage.accept",
        "allergy.record",
        "medication.record",
        "history.record",
        "condition.record",
        "chart.review",
    },
    "administrator": {
        "session.read",
        "session.create",
        "session.update",
        "workforce.read",
        "facility.configure",
        "unit.create",
        "unit.update",
        "service.create",
        "service.update",
        "member.invite",
        "member.status",
        "member.privileges",
        "member.duty",
    },
    "credential_reviewer": {"workforce.read", "member.review"},
}
CLINICAL_ROLES = {"clinician", "nurse", "lab_technician"}
# A member's own notices: pointers without patient content, readable off duty.
OWN_NOTICE_ACTIONS = {"notification.list", "notification.read"}


def authorize(member: Membership, actor: Actor, action: str, at: datetime) -> None:
    if action in {"member.respond", "membership.read"}:
        require(
            member.subject == actor.subject and member.facility_id == actor.facility_id,
            "resource_unavailable",
            404,
        )
        require(
            (
                member.status == "invited"
                and member.invitation_expires_at is not None
                and member.invitation_expires_at > at
            )
            or member.active,
            "membership_inactive",
            403,
        )
        return
    require(
        member.active
        and member.status == "active"
        and member.subject == actor.subject
        and member.facility_id == actor.facility_id,
        "membership_inactive",
        403,
    )
    require(actor.purpose == "direct_care", "purpose_disallowed", 403)
    if action in OWN_NOTICE_ACTIONS:
        return
    require(action in ROLE_ACTIONS.get(member.role, set()), "action_disallowed", 403)
    if member.role in CLINICAL_ROLES:
        eligible(member, at)
        require(action in member.privileges, "privilege_disallowed", 403)


def eligible(member: Membership, at: datetime) -> None:
    require(is_eligible(member, at), "professional_eligibility_unavailable", 403)


def is_eligible(member: Membership, at: datetime) -> bool:
    return bool(
        member.active
        and member.status == "active"
        and member.on_duty
        and (member.duty_until is None or member.duty_until > at)
        and bool(member.practitioner_id)
        and bool(member.credential_reference)
        and bool(member.credential_version)
        and member.eligible_until is not None
        and member.eligible_until > at
    )
