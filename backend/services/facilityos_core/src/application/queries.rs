//! Audited reads. Every read reauthorizes the live membership and records its purpose.

use serde_json::{json, Map, Value};

use super::access::require_resource_access;
use super::chart::summary;
use crate::domain::administration::{Service, Unit};
use crate::domain::frontdoor::{IdentityReview, Triage};
use crate::domain::orders::{LabResult, Order, ResultReview, Specimen};
use crate::domain::policies::{authorize, is_clinical, is_eligible, Actor};
use crate::domain::prescribing::{IssuedPrescription, Prescription, PrescriptionIntent};
use crate::domain::records::*;
use crate::domain::scheduling::VisitRoute;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::Workspace;
use crate::time::{now, Timestamp};

pub const VISIT_PAGE: usize = 20;

/// Check authority, take the shared facility lock, reauthorize and audit the read.
pub async fn prepare(uow: &mut Uow, actor: &Actor, action: &str) -> AppResult<Membership> {
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    uow.lock_memberships(std::slice::from_ref(&actor.membership_id))
        .await?;
    let member: Membership = uow.get(&actor.membership_id).await?;
    authorize(&member, actor, action, now())?;
    uow.audit_read(actor, action, &actor.facility_id, actor.epoch, None)
        .await?;
    Ok(member)
}

/// `{"items": [...], "next_cursor": ...}` over `limit + 1` scanned rows.
pub fn page<T>(
    rows: &[T],
    limit: usize,
    item: impl Fn(&T) -> Value,
    cursor: impl Fn(&T) -> String,
) -> Value {
    let next = (rows.len() > limit).then(|| cursor(&rows[limit - 1]));
    json!({"items": rows.iter().take(limit).map(item).collect::<Vec<_>>(), "next_cursor": next})
}

/// `"<isoformat>~<id>"` positions of time-ordered lists.
pub fn time_cursor(at: &Timestamp, id: &str) -> String {
    format!("{}~{id}", at.isoformat())
}

pub fn time_position(value: Option<&str>) -> AppResult<Option<(Timestamp, String)>> {
    let Some(value) = value.filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let (moment, id) = value.split_once('~').unwrap_or((value, ""));
    let at = Timestamp::parse(moment).ok_or(AppError::rule("invalid_cursor", 422))?;
    Ok(Some((at, id.to_string())))
}

pub async fn identity(ws: &Workspace) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    let member: Membership = uow.get(&actor.membership_id).await?;
    authorize(&member, actor, "membership.read", now())?;
    uow.commit().await?;
    Ok(json!({
        "id": member.id,
        "role": member.role,
        "service": member.service,
        "privileges": member.privileges,
        "version": member.version,
        "status": member.status,
        "display_name": member.display_name,
        "on_duty": member.on_duty && (!is_clinical(&member.role) || is_eligible(&member, now())),
        "credential_status": member.credential_status,
    }))
}

pub async fn patients(ws: &Workspace, after: Option<&str>, limit: usize) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, &ws.actor, "patient.list").await?;
    let rows = uow.patient_page(&member, after, limit as i64 + 1).await?;
    uow.commit().await?;
    let mut result = page(&rows, limit, public, |p| p.id.clone());
    result["freshness"] = json!({"authority": ws.actor.authority_id, "read_at": now().isoformat()});
    Ok(result)
}

/// Name related records by MRN: merged ones share this view, open ones do not yet.
pub async fn identity_notice(uow: &mut Uow, patient: &Patient) -> AppResult<Value> {
    let reviews: Vec<IdentityReview> = uow
        .identity_reviews(&patient.id, &patient.facility_id)
        .await?;
    let mut related = Vec::new();
    for review in reviews {
        if review.status == "distinct" {
            continue;
        }
        let other_id = if review.patient_id == patient.id {
            &review.candidate_id
        } else {
            &review.patient_id
        };
        let other: Patient = uow.get(other_id).await?;
        related.push(json!({"status": review.status, "mrn": other.mrn}));
    }
    Ok(json!({"record_status": patient.record_status, "related_records": related}))
}

