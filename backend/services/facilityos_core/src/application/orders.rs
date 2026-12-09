//! Orders and owned result review. Fulfilment lives in the laboratory workflow.

use serde_json::{json, Value};

use super::administration::enabled_service;
use super::commands::Context;
use super::escalation::{announce, settle};
use super::frontdoor::summary;
use super::inputs::{OrderInput, ReasonInput, ResultResolveInput};
use super::notifications::{notify, Source};
use super::queries::prepare;
use crate::domain::escalation::Escalation;
use crate::domain::orders::*;
use crate::domain::policies::eligible;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::Workspace;

pub const SUBJECT: &str = "result_unacknowledged";

/// Orders awaiting fulfilment and results awaiting review that a member is accountable for.
pub async fn open_work(
    uow: &mut Uow,
    facility_id: &str,
    member_id: &str,
    visit_id: Option<&str>,
) -> AppResult<(Vec<Order>, Vec<ResultReview>)> {
    let mut filters = vec![
        ("facility_id", facility_id.to_sql()),
        ("owner_id", member_id.to_sql()),
    ];
    if let Some(visit_id) = visit_id {
        filters.push(("visit_id", visit_id.to_sql()));
    }
    let orders: Vec<Order> = uow.find(&filters).await?;
    let reviews: Vec<ResultReview> = uow.find(&filters).await?;
    Ok((
        orders
            .into_iter()
            .filter(|o| OPEN_ORDER.contains(&o.status.as_str()))
            .collect(),
        reviews
            .into_iter()
            .filter(|r| OPEN_REVIEW.contains(&r.status.as_str()))
            .collect(),
    ))
}

/// Accepted responsibility carries pending orders and unreviewed results with it.
pub async fn transfer_work(
    c: &mut Context<'_>,
    sender_id: &str,
    receiver_id: &str,
    visit_id: Option<&str>,
) -> AppResult<()> {
    let facility = c.actor.facility_id.clone();
    let (orders, reviews) = open_work(&mut c.uow, &facility, sender_id, visit_id).await?;
    let receiver: Membership = c.load(receiver_id).await?;
    for mut order in orders {
        order.owner_id = receiver_id.into();
        c.change(&mut order).await?;
    }
    for mut review in reviews {
        review.owner_id = receiver_id.into();
        review.service = receiver.service.clone();
        c.change(&mut review).await?;
        move_escalation(c, SUBJECT, &review.id, &receiver).await?;
    }
    Ok(())
}

