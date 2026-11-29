//! Overdue waiting and continuing work raised to its service; ownership never moves here.

use std::collections::HashMap;

use serde_json::{json, Value};

use super::commands::Context;
use super::inputs::AcknowledgeInput;
use super::notifications::{notify, Source};
use super::queries::{prepare, time_cursor, time_position};
use crate::canonical::digest;
use crate::domain::administration::Service;
use crate::domain::escalation::*;
use crate::domain::orders::ResultReview;
use crate::domain::policies::Actor;
use crate::domain::records::*;
use crate::error::{require, AppResult};
use crate::infrastructure::db::Uow;
use crate::infrastructure::security::unique_in_order;
use crate::services::Workspace;
use crate::time::{now, Timestamp};

pub const MAX_RECIPIENTS: usize = 50;
/// The worker beats about once a second; this long without one means timers are not running.
pub const TIMER_STALE_SECONDS: f64 = 120.0;

/// Whether escalation timers are running. Without them nothing new is raised.
pub async fn timers(uow: &mut Uow) -> AppResult<Value> {
    let last = uow.heartbeat("timers").await?;
    let running = last.is_some_and(|beat| now().seconds_since(&beat) < TIMER_STALE_SECONDS);
    Ok(json!({"running": running, "last_beat_at": last}))
}

fn source(escalation: &Escalation) -> Source<'_> {
    Source {
        kind: "escalation",
        id: &escalation.id,
        facility_id: &escalation.facility_id,
        service: &escalation.service,
    }
}

/// Tell on-duty clinical staff of the service, and the accountable owner, to look.
pub async fn announce(
    uow: &mut Uow,
    escalation: &Escalation,
    extra: &[String],
    at: Timestamp,
    category: &str,
) -> AppResult<()> {
    let staff: Vec<Membership> = uow
        .find(&[
            ("facility_id", escalation.facility_id.to_sql()),
            ("service", escalation.service.to_sql()),
            ("active", true.to_sql()),
            ("on_duty", true.to_sql()),
        ])
        .await?;
    let recipients: Vec<String> = staff
        .into_iter()
        .filter(|m| matches!(m.role.as_str(), "clinician" | "nurse"))
        .map(|m| m.id)
        .take(MAX_RECIPIENTS)
        .chain(extra.iter().cloned())
        .collect();
    for recipient in unique_in_order(recipients) {
        notify(uow, &source(escalation), &recipient, category, at, None).await?;
    }
    Ok(())
}

/// Patient, visit, service, accountable owner and breach time of an escalation subject.
type Subject = (
    String,
    String,
    String,
    Option<String>,
    Option<(Timestamp, Option<i32>)>,
);