pub fn visit_cursor(visit: &Visit) -> String {
    time_cursor(&visit.registered_at, &visit.id)
}

/// Records of one visit for the chart projection, as `(kind, chart key)` pairs.
const CHART_KINDS: &[(&str, &str)] = &[
    ("triage", "triage"),
    ("visit_route", "routes"),
    ("order", "orders"),
    ("specimen", "specimens"),
    ("lab_result", "results"),
    ("result_review", "result_reviews"),
    ("prescription", "prescriptions"),
    ("issued_prescription", "issued_prescriptions"),
    ("observation", "observations"),
    ("scope", "scopes"),
    ("task", "tasks"),
    ("encounter", "encounters"),
    ("draft", "drafts"),
    ("signed_note", "signed_notes"),
];

/// Nursing sees these kinds of a visit; never notes, drafts or encounter documentation.
const NURSE_KINDS: &[&str] = &[
    "observation",
    "scope",
    "triage",
    "visit_route",
    "order",
    "specimen",
    "lab_result",
    "prescription",
    "issued_prescription",
];

async fn visit_records(
    uow: &mut Uow,
    kind: &str,
    visit_id: &str,
    facility_id: &str,
    nurse: bool,
) -> AppResult<Vec<Value>> {
    let filters = [
        ("visit_id", visit_id.to_sql()),
        ("facility_id", facility_id.to_sql()),
    ];
    macro_rules! rows {
        ($T:ty) => {{
            let rows: Vec<$T> = uow.find(&filters).await?;
            rows.iter().map(public).collect::<Vec<Value>>()
        }};
    }
    Ok(match kind {
        "triage" => rows!(Triage),
        "visit_route" => rows!(VisitRoute),
        "order" => rows!(Order),
        "specimen" => rows!(Specimen),
        "lab_result" => rows!(LabResult),
        "result_review" => rows!(ResultReview),
        "prescription" => {
            let rows: Vec<Prescription> = uow.find(&filters).await?;
            // Nursing sees what was issued or withdrawn, never an unissued draft.
            rows.iter()
                .filter(|r| !nurse || r.status != "draft")
                .map(public)
                .collect()
        }
        "issued_prescription" => rows!(IssuedPrescription),
        "observation" => rows!(Observation),
        "scope" => rows!(Scope),
        "task" => rows!(Task),
        "encounter" => rows!(Encounter),
        "draft" => rows!(Draft),
        "signed_note" => rows!(SignedNote),
        _ => vec![],
    })
}

