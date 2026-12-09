//! Live resource guards shared by command retries and operation lookups.

use crate::domain::orders::Order;
use crate::domain::records::{null, AnyRecord, Membership, Scope, ToSql, Visit};
use crate::domain::scheduling::VisitRoute;
use crate::error::{require, AppResult};
use crate::infrastructure::db::Uow;

pub const LAB_ACTIONS: &[&str] = &[
    "specimen.collect",
    "specimen.receive",
    "specimen.reject",
    "result.record",
    "result.update",
    "result.verify",
];

pub const SCOPE_ACTIONS: &[&str] = &[
    "prescription.draft",
    "prescription.update",
    "prescription.freeze",
    "prescription.issue",
    "prescription.cancel",
    "order.create",
    "encounter.start",
    "note.edit",
    "note.update",
    "note.freeze",
    "note.sign",
    "task.create",
    "handoff.offer",
    "visit.complete",
];

const CHART_ACTIONS: &[&str] = &[
    "observation.record",
    "allergy.record",
    "medication.record",
    "history.record",
    "condition.record",
    "chart.review",
];

async fn visit_of(uow: &mut Uow, record: &AnyRecord) -> AppResult<Visit> {
    match record.typed::<Visit>() {
        Some(visit) => Ok(visit),
        None => {
            uow.get::<Visit>(record.str("visit_id").unwrap_or_default())
                .await
        }
    }
}

fn open(visit: &Visit) -> bool {
    matches!(visit.status.as_str(), "registered" | "active")
}

pub async fn require_resource_access(
    uow: &mut Uow,
    member: &Membership,
    action: &str,
    record: &AnyRecord,
    scope_required: bool,
) -> AppResult<()> {
    require(
        record.facility_id() == member.facility_id,
        "resource_unavailable",
        404,
    )?;
    let mut owns = scope_required || SCOPE_ACTIONS.contains(&action);
    if CHART_ACTIONS.contains(&action) {
        if member.role == "nurse" {
            let visit = visit_of(uow, record).await?;
            require(
                open(&visit) && visit.service == member.service,
                "resource_unavailable",
                404,
            )?;
        } else {
            owns = true;
        }
    }
    if matches!(action, "triage.record" | "visit.claim" | "visit.close")
        && member.role != "registrar"
    {
        let visit = visit_of(uow, record).await?;
        require(visit.service == member.service, "resource_unavailable", 404)?;
        if action == "triage.record" {
            require(open(&visit), "resource_unavailable", 404)?;
        }
        // The first claim precedes ownership; a replay must retain live scope.
        owns = action == "visit.claim" && visit.status != "registered";
    }
    if action == "visit.route" && member.role != "registrar" {
        // After routing, the visit is in the other service; the sender keeps its own receipt.
        let sent = uow
            .exists::<VisitRoute>(&[
                ("visit_id", record.id().to_sql()),
                ("routed_by", member.id.to_sql()),
            ])
            .await?;
        require(
            record.str("service") == Some(member.service.as_str()) || sent,
            "resource_unavailable",
            404,
        )?;
    }
    if LAB_ACTIONS.contains(&action) {
        let order = match record.typed::<Order>() {
            Some(order) => order,
            None => {
                uow.get::<Order>(record.str("order_id").unwrap_or_default())
                    .await?
            }
        };
        match member.role.as_str() {
            "lab_technician" => require(
                order.performing_service == member.service,
                "resource_unavailable",
                404,
            )?,
            "nurse" => {
                let visit: Visit = uow.get(&order.visit_id).await?;
                require(
                    open(&visit) && visit.service == member.service,
                    "resource_unavailable",
                    404,
                )?;
            }
            _ => owns = true,
        }
    }
    if matches!(
        action,
        "order.cancel" | "result.acknowledge" | "result.resolve"
    ) {
        require(
            record.str("owner_id") == Some(member.id.as_str()),
            "resource_unavailable",
            404,
        )?;
    }
    if matches!(action, "result.take" | "escalation.acknowledge") {
        require(
            record.str("service") == Some(member.service.as_str()),
            "resource_unavailable",
            404,
        )?;
    }
    if action == "task.complete" {
        require(
            record.str("owner_id") == Some(member.id.as_str()),
            "resource_unavailable",
            404,
        )?;
        if record.str("status") == Some("completed") {
            let visits = uow
                .accessible_visits(
                    member,
                    record.str("patient_id").unwrap_or_default(),
                    None,
                    None,
                )
                .await?;
            let visit_id = record.str("visit_id").unwrap_or_default();
            require(
                visits.iter().any(|v| v.id == visit_id),
                "resource_unavailable",
                404,
            )?;
        }
    }
    if matches!(action, "handoff.accept" | "handoff.decline") {
        require(
            record.str("receiver_id") == Some(member.id.as_str()),
            "resource_unavailable",
            404,
        )?;
        // The first acceptance precedes ownership; a replay must retain live scope.
        owns = record.str("status") == Some("accepted");
    }
    if owns {
        let visit_id = if record.kind == "visit" {
            record.id()
        } else {
            record.str("visit_id").unwrap_or_default()
        };
        let scopes = uow
            .exists::<Scope>(&[
                ("visit_id", visit_id.to_sql()),
                ("holder_id", member.id.to_sql()),
                ("facility_id", member.facility_id.to_sql()),
                ("ended_at", null()),
            ])
            .await?;
        require(scopes, "resource_unavailable", 404)?;
    }
    Ok(())
}
