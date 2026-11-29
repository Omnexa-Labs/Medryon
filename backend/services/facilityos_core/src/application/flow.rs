//! Visits: arrival, responsibility, encounter start and disposition.

use super::administration::enabled_service;
use super::commands::Context;
use super::escalation::settle;
use super::inputs::{CloseInput, DispositionInput, ReceiverInput, VisitInput};
use super::scheduling::require_queue_capacity;
use crate::domain::escalation::waiting_class;
use crate::domain::frontdoor::queue_priority;
use crate::domain::policies::eligible;
use crate::domain::records::*;
use crate::error::{require, AppResult};

pub async fn create_visit(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<VisitInput>()?;
    let facility = c.actor.facility_id.clone();
    enabled_service(&mut c.uow, &facility, &p.service).await?;
    let patient: Patient = c.load(&p.patient_id).await?;
    require(
        patient.record_status == "active",
        "patient_record_duplicate",
        409,
    )?;
    // A repeated check-in is the same waiting arrival, not a second place in the queue.
    let waiting = c
        .uow
        .exists::<Visit>(&[
            ("patient_id", patient.id.to_sql()),
            ("service", p.service.to_sql()),
            ("status", "registered".to_sql()),
        ])
        .await?;
    require(!waiting, "waiting_visit_exists", 409)?;
    require_queue_capacity(
        c,
        &p.service,
        p.arrival_mode == "emergency",
        &p.capacity_override,
    )
    .await?;
    let mut visit = Visit {
        facility_id: patient.facility_id.clone(),
        patient_id: p.patient_id.clone(),
        service: p.service.clone(),
        reason: p.reason.clone(),
        arrival_mode: p.arrival_mode.clone(),
        capacity_override: p.capacity_override.clone(),
        ..Default::default()
    };
    visit.queue_priority = queue_priority(&visit.arrival_mode, None);
    c.insert(&visit).await?;
    Ok(visit.into())
}

pub async fn take_responsibility(
    c: &mut Context<'_>,
    mut visit: Visit,
    receiver: &Membership,
) -> AppResult<Scope> {
    require(visit.status == "registered", "visit_already_assigned", 409)?;
    eligible(receiver, c.at)?;
    require(
        receiver.role == "clinician"
            && receiver.service == visit.service
            && receiver.privileges.iter().any(|p| p == "encounter.start"),
        "receiver_ineligible",
        403,
    )?;
    let existing = c
        .uow
        .exists::<Scope>(&[
            ("visit_id", visit.id.to_sql()),
            ("service", visit.service.to_sql()),
            ("ended_at", null()),
        ])
        .await?;
    require(!existing, "responsibility_already_exists", 409)?;
    let services = c
        .uow
        .services_by_code(&visit.facility_id, &visit.service, false)
        .await?;
    let limit = services.first().and_then(|s| s.clinician_capacity);
    // The receiver's membership row is locked, so concurrent assignments count in turn.
    if let Some(limit) = limit {
        if waiting_class(&visit) != "emergency" {
            require(
                c.uow.active_load(&receiver.id).await? < limit as i64,
                "clinician_at_capacity",
                409,
            )?;
        }
    }
    let scope = Scope {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        service: visit.service.clone(),
        holder_id: receiver.id.clone(),
        ..Default::default()
    };
    c.insert(&scope).await?;
    visit.status = "active".into();
    c.change(&mut visit).await?;
    settle(c, "visit_waiting", &visit.id, "responsibility_accepted").await?;
    Ok(scope)
}

pub async fn assign_visit(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReceiverInput>()?;
    let visit: Visit = c.load_target().await?;
    require(visit.status == "registered", "visit_already_assigned", 409)?;
    let receiver: Membership = c.load(&p.receiver_id).await?;
    Ok(take_responsibility(c, visit, &receiver).await?.into())
}

/// A waiting patient is taken by an eligible clinician of the same service.
pub async fn claim_visit(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let visit: Visit = c.load_target().await?;
    let member = c.member.clone();
    Ok(take_responsibility(c, visit, &member).await?.into())
}

pub async fn close_visit(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<CloseInput>()?;
    let mut visit: Visit = c.load_target().await?;
    // Accepted responsibility ends through the clinician's disposition instead.
    require(visit.status == "registered", "visit_already_assigned", 409)?;
    visit.status = p.outcome.clone();
    visit.disposition = Some(p.reason.clone());
    c.change(&mut visit).await?;
    settle(c, "visit_waiting", &visit.id, "visit_closed").await?;
    Ok(visit.into())
}

pub async fn start_encounter(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let visit: Visit = c.load_target().await?;
    require(visit.status == "active", "visit_not_active", 409)?;
    let scope = c.owns(&visit.id).await?;
    let encounter = Encounter {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        scope_id: scope.id,
        author_id: c.member.id.clone(),
        ..Default::default()
    };
    c.insert(&encounter).await?;
    Ok(encounter.into())
}

pub async fn complete_visit(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<DispositionInput>()?;
    let mut visit: Visit = c.load_target().await?;
    require(visit.status == "active", "visit_not_active", 409)?;
    let encounters: Vec<Encounter> = c.uow.find(&[("visit_id", visit.id.to_sql())]).await?;
    require(
        encounters.iter().any(|e| e.status == "signed")
            && encounters
                .iter()
                .all(|e| matches!(e.status.as_str(), "signed" | "interrupted")),
        "signed_documentation_required",
        409,
    )?;
    let drafts = c
        .uow
        .exists::<Draft>(&[
            ("visit_id", visit.id.to_sql()),
            ("status", "draft".to_sql()),
        ])
        .await?;
    require(!drafts, "unsigned_draft_remains", 409)?;
    // Continuing work retains its named service/individual owner after disposition.
    let tasks: Vec<Task> = c.uow.find(&[("visit_id", visit.id.to_sql())]).await?;
    for task in tasks {
        if task.required && task.status != "completed" {
            let owner: Membership = c.load(&task.owner_id).await?;
            require(
                owner.active && !task.service.is_empty(),
                "continuing_work_unowned",
                409,
            )?;
        }
    }
    visit.status = "completed".into();
    visit.disposition = Some(p.disposition.clone());
    c.change(&mut visit).await?;
    Ok(visit.into())
}