/// One visit's records plus the longitudinal summary; older visits are paged.
pub async fn chart(ws: &Workspace, patient_id: &str, visit_id: Option<&str>) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, "chart.read").await?;
    let patient: Patient = uow.get(patient_id).await?;
    require(
        patient.facility_id == actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    uow.lock_patient(patient_id, &actor.facility_id).await?;
    authorize(&member, actor, "chart.read", now())?;
    let patient: Patient = uow.get(patient_id).await?;
    let mut visits = uow
        .recent_visits(&member, patient_id, None, VISIT_PAGE as i64 + 1)
        .await?;
    require(!visits.is_empty(), "resource_unavailable", 404)?;
    let more = visits.len() > VISIT_PAGE;
    visits.truncate(VISIT_PAGE);
    let mut selected = visits[0].clone();
    if let Some(visit_id) = visit_id {
        // An older visit beyond the first page is selectable while it stays authorized.
        let found = uow
            .accessible_visits(&member, patient_id, None, Some(visit_id))
            .await?;
        require(!found.is_empty(), "resource_unavailable", 404)?;
        selected = found[0].clone();
        if visits.iter().all(|v| v.id != selected.id) {
            visits.push(selected.clone());
        }
    }
    let audit_id = uow
        .audit_read(
            actor,
            "chart.read",
            patient_id,
            patient.chart_revision,
            Some(patient_id),
        )
        .await?;
    let structured = summary(&mut uow, patient_id, &actor.facility_id, &visits).await?;
    let identity = identity_notice(&mut uow, &patient).await?;
    let nurse = member.role == "nurse";
    let mut result = Map::new();
    result.insert("structured".into(), structured);
    result.insert("patient".into(), public(&patient));
    result.insert(
        "visits".into(),
        Value::Array(visits.iter().map(public).collect()),
    );
    result.insert(
        "visits_next_cursor".into(),
        if more {
            Value::String(visit_cursor(&visits[VISIT_PAGE - 1]))
        } else {
            Value::Null
        },
    );
    result.insert("visit_id".into(), Value::String(selected.id.clone()));
    result.insert("identity".into(), identity);
    for (kind, key) in CHART_KINDS {
        let rows = if nurse && !NURSE_KINDS.contains(kind) {
            vec![]
        } else {
            visit_records(&mut uow, kind, &selected.id, &actor.facility_id, nurse).await?
        };
        result.insert((*key).into(), Value::Array(rows));
    }
    if let Some(Value::Array(triage)) = result.get_mut("triage") {
        triage.sort_by_key(|t| {
            (
                t["visit_id"].as_str().unwrap_or_default().to_string(),
                t["revision"].as_i64().unwrap_or_default(),
            )
        });
    }
    // Key order as the Python projection (lists before freshness).
    let order = [
        "structured",
        "patient",
        "visits",
        "visits_next_cursor",
        "visit_id",
        "identity",
        "triage",
        "routes",
        "orders",
        "specimens",
        "results",
        "result_reviews",
        "prescriptions",
        "issued_prescriptions",
        "observations",
        "encounters",
        "drafts",
        "signed_notes",
        "tasks",
        "scopes",
    ];
    let mut ordered = Map::new();
    for key in order {
        if let Some(value) = result.remove(key) {
            ordered.insert(key.into(), value);
        }
    }
    ordered.insert(
        "freshness".into(),
        json!({
            "audit_id": audit_id,
            "chart_revision": patient.chart_revision,
            "authority": actor.authority_id,
            "read_at": now().isoformat(),
        }),
    );
    uow.commit().await?;
    Ok(Value::Object(ordered))
}

pub async fn visits(
    ws: &Workspace,
    patient_id: &str,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, &ws.actor, "visit.list").await?;
    let position = time_position(after)?;
    let rows = uow
        .recent_visits(&member, patient_id, position, limit as i64 + 1)
        .await?;
    uow.commit().await?;
    Ok(page(&rows, limit, public, visit_cursor))
}

pub async fn work(ws: &Workspace, after: Option<&str>, limit: usize) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, &ws.actor, "work.read").await?;
    let rows = uow.work_page(&member, after, limit as i64 + 1).await?;
    let handoffs: Vec<Handoff> = uow
        .find(&[
            ("receiver_id", member.id.to_sql()),
            ("facility_id", member.facility_id.to_sql()),
            ("status", "offered".to_sql()),
        ])
        .await?;
    let outgoing = uow.outgoing_handoffs(&member).await?;
    let mut incoming_items = Vec::new();
    let mut outgoing_items = Vec::new();
    for (records, items) in [
        (&handoffs, &mut incoming_items),
        (&outgoing, &mut outgoing_items),
    ] {
        for handoff in records {
            let scope: Scope = uow.get(&handoff.scope_id).await?;
            if scope.ended_at.is_some()
                || scope.holder_id != handoff.sender_id
                || (handoff.status == "offered" && scope.version != handoff.scope_version)
            {
                continue;
            }
            let patient: Patient = uow.get(&handoff.patient_id).await?;
            let sender: Membership = uow.get(&handoff.sender_id).await?;
            let receiver: Membership = uow.get(&handoff.receiver_id).await?;
            let mut item = public(handoff);
            item["patient"] = json!({"display_name": patient.display_name, "mrn": patient.mrn});
            item["sender_name"] = json!(sender.display_name);
            item["receiver_name"] = json!(receiver.display_name);
            items.push(item);
        }
    }
    uow.commit().await?;
    let next = (rows.len() > limit).then(|| rows[limit - 1].id.clone());
    Ok(json!({
        "items": rows.iter().take(limit).map(public).collect::<Vec<_>>(),
        "handoffs": incoming_items,
        "outgoing_handoffs": outgoing_items,
        "next_cursor": next,
    }))
}