/// Keep an unresolved alert visible in the service that now owns the work.
/// Earlier acknowledgements and escalation evidence remain intact.
pub async fn move_escalation(
    c: &mut Context<'_>,
    kind: &str,
    id: &str,
    receiver: &Membership,
) -> AppResult<()> {
    let alerts: Vec<Escalation> = c
        .uow
        .find(&[
            ("subject_kind", kind.to_sql()),
            ("subject_id", id.to_sql()),
            ("status", "open".to_sql()),
        ])
        .await?;
    for mut alert in alerts {
        if alert.service != receiver.service {
            alert.service = receiver.service.clone();
            c.change(&mut alert).await?;
            announce(
                &mut c.uow,
                &alert,
                std::slice::from_ref(&receiver.id),
                c.at,
                "responsibility_transferred",
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn create_order(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<OrderInput>()?;
    let visit: Visit = c.load_target().await?;
    require(visit.status == "active", "visit_not_active", 409)?;
    c.owns(&visit.id).await?;
    let facility = c.actor.facility_id.clone();
    enabled_service(&mut c.uow, &facility, &p.performing_service).await?;
    if let Some(encounter_id) = &p.encounter_id {
        let encounter: Encounter = c.load(encounter_id).await?;
        require(
            encounter.visit_id == visit.id && encounter.author_id == c.member.id,
            "patient_context_mismatch",
            409,
        )?;
    }
    let order = Order {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        category: p.category.clone(),
        test_name: p.test_name.clone(),
        priority: p.priority.clone(),
        clinical_note: p.clinical_note.clone(),
        specimen_type: p.specimen_type.clone(),
        performing_service: p.performing_service.clone(),
        requester_id: c.member.id.clone(),
        requester_service: c.member.service.clone(),
        owner_id: c.member.id.clone(),
        encounter_id: p.encounter_id.clone(),
        code_system: p.code_system.clone(),
        code: p.code.clone(),
        code_version: p.code_version.clone(),
        requested_at: c.at,
        ..Default::default()
    };
    c.insert(&order).await?;
    Ok(order.into())
}

pub async fn cancel_order(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut order: Order = c.load_target().await?;
    // Once the laboratory has the specimen, stopping the work is the laboratory's decision.
    require(
        matches!(order.status.as_str(), "requested" | "collected"),
        "order_not_cancellable",
        409,
    )?;
    order.status = "cancelled".into();
    order.ended_at = Some(c.at);
    order.ended_by = Some(c.member.id.clone());
    order.ended_reason = p.reason.clone();
    c.change(&mut order).await?;
    Ok(order.into())
}

/// The owner records having seen this result version. The review stays open until resolved.
pub async fn acknowledge(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut review: ResultReview = c.load_target().await?;
    require(review.status == "open", "result_review_not_open", 409)?;
    review.status = "acknowledged".into();
    review.acknowledged_by = Some(c.member.id.clone());
    review.acknowledged_at = Some(c.at);
    c.change(&mut review).await?;
    settle(c, SUBJECT, &review.id, "result_acknowledged").await?;
    Ok(review.into())
}

/// Close with the action taken, or an explicit reason why none was needed.
pub async fn resolve(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ResultResolveInput>()?;
    let mut review: ResultReview = c.load_target().await?;
    require(
        OPEN_REVIEW.contains(&review.status.as_str()),
        "result_review_not_open",
        409,
    )?;
    if review.acknowledged_at.is_none() {
        review.acknowledged_by = Some(c.member.id.clone());
        review.acknowledged_at = Some(c.at);
    }
    review.status = "resolved".into();
    review.resolved_by = Some(c.member.id.clone());
    review.resolved_at = Some(c.at);
    review.outcome = p.outcome.clone();
    review.resolution = p.evidence.clone();
    c.change(&mut review).await?;
    settle(c, SUBJECT, &review.id, "result_resolved").await?;
    Ok(review.into())
}

/// An eligible clinician of the service takes over a review that was escalated unanswered.
pub async fn take(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut review: ResultReview = c.load_target().await?;
    require(review.status == "open", "result_review_not_open", 409)?;
    eligible(&c.member, c.at)?;
    require(
        c.member.role == "clinician"
            && c.member.service == review.service
            && c.member.id != review.owner_id,
        "receiver_ineligible",
        403,
    )?;
    let escalated = c
        .uow
        .exists::<Escalation>(&[
            ("subject_kind", SUBJECT.to_sql()),
            ("subject_id", review.id.to_sql()),
            ("status", "open".to_sql()),
        ])
        .await?;
    // Without an open escalation the result belongs to its owner alone.
    require(escalated, "result_review_not_escalated", 409)?;
    review.owner_id = c.member.id.clone();
    c.change(&mut review).await?;
    Ok(review.into())
}

/// Called in the verifying transaction, so a verified result always has an owner.
pub async fn create_review(
    c: &mut Context<'_>,
    order: &Order,
    result: &LabResult,
) -> AppResult<ResultReview> {
    let earlier: Vec<ResultReview> = c.uow.find(&[("order_id", order.id.to_sql())]).await?;
    for mut previous in earlier {
        if OPEN_REVIEW.contains(&previous.status.as_str()) {
            // An acknowledgement of the earlier version does not cover the amendment.
            previous.status = "superseded".into();
            c.change(&mut previous).await?;
            settle(c, SUBJECT, &previous.id, "result_amended").await?;
        }
    }
    // Follow the visit's current accountable service after an accepted transfer.
    // A historical requesting service or an unrelated concurrent scope must not
    // select the recipient of a new result version.
    let visit: Visit = c.load(&order.visit_id).await?;
    let scopes: Vec<Scope> = c
        .uow
        .find(&[
            ("visit_id", order.visit_id.to_sql()),
            ("service", visit.service.to_sql()),
            ("ended_at", null()),
        ])
        .await?;
    let owner_id = scopes
        .first()
        .map(|s| s.holder_id.clone())
        .unwrap_or_else(|| order.owner_id.clone());
    let owner: Membership = c.load(&owner_id).await?;
    let review = ResultReview {
        facility_id: order.facility_id.clone(),
        patient_id: order.patient_id.clone(),
        visit_id: order.visit_id.clone(),
        order_id: order.id.clone(),
        result_id: result.id.clone(),
        result_revision: result.revision,
        critical: result.critical,
        owner_id,
        service: owner.service.clone(),
        created_at: c.at,
        ..Default::default()
    };
    c.insert(&review).await?;
    if result.critical {
        // A critical result is raised to the whole service at once, not after a wait.
        let escalation = Escalation {
            facility_id: order.facility_id.clone(),
            patient_id: order.patient_id.clone(),
            visit_id: order.visit_id.clone(),
            service: review.service.clone(),
            subject_kind: SUBJECT.into(),
            subject_id: review.id.clone(),
            due_at: c.at,
            opened_at: c.at,
            ..Default::default()
        };
        c.insert(&escalation).await?;
        announce(
            &mut c.uow,
            &escalation,
            std::slice::from_ref(&review.owner_id),
            c.at,
            "critical_result",
        )
        .await?;
    } else {
        let source = Source {
            kind: "result_review",
            id: &review.id,
            facility_id: &review.facility_id,
            service: &review.service,
        };
        notify(
            &mut c.uow,
            &source,
            &review.owner_id,
            "result_ready",
            c.at,
            None,
        )
        .await?;
    }
    Ok(review)
}

/// Result reviews the member owns and has not closed.
pub async fn reviews(ws: &Workspace, after: Option<&str>, limit: usize) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, &ws.actor, "result.acknowledge").await?;
    let rows = uow.review_page(&member.id, after, limit as i64 + 1).await?;
    let shown: Vec<&ResultReview> = rows.iter().take(limit).collect();
    let orders = uow
        .get_many::<Order>(&shown.iter().map(|r| r.order_id.clone()).collect::<Vec<_>>())
        .await?;
    let patients = uow
        .get_many::<Patient>(
            &shown
                .iter()
                .map(|r| r.patient_id.clone())
                .collect::<Vec<_>>(),
        )
        .await?;
    uow.commit().await?;
    let mut items = Vec::new();
    for review in shown {
        let order = orders
            .get(&review.order_id)
            .ok_or(AppError::rule("resource_unavailable", 404))?;
        let patient = patients
            .get(&review.patient_id)
            .ok_or(AppError::rule("resource_unavailable", 404))?;
        let mut item = public(review);
        item["test_name"] = json!(order.test_name);
        item["patient"] = summary(patient);
        items.push(item);
    }
    Ok(
        json!({"items": items, "next_cursor": (rows.len() > limit).then(|| rows[limit - 1].id.clone())}),
    )
}
