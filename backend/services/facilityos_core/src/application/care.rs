//! Follow-up tasks and accepted same-facility handoff.

use super::commands::Context;
use super::escalation::settle;
use super::inputs::{EvidenceInput, HandoffInput, TaskInput};
use super::orders::transfer_work;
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

pub async fn offer_handoff(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<HandoffInput>()?;
    let scope: Scope = c.load_target().await?;
    require(
        scope.holder_id == c.member.id && scope.ended_at.is_none(),
        "responsibility_unavailable",
        409,
    )?;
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
    )?;
    let receiver: Membership = c.load(&p.receiver_id).await?;
    eligible(&receiver, c.at)?;
    require(
        receiver.role == "clinician"
            && receiver.id != c.member.id
            && receiver.service == scope.service
            && receiver.privileges.iter().any(|a| a == "handoff.accept"),
        "receiver_ineligible",
        403,
    )?;
    let handoff = Handoff {
        facility_id: scope.facility_id.clone(),
        patient_id: scope.patient_id.clone(),
        visit_id: scope.visit_id.clone(),
        scope_id: scope.id.clone(),
        scope_version: scope.version,
        sender_id: c.member.id.clone(),
        receiver_id: p.receiver_id.clone(),
        summary: p.summary.clone(),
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
    scope.holder_id = c.member.id.clone();
    c.change(&mut scope).await?;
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
            c.change(&mut task).await?;
        }
    }
    let receiver = c.member.id.clone();
    transfer_work(c, &handoff.sender_id, &receiver, Some(&scope.visit_id)).await?;
    handoff.status = "accepted".into();
    handoff.accepted_at = Some(c.at);
    c.change(&mut handoff).await?;
    Ok(handoff.into())
}