pub async fn roster(
    ws: &Workspace,
    service: Option<&str>,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, &ws.actor, "visit.list").await?;
    let rows = uow
        .roster_page(&member.facility_id, service, after, limit as i64 + 1)
        .await?;
    let units: Vec<Unit> = uow
        .find(&[
            ("facility_id", member.facility_id.to_sql()),
            ("active", true.to_sql()),
        ])
        .await?;
    let services: Vec<Service> = uow
        .find(&[
            ("facility_id", member.facility_id.to_sql()),
            ("active", true.to_sql()),
        ])
        .await?;
    uow.commit().await?;
    let at = now();
    let unit_ids: Vec<&str> = units.iter().map(|u| u.id.as_str()).collect();
    Ok(json!({
        "services": services
            .iter()
            .filter(|s| unit_ids.contains(&s.unit_id.as_str()))
            .map(|s| json!({"code": s.code, "display_name": s.display_name}))
            .collect::<Vec<_>>(),
        "items": rows
            .iter()
            .take(limit)
            .filter(|r| is_eligible(r, at))
            .map(|r| json!({
                "id": r.id,
                "role": r.role,
                "service": r.service,
                "practitioner_id": r.practitioner_id,
                "display_name": r.display_name,
                "privileges": r.privileges,
            }))
            .collect::<Vec<_>>(),
        // Follows scanned rows, so a page may be short after eligibility filtering.
        "next_cursor": (rows.len() > limit).then(|| rows[limit - 1].id.clone()),
    }))
}

/// A committed operation, after the same live checks as a retry of its command.
pub async fn operation(ws: &Workspace, id: &str) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let (action, patient_id, response) = uow.operation(actor, id).await?;
    let member = prepare(&mut uow, actor, &action).await?;
    if let Some(patient_id) = &patient_id {
        uow.lock_patient(patient_id, &actor.facility_id).await?;
    }
    authorize(&member, actor, &action, now())?;
    let resource = &response["resource"];
    let kind = resource["type"].as_str().unwrap_or_default();
    let record = uow
        .get_any(kind, resource["id"].as_str().unwrap_or_default())
        .await?;
    if action == "chart.review" {
        authorize(
            &member,
            actor,
            &format!("{}.record", record.str("section").unwrap_or_default()),
            now(),
        )?;
    }
    require_resource_access(&mut uow, &member, &action, &record, false).await?;
    uow.commit().await?;
    Ok(response)
}

/// The frozen payload hash the institution signs, for the intent's own author in scope.
pub async fn signing_material(
    ws: &Workspace,
    action: &str,
    kind: &str,
    id: &str,
) -> AppResult<String> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, action).await?;
    let (facility_id, author_id, visit_id, payload_hash) = match kind {
        "sign_intent" => {
            let intent: SignIntent = uow.get(id).await?;
            (
                intent.facility_id,
                intent.author_id,
                intent.visit_id,
                intent.payload_hash,
            )
        }
        _ => {
            let intent: PrescriptionIntent = uow.get(id).await?;
            (
                intent.facility_id,
                intent.author_id,
                intent.visit_id,
                intent.payload_hash,
            )
        }
    };
    require(
        facility_id == actor.facility_id && author_id == member.id,
        "resource_unavailable",
        404,
    )?;
    let scopes = uow
        .exists::<Scope>(&[
            ("visit_id", visit_id.to_sql()),
            ("holder_id", member.id.to_sql()),
            ("ended_at", null()),
        ])
        .await?;
    require(scopes, "resource_unavailable", 404)?;
    uow.commit().await?;
    Ok(payload_hash)
}
