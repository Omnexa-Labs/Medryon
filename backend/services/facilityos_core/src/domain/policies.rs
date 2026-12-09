//! Actor, role actions and professional eligibility.

use serde::Serialize;
use serde_json::{json, Value};

use super::records::Membership;
use crate::error::{require, AppResult};
use crate::time::Timestamp;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Actor {
    pub subject: String,
    pub membership_id: String,
    pub facility_id: String,
    pub authority_id: String,
    pub epoch: i32,
    pub purpose: String,
}

impl Actor {
    pub fn new(
        subject: &str,
        membership_id: &str,
        facility_id: &str,
        authority_id: &str,
        epoch: i32,
    ) -> Self {
        Self::with_purpose(
            subject,
            membership_id,
            facility_id,
            authority_id,
            epoch,
            "direct_care",
        )
    }

    pub fn with_purpose(
        subject: &str,
        membership_id: &str,
        facility_id: &str,
        authority_id: &str,
        epoch: i32,
        purpose: &str,
    ) -> Self {
        Actor {
            subject: subject.into(),
            membership_id: membership_id.into(),
            facility_id: facility_id.into(),
            authority_id: authority_id.into(),
            epoch,
            purpose: purpose.into(),
        }
    }

    /// `dataclasses.asdict(actor)`.
    pub fn as_value(&self) -> Value {
        json!({
            "subject": self.subject,
            "membership_id": self.membership_id,
            "facility_id": self.facility_id,
            "authority_id": self.authority_id,
            "epoch": self.epoch,
            "purpose": self.purpose,
        })
    }
}

/// Role -> permitted actions, in the Python declaration order.
pub const ROLE_ACTIONS: &[(&str, &[&str])] = &[
    (
        "registrar",
        &[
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
        ],
    ),
    (
        "lab_technician",
        &[
            "lab.read",
            "specimen.collect",
            "specimen.receive",
            "specimen.reject",
            "result.record",
            "result.update",
            "result.verify",
        ],
    ),
    (
        "nurse",
        &[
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
        ],
    ),
    (
        "clinician",
        &[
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
            "handoff.decline",
            "visit.complete",
            "coverage.read",
            "coverage.accept",
            "allergy.record",
            "medication.record",
            "history.record",
            "condition.record",
            "chart.review",
        ],
    ),
    (
        "administrator",
        &[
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
        ],
    ),
    ("credential_reviewer", &["workforce.read", "member.review"]),
];

pub const CLINICAL_ROLES: &[&str] = &["clinician", "nurse", "lab_technician"];
/// A member's own notices: pointers without patient content, readable off duty.
pub const OWN_NOTICE_ACTIONS: &[&str] = &["notification.list", "notification.read"];

pub fn role_actions(role: &str) -> &'static [&'static str] {
    ROLE_ACTIONS
        .iter()
        .find(|(name, _)| *name == role)
        .map(|(_, a)| *a)
        .unwrap_or(&[])
}

pub fn is_clinical(role: &str) -> bool {
    CLINICAL_ROLES.contains(&role)
}

/// `{role: sorted(actions)}`.
pub fn role_actions_value() -> Value {
    let mut map = serde_json::Map::new();
    for (role, actions) in ROLE_ACTIONS {
        let mut sorted: Vec<&str> = actions.to_vec();
        sorted.sort();
        map.insert((*role).into(), json!(sorted));
    }
    Value::Object(map)
}

pub fn authorize(member: &Membership, actor: &Actor, action: &str, at: Timestamp) -> AppResult<()> {
    if action == "member.respond" || action == "membership.read" {
        require(
            member.subject == actor.subject && member.facility_id == actor.facility_id,
            "resource_unavailable",
            404,
        )?;
        let invited =
            member.status == "invited" && member.invitation_expires_at.is_some_and(|e| e > at);
        return require(invited || member.active, "membership_inactive", 403);
    }
    require(
        member.active
            && member.status == "active"
            && member.subject == actor.subject
            && member.facility_id == actor.facility_id,
        "membership_inactive",
        403,
    )?;
    require(actor.purpose == "direct_care", "purpose_disallowed", 403)?;
    if OWN_NOTICE_ACTIONS.contains(&action) {
        return Ok(());
    }
    require(
        role_actions(&member.role).contains(&action),
        "action_disallowed",
        403,
    )?;
    if is_clinical(&member.role) {
        eligible(member, at)?;
        require(
            member.privileges.iter().any(|p| p == action),
            "privilege_disallowed",
            403,
        )?;
    }
    Ok(())
}

pub fn eligible(member: &Membership, at: Timestamp) -> AppResult<()> {
    require(
        is_eligible(member, at),
        "professional_eligibility_unavailable",
        403,
    )
}

pub fn is_eligible(member: &Membership, at: Timestamp) -> bool {
    member.active
        && member.status == "active"
        && member.on_duty
        && member.duty_until.is_none_or(|until| until > at)
        && member
            .practitioner_id
            .as_deref()
            .is_some_and(|v| !v.is_empty())
        && member
            .credential_reference
            .as_deref()
            .is_some_and(|v| !v.is_empty())
        && member
            .credential_version
            .as_deref()
            .is_some_and(|v| !v.is_empty())
        && member.eligible_until.is_some_and(|until| until > at)
}
