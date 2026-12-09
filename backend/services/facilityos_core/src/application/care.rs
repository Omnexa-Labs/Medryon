//! Follow-up tasks and explicitly accepted same-facility service handoff.

use super::administration::enabled_service;
use super::commands::Context;
use super::escalation::settle;
use super::inputs::{EvidenceInput, HandoffInput, ReasonInput, TaskInput};
use super::orders::{move_escalation, open_work, transfer_work};
use crate::domain::policies::eligible;
use crate::domain::records::*;
use crate::error::{require, AppResult};

pub async fn create_task(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<TaskInput>()?;
    let visit: Visit = c.load_target().await?;
    require(
        matches!(visit.status.as_str(), "active" | "completed"),
        "visit_not_available",
        409,
    )?;
    // Initial follow-up remains with the accountable author; reassignment uses handoff.
    let task = Task {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        owner_id: c.member.id.clone(),
        service: c.member.service.clone(),
        title: p.title.clone(),
        due_at: p.due_at.utc(),
        required: p.required,
        ..Default::default()
    };
    c.insert(&task).await?;
    Ok(task.into())
}

pub async fn complete_task(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<EvidenceInput>()?;
    let mut task: Task = c.load_target().await?;
    require(task.owner_id == c.member.id, "resource_unavailable", 404)?;
    require(task.status != "completed", "task_already_completed", 409)?;
    task.status = "completed".into();
    task.completion_evidence = Some(p.evidence.clone());
    task.completed_at = Some(c.at);
    c.change(&mut task).await?;
    settle(c, "task_overdue", &task.id, "task_completed").await?;
    Ok(task.into())
}

async fn documentation_ready(c: &mut Context<'_>, scope: &Scope) -> AppResult<()> {
    let encounters: Vec<Encounter> = c.uow.find(&[("visit_id", scope.visit_id.to_sql())]).await?;
    let drafts = c
        .uow
        .exists::<Draft>(&[
            ("visit_id", scope.visit_id.to_sql()),
            ("status", "draft".to_sql()),
        ])
        .await?;
    // No retained-author completion scope after transfer: do not orphan an unsigned record.
    require(
        !drafts && encounters.iter().all(|e| e.status == "signed"),
        "handoff_documentation_required",
        409,
    )
}

async fn receiver_ready(
    c: &mut Context<'_>,
    scope: &Scope,
    receiver: &Membership,
) -> AppResult<()> {
    eligible(receiver, c.at)?;
    require(
        receiver.role == "clinician"
            && receiver.id != scope.holder_id
            && ["handoff.accept", "encounter.start"]
                .iter()
                .all(|a| receiver.privileges.iter().any(|p| p == a)),
        "receiver_ineligible",
        403,
    )?;
    let facility = c.actor.facility_id.clone();
    enabled_service(&mut c.uow, &facility, &receiver.service).await?;
    let (orders, reviews) = open_work(
        &mut c.uow,
        &facility,
        &scope.holder_id,
        Some(&scope.visit_id),
    )
    .await?;
    let tasks: Vec<Task> = c
        .uow
        .find(&[
            ("visit_id", scope.visit_id.to_sql()),
            ("owner_id", scope.holder_id.to_sql()),
        ])
        .await?;
    let has = |action: &str| receiver.privileges.iter().any(|p| p == action);
    require(
        (tasks.iter().all(|t| t.status == "completed") || has("task.complete"))
            && (orders.is_empty() && reviews.is_empty()
                || has("result.acknowledge") && has("result.resolve")),
        "receiver_pending_work_ineligible",
        403,
    )?;
    let services = c
        .uow
        .services_by_code(&facility, &receiver.service, false)
        .await?;
    if let Some(limit) = services.first().and_then(|s| s.clinician_capacity) {
        require(
            c.uow.active_load(&receiver.id).await? < i64::from(limit),
            "clinician_at_capacity",
            409,
        )?;
    }
    Ok(())
}

pub async fn offer_handoff(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<HandoffInput>()?;
    let scope: Scope = c.load_target().await?;
    require(
        scope.holder_id == c.member.id && scope.ended_at.is_none(),
        "responsibility_unavailable",
        409,
    )?;
    documentation_ready(c, &scope).await?;
    let receiver: Membership = c.load(&p.receiver_id).await?;
    receiver_ready(c, &scope, &receiver).await?;
    let handoff = Handoff {
        facility_id: scope.facility_id.clone(),
        patient_id: scope.patient_id.clone(),
        visit_id: scope.visit_id.clone(),
        scope_id: scope.id.clone(),
        scope_version: scope.version,
        sender_id: c.member.id.clone(),
        receiver_id: p.receiver_id.clone(),
        summary: p.summary.clone(),
        source_service: scope.service.clone(),
        target_service: receiver.service.clone(),
        ..Default::default()
    };
    c.insert(&handoff).await?;
    Ok(handoff.into())
}

pub async fn accept_handoff(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut handoff: Handoff = c.load_target().await?;
    require(
        handoff.receiver_id == c.member.id,
        "resource_unavailable",
        404,
    )?;
    require(handoff.status == "offered", "handoff_not_offered", 409)?;
    let mut scope: Scope = c.load(&handoff.scope_id).await?;
    require(
        scope.version == handoff.scope_version
            && scope.holder_id == handoff.sender_id
            && scope.ended_at.is_none(),
        "responsibility_changed",
        409,
    )?;
    require(
        c.member.service == handoff.target_service,
        "handoff_destination_changed",
        409,
    )?;
    documentation_ready(c, &scope).await?;
    receiver_ready(c, &scope, &c.member.clone()).await?;
    scope.holder_id = c.member.id.clone();
    scope.service = c.member.service.clone();
    c.change(&mut scope).await?;
    let mut visit: Visit = c.load(&scope.visit_id).await?;
    if visit.service != scope.service {
        visit.service = scope.service.clone();
        c.change(&mut visit).await?;
    }
    // Pending work changes owner in the same transaction; completion evidence is preserved.
    let tasks: Vec<Task> = c
        .uow
        .find(&[
            ("visit_id", scope.visit_id.to_sql()),
            ("owner_id", handoff.sender_id.to_sql()),
        ])
        .await?;
    for mut task in tasks {
        if task.status != "completed" {
            task.owner_id = c.member.id.clone();
            task.service = c.member.service.clone();
            c.change(&mut task).await?;
            move_escalation(c, "task_overdue", &task.id, &c.member.clone()).await?;
        }
    }
    let receiver = c.member.id.clone();
    transfer_work(c, &handoff.sender_id, &receiver, Some(&scope.visit_id)).await?;
    handoff.status = "accepted".into();
    handoff.accepted_at = Some(c.at);
    c.change(&mut handoff).await?;
    Ok(handoff.into())
}

pub async fn decline_handoff(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut handoff: Handoff = c.load_target().await?;
    require(
        handoff.receiver_id == c.member.id,
        "resource_unavailable",
        404,
    )?;
    require(handoff.status == "offered", "handoff_not_offered", 409)?;
    handoff.status = "declined".into();
    handoff.declined_at = Some(c.at);
    handoff.decision_reason = p.reason.clone();
    c.change(&mut handoff).await?;
    // Refusal never changes the sender, scope, orders, tasks or signature history.
    Ok(handoff.into())
}
