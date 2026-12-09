//! Action -> input type: build a validated command from a JSON payload (tools and tests).

use std::any::Any;
use std::sync::Arc;

use serde_json::Value;

use super::commands::Command;
use super::inputs::*;
use super::validate::{parse_body, Input};
use crate::error::{AppError, AppResult};

type Parsed = (Arc<dyn Any + Send + Sync>, Value);

fn parse<T: Input>(payload: &Value) -> AppResult<Parsed> {
    let bytes = serde_json::to_vec(payload).map_err(|e| AppError::internal(e.to_string()))?;
    let (input, dump) = parse_body::<T>(&bytes)?;
    Ok((Arc::new(input), dump))
}

/// The canonical action name (`&'static`) and its parsed input, if the action takes one.
pub fn parse_input(action: &str, payload: &Value) -> AppResult<(&'static str, Option<Parsed>)> {
    macro_rules! with {
        ($name:literal, $T:ty) => {
            ($name, Some(parse::<$T>(payload)?))
        };
    }
    macro_rules! bare {
        ($name:literal) => {
            ($name, None)
        };
    }
    Ok(match action {
        "patient.register" => with!("patient.register", PatientInput),
        "visit.create" => with!("visit.create", VisitInput),
        "visit.assign" => with!("visit.assign", ReceiverInput),
        "visit.claim" => bare!("visit.claim"),
        "visit.close" => with!("visit.close", CloseInput),
        "encounter.start" => bare!("encounter.start"),
        "visit.complete" => with!("visit.complete", DispositionInput),
        "task.create" => with!("task.create", TaskInput),
        "task.complete" => with!("task.complete", EvidenceInput),
        "handoff.offer" => with!("handoff.offer", HandoffInput),
        "handoff.accept" => bare!("handoff.accept"),
        "handoff.decline" => with!("handoff.decline", ReasonInput),
        "observation.record" => with!("observation.record", ObservationInput),
        "note.edit" => with!("note.edit", NoteInput),
        "note.update" => with!("note.update", EditNoteInput),
        "note.freeze" => bare!("note.freeze"),
        "note.sign" => with!("note.sign", SignInput),
        "allergy.record" => with!("allergy.record", AllergyInput),
        "medication.record" => with!("medication.record", MedicationInput),
        "history.record" => with!("history.record", HistoryInput),
        "condition.record" => with!("condition.record", ConditionInput),
        "chart.review" => with!("chart.review", ChartReviewInput),
        "patient.identify" => with!("patient.identify", IdentifierInput),
        "patient.correct" => with!("patient.correct", CorrectInput),
        "identifier.retire" => with!("identifier.retire", ReasonInput),
        "identity.resolve" => with!("identity.resolve", ResolveInput),
        "triage.record" => with!("triage.record", TriageInput),
        "escalation.acknowledge" => with!("escalation.acknowledge", AcknowledgeInput),
        "link.request" => bare!("link.request"),
        "link.end" => with!("link.end", ReasonInput),
        "session.create" => with!("session.create", SessionInput),
        "session.update" => with!("session.update", SessionUpdate),
        "appointment.book" => with!("appointment.book", BookInput),
        "appointment.cancel" => with!("appointment.cancel", ReasonInput),
        "appointment.no_show" => with!("appointment.no_show", ReasonInput),
        "appointment.reschedule" => with!("appointment.reschedule", RescheduleInput),
        "appointment.checkin" => bare!("appointment.checkin"),
        "visit.route" => with!("visit.route", RouteInput),
        "notification.read" => bare!("notification.read"),
        "order.create" => with!("order.create", OrderInput),
        "order.cancel" => with!("order.cancel", ReasonInput),
        "result.acknowledge" => bare!("result.acknowledge"),
        "result.resolve" => with!("result.resolve", ResultResolveInput),
        "result.take" => bare!("result.take"),
        "specimen.collect" => with!("specimen.collect", CollectInput),
        "specimen.receive" => with!("specimen.receive", ReceiveInput),
        "specimen.reject" => with!("specimen.reject", ReasonInput),
        "result.record" => with!("result.record", ReportInput),
        "result.update" => with!("result.update", ReportUpdate),
        "result.verify" => bare!("result.verify"),
        "prescription.draft" => with!("prescription.draft", PrescriptionInput),
        "prescription.update" => with!("prescription.update", PrescriptionContent),
        "prescription.freeze" => bare!("prescription.freeze"),
        "prescription.issue" => with!("prescription.issue", IssueInput),
        "prescription.cancel" => with!("prescription.cancel", ReasonInput),
        "facility.configure" => with!("facility.configure", FacilityInput),
        "unit.create" => with!("unit.create", UnitInput),
        "unit.update" => with!("unit.update", UnitUpdate),
        "service.create" => with!("service.create", ServiceInput),
        "service.update" => with!("service.update", ServiceUpdate),
        "member.invite" => with!("member.invite", InviteInput),
        "member.respond" => with!("member.respond", RespondInput),
        "member.status" => with!("member.status", StatusInput),
        "member.privileges" => with!("member.privileges", PrivilegeInput),
        "member.duty" => with!("member.duty", DutyInput),
        "member.review" => with!("member.review", CredentialReviewInput),
        "coverage.accept" => bare!("coverage.accept"),
        other => return Err(AppError::internal(format!("unknown action {other}"))),
    })
}

/// A command from JSON, as the HTTP routes would build it (key, target and version given).
pub fn build(
    action: &str,
    key: &str,
    payload: &Value,
    target: Option<&str>,
    version: Option<i32>,
) -> AppResult<Command> {
    let (action, parsed) = parse_input(action, payload)?;
    let mut command = Command::new(action, key);
    if let Some((input, dump)) = parsed {
        command.input = Some(input);
        command.payload = dump;
    }
    command.target_id = target.map(str::to_string);
    command.expected_version = version;
    Ok(command)
}