/// Timer transition. The condition is rechecked under the patient lock before it is recorded.
pub async fn open_escalation(
    pool: &sqlx::PgPool,
    actor: &Actor,
    subject_kind: &str,
    subject_id: &str,
) -> AppResult<bool> {
    let mut uow = Uow::begin(pool, None).await?;
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    let kind = match subject_kind {
        "visit_waiting" => "visit",
        "task_overdue" => "task",
        _ => "result_review",
    };
    let first = uow.get_any(kind, subject_id).await?;
    require(
        first.facility_id() == actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    uow.lock_patient(first.patient_id().unwrap_or_default(), &actor.facility_id)
        .await?;
    let (patient_id, visit_id, service, owner, due): Subject = match kind {
        "task" => {
            let task: Task = uow.get(subject_id).await?;
            let due = task_due(&task).map(|d| (d, None));
            (
                task.patient_id,
                task.visit_id,
                task.service,
                Some(task.owner_id),
                due,
            )
        }
        "result_review" => {
            // A result nobody acknowledged within the time the requesting service configured.
            let review: ResultReview = uow.get(subject_id).await?;
            let services = uow
                .services_by_code(&actor.facility_id, &review.service, false)
                .await?;
            let minutes = services.first().and_then(|s| s.result_limit_minutes);
            let due = match minutes {
                Some(m) if review.status == "open" && m != 0 => {
                    Some((review.created_at.plus_minutes(m as i64), Some(m)))
                }
                _ => None,
            };
            (
                review.patient_id,
                review.visit_id,
                review.service,
                Some(review.owner_id),
                due,
            )
        }
        _ => {
            let visit: Visit = uow.get(subject_id).await?;
            let services = uow
                .services_by_code(&actor.facility_id, &visit.service, true)
                .await?;
            let limit = services
                .first()
                .and_then(|s| s.waiting_limit(waiting_class(&visit)));
            let due = waiting_due(&visit, limit).map(|(at, m)| (at, Some(m as i32)));
            (
                visit.patient_id.clone(),
                visit.id.clone(),
                visit.service.clone(),
                None,
                due,
            )
        }
    };
    let at = now();
    let Some((due_at, minutes)) = due.filter(|(due_at, _)| *due_at <= at) else {
        uow.commit().await?;
        return Ok(false);
    };
    if uow
        .exists::<Escalation>(&[
            ("subject_kind", subject_kind.to_sql()),
            ("subject_id", subject_id.to_sql()),
        ])
        .await?
    {
        uow.commit().await?;
        return Ok(false);
    }
    let escalation = Escalation {
        facility_id: actor.facility_id.clone(),
        patient_id,
        visit_id,
        service,
        subject_kind: subject_kind.into(),
        subject_id: subject_id.into(),
        due_at,
        limit_minutes: minutes,
        opened_at: at,
        ..Default::default()
    };
    uow.insert(&escalation).await?;
    let extra: Vec<String> = owner.into_iter().collect();
    announce(&mut uow, &escalation, &extra, at, "escalation_opened").await?;
    let hash =
        digest(&json!({"subject": subject_id, "kind": subject_kind, "due_at": due_at.py_str()}));
    uow.commit_effect(
        actor,
        "escalation.open",
        &format!("{subject_kind}-{subject_id}"),
        &hash,
        &AnyRecord::of(&escalation),
        at,
    )
    .await?;
    uow.commit().await?;
    Ok(true)
}

/// Timer transition: nobody acknowledged in the configured time, so raise it further.
pub async fn raise_escalation(
    pool: &sqlx::PgPool,
    actor: &Actor,
    escalation_id: &str,
) -> AppResult<bool> {
    let mut uow = Uow::begin(pool, None).await?;
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    let first: Escalation = uow.get(escalation_id).await?;
    require(
        first.facility_id == actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    uow.lock_patient(&first.patient_id, &actor.facility_id)
        .await?;
    let mut escalation: Escalation = uow.get(escalation_id).await?;
    let services: Vec<Service> = uow
        .services_by_code(&actor.facility_id, &escalation.service, false)
        .await?;
    let minutes = services.first().and_then(|s| s.escalation_after_minutes);
    let at = now();
    let due = match minutes {
        Some(m) if m != 0 => at.seconds_since(&escalation.opened_at) >= (m as f64) * 60.0,
        _ => false,
    };
    if escalation.status != "open"
        || escalation.level != 1
        || escalation.acknowledged_at.is_some()
        || !due
    {
        uow.commit().await?;
        return Ok(false);
    }
    let mut lead = None;
    if let Some(lead_id) = services.first().and_then(|s| s.escalation_lead_id.clone()) {
        lead = Some(uow.get::<Membership>(&lead_id).await?);
    }
    // A lead who cannot currently act is not a destination; administration is told instead.
    let routed = lead
        .as_ref()
        .filter(|l| l.active && l.service == escalation.service)
        .map(|l| l.id.clone());
    escalation.level = 2;
    escalation.escalated_at = Some(at);
    escalation.escalated_to = routed.clone();
    escalation.version += 1;
    uow.update(&escalation).await?;
    match &routed {
        Some(lead_id) => {
            notify(
                &mut uow,
                &source(&escalation),
                lead_id,
                "escalation_raised",
                at,
                None,
            )
            .await?
        }
        None => {
            let admins: Vec<Membership> = uow
                .find(&[
                    ("facility_id", actor.facility_id.to_sql()),
                    ("role", "administrator".to_sql()),
                    ("active", true.to_sql()),
                ])
                .await?;
            for admin in admins {
                notify(
                    &mut uow,
                    &source(&escalation),
                    &admin.id,
                    "escalation_unrouted",
                    at,
                    None,
                )
                .await?;
            }
        }
    }
    let hash = digest(&json!({"escalation": escalation.id, "level": 2}));
    uow.commit_effect(
        actor,
        "escalation.raise",
        &format!("raise-{}", escalation.id),
        &hash,
        &AnyRecord::of(&escalation),
        at,
    )
    .await?;
    uow.commit().await?;
    Ok(true)
}

/// Close the escalation in the transaction that ends the overdue condition.
pub async fn settle(
    c: &mut Context<'_>,
    subject_kind: &str,
    subject_id: &str,
    resolution: &str,
) -> AppResult<()> {
    let open: Vec<Escalation> = c
        .uow
        .find(&[
            ("subject_kind", subject_kind.to_sql()),
            ("subject_id", subject_id.to_sql()),
            ("status", "open".to_sql()),
        ])
        .await?;
    for mut escalation in open {
        escalation.status = "resolved".into();
        escalation.resolved_at = Some(c.at);
        escalation.resolution = resolution.into();
        c.change(&mut escalation).await?;
    }
    Ok(())
}

/// A named member records that they have seen it. This is not acceptance of the work.
pub async fn acknowledge(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<AcknowledgeInput>()?;
    let mut escalation: Escalation = c.load_target().await?;
    require(escalation.status == "open", "escalation_resolved", 409)?;
    require(
        escalation.acknowledged_by.is_none(),
        "escalation_already_acknowledged",
        409,
    )?;
    escalation.acknowledged_by = Some(c.member.id.clone());
    escalation.acknowledged_at = Some(c.at);
    escalation.acknowledgement_note = p.note.clone();
    c.change(&mut escalation).await?;
    Ok(escalation.into())
}

pub async fn inbox(ws: &Workspace, after: Option<&str>, limit: usize) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, "inbox.read").await?;
    let rows = uow
        .escalation_page(
            &actor.facility_id,
            &member.service,
            time_position(after)?,
            limit as i64 + 1,
        )
        .await?;
    let mut names: HashMap<String, String> = HashMap::new();
    let mut items = Vec::new();
    for row in rows.iter().take(limit) {
        let patient: Patient = uow.get(&row.patient_id).await?;
        for id in [row.acknowledged_by.as_ref(), row.escalated_to.as_ref()]
            .into_iter()
            .flatten()
        {
            if !names.contains_key(id) {
                let m: Membership = uow.get(id).await?;
                names.insert(id.clone(), m.display_name);
            }
        }
        let name = |id: &Option<String>| id.as_ref().and_then(|i| names.get(i).cloned());
        let mut item = public(row);
        item["acknowledged_by_name"] = json!(name(&row.acknowledged_by));
        item["escalated_to_name"] = json!(name(&row.escalated_to));
        item["patient"] = json!({"id": patient.id, "mrn": patient.mrn});
        item["visit"] = Value::Null;
        item["task"] = Value::Null;
        item["review"] = Value::Null;
        match row.subject_kind.as_str() {
            "result_unacknowledged" => {
                // A colleague sees that a result waits and who owns it, never its values.
                let review: ResultReview = uow.get(&row.subject_id).await?;
                if !names.contains_key(&review.owner_id) {
                    let m: Membership = uow.get(&review.owner_id).await?;
                    names.insert(review.owner_id.clone(), m.display_name);
                }
                item["review"] = json!({
                    "id": review.id,
                    "version": review.version,
                    "critical": review.critical,
                    "owner_name": names.get(&review.owner_id),
                    "mine": review.owner_id == member.id,
                });
            }
            "visit_waiting" => {
                // The same waiting projection this service already reads in its queue.
                let visit: Visit = uow.get(&row.subject_id).await?;
                item["patient"]["display_name"] = json!(patient.display_name);
                item["visit"] = json!({
                    "id": visit.id,
                    "acuity": visit.acuity,
                    "arrival_mode": visit.arrival_mode,
                    "registered_at": visit.registered_at,
                });
            }
            _ => {
                // Enough to reach the accountable owner; no task or chart content.
                let task: Task = uow.get(&row.subject_id).await?;
                if !names.contains_key(&task.owner_id) {
                    let m: Membership = uow.get(&task.owner_id).await?;
                    names.insert(task.owner_id.clone(), m.display_name);
                }
                item["task"] = json!({
                    "id": task.id,
                    "due_at": task.due_at,
                    "owner_name": names.get(&task.owner_id),
                    "mine": task.owner_id == member.id,
                });
            }
        }
        items.push(item);
    }
    let timers = timers(&mut uow).await?;
    uow.commit().await?;
    let next =
        (rows.len() > limit).then(|| time_cursor(&rows[limit - 1].due_at, &rows[limit - 1].id));
    Ok(json!({"items": items, "next_cursor": next, "timers": timers}))
}

/// Counts for administration, so an unseen service inbox is visible without patient data.
pub async fn summary(ws: &Workspace) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    prepare(&mut uow, &ws.actor, "workforce.read").await?;
    let timers = timers(&mut uow).await?;
    let counts = uow.escalation_counts(&ws.actor.facility_id).await?;
    uow.commit().await?;
    Ok(json!({
        "timers": timers,
        "items": counts
            .into_iter()
            .map(|(service, total, acknowledged, oldest, raised, unrouted)| json!({
                "service": service,
                "open": total,
                "unacknowledged": total - acknowledged,
                "oldest_due_at": oldest,
                "raised": raised,
                // Raised with no service lead able to receive it.
                "unrouted": unrouted,
            }))
            .collect::<Vec<_>>(),
    }))
}
