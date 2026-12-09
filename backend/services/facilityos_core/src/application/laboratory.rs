//! Specimen collection, laboratory reporting and verification.

use serde_json::{json, Value};

use super::commands::Context;
use super::frontdoor::{performer_name, summary};
use super::inputs::{CollectInput, ReasonInput, ReceiveInput, ReportInput, ReportUpdate};
use super::links::random_code;
use super::notifications::{notify, Source};
use super::orders::create_review;
use super::queries::{prepare, time_cursor, time_position};
use crate::domain::frontdoor::casefold;
use crate::domain::orders::*;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::services::Workspace;

pub async fn collect(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<CollectInput>()?;
    let mut order: Order = c.load_target().await?;
    require(
        order.status == "requested",
        "order_not_awaiting_specimen",
        409,
    )?;
    let patient: Patient = c.load(&order.patient_id).await?;
    // The collector states who they collected from; a different patient blocks the specimen.
    require(
        casefold(p.confirmed_mrn.trim()) == casefold(&patient.mrn)
            && casefold(p.confirmed_name.trim()) == casefold(&patient.display_name),
        "patient_identity_mismatch",
        409,
    )?;
    let collected_at = p.collected_at.utc();
    require(collected_at <= c.at, "future_effective_time", 422)?;
    let specimen = Specimen {
        facility_id: order.facility_id.clone(),
        patient_id: order.patient_id.clone(),
        visit_id: order.visit_id.clone(),
        order_id: order.id.clone(),
        specimen_type: if p.specimen_type.is_empty() {
            order.specimen_type.clone()
        } else {
            p.specimen_type.clone()
        },
        accession: format!("{}-{}", c.at.inner().format("%y%m%d"), random_code(7)),
        collected_by: c.member.id.clone(),
        collected_at,
        ..Default::default()
    };
    c.insert(&specimen).await?;
    order.status = "collected".into();
    c.change(&mut order).await?;
    Ok(specimen.into())
}

pub async fn receive(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReceiveInput>()?;
    let mut specimen: Specimen = c.load_target().await?;
    require(
        specimen.status == "collected",
        "specimen_not_collected",
        409,
    )?;
    // The laboratory confirms the label it holds, not the one on the screen.
    require(
        p.accession.trim().to_uppercase() == specimen.accession,
        "specimen_identity_mismatch",
        409,
    )?;
    let mut order: Order = c.load(&specimen.order_id).await?;
    require(
        order.status == "collected",
        "order_not_awaiting_specimen",
        409,
    )?;
    specimen.status = "received".into();
    specimen.received_by = Some(c.member.id.clone());
    specimen.received_at = Some(c.at);
    c.change(&mut specimen).await?;
    order.status = "in_progress".into();
    c.change(&mut order).await?;
    Ok(specimen.into())
}

/// An unusable specimen returns the order to collection with the reason kept.
pub async fn reject(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut specimen: Specimen = c.load_target().await?;
    let mut order: Order = c.load(&specimen.order_id).await?;
    require(
        matches!(specimen.status.as_str(), "collected" | "received")
            && matches!(order.status.as_str(), "collected" | "in_progress"),
        "specimen_not_rejectable",
        409,
    )?;
    let reports: Vec<LabReport> = c
        .uow
        .find(&[
            ("order_id", order.id.to_sql()),
            ("status", "preliminary".to_sql()),
        ])
        .await?;
    for report in reports {
        require(
            report.specimen_id != specimen.id,
            "specimen_has_report",
            409,
        )?;
    }
    specimen.status = "rejected".into();
    specimen.rejected_by = Some(c.member.id.clone());
    specimen.rejected_at = Some(c.at);
    specimen.rejected_reason = p.reason.clone();
    c.change(&mut specimen).await?;
    order.status = "requested".into();
    c.change(&mut order).await?;
    // A specimen has no service of its own; notify its current responsible owner.
    let owner: Membership = c.load(&order.owner_id).await?;
    let source = Source {
        kind: "specimen",
        id: &specimen.id,
        facility_id: &specimen.facility_id,
        service: "",
    };
    notify(
        &mut c.uow,
        &source,
        &order.owner_id,
        "specimen_rejected",
        c.at,
        Some(&owner.service),
    )
    .await?;
    Ok(specimen.into())
}

fn value_list(values: &[super::inputs::ValueInput]) -> Vec<Value> {
    values
        .iter()
        .map(|v| serde_json::to_value(v).expect("value serializes"))
        .collect()
}

/// Enter values for a received specimen, or an amendment to a reported order.
pub async fn record_report(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReportInput>()?;
    let order: Order = c.load_target().await?;
    require(
        matches!(order.status.as_str(), "in_progress" | "reported"),
        "order_not_in_laboratory",
        409,
    )?;
    require(
        (order.status == "reported") == !p.amendment_reason.trim().is_empty(),
        "amendment_reason_required",
        422,
    )?;
    let specimens: Vec<Specimen> = c
        .uow
        .find(&[
            ("order_id", order.id.to_sql()),
            ("status", "received".to_sql()),
        ])
        .await?;
    let specimen = specimens
        .first()
        .ok_or(AppError::rule("specimen_not_received", 409))?;
    let report = LabReport {
        facility_id: order.facility_id.clone(),
        patient_id: order.patient_id.clone(),
        visit_id: order.visit_id.clone(),
        order_id: order.id.clone(),
        specimen_id: specimen.id.clone(),
        values: value_list(&p.values),
        comment: p.comment.clone(),
        amendment_reason: p.amendment_reason.clone(),
        entered_by: c.member.id.clone(),
        entered_at: c.at,
        ..Default::default()
    };
    c.insert(&report).await?;
    Ok(report.into())
}

pub async fn update_report(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReportUpdate>()?;
    let mut report: LabReport = c.load_target().await?;
    require(
        report.status == "preliminary",
        "report_already_verified",
        409,
    )?;
    report.values = value_list(&p.values);
    report.comment = p.comment.clone();
    c.change(&mut report).await?;
    Ok(report.into())
}

/// The verified version, its owned review and any critical escalation commit together.
pub async fn verify(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut report: LabReport = c.load_target().await?;
    require(
        report.status == "preliminary",
        "report_already_verified",
        409,
    )?;
    let mut order: Order = c.load(&report.order_id).await?;
    let earlier = c
        .uow
        .count::<LabResult>(&[("order_id", order.id.to_sql())])
        .await?;
    let result = LabResult {
        facility_id: order.facility_id.clone(),
        patient_id: order.patient_id.clone(),
        visit_id: order.visit_id.clone(),
        order_id: order.id.clone(),
        specimen_id: report.specimen_id.clone(),
        report_id: report.id.clone(),
        revision: earlier as i32 + 1,
        status: if earlier > 0 { "amended" } else { "final" }.into(),
        values: report.values.clone(),
        comment: report.comment.clone(),
        // Set by the laboratory professional per value; no threshold is computed here.
        critical: report
            .values
            .iter()
            .any(|v| v.get("flag").and_then(Value::as_str) == Some("critical")),
        entered_by: report.entered_by.clone(),
        verified_by: c.member.id.clone(),
        verifier_name: performer_name(&c.member),
        self_verified: report.entered_by == c.member.id,
        amendment_reason: report.amendment_reason.clone(),
        verified_at: c.at,
        ..Default::default()
    };
    c.insert(&result).await?;
    report.status = "verified".into();
    c.change(&mut report).await?;
    if order.status != "reported" {
        order.status = "reported".into();
        c.change(&mut order).await?;
    }
    create_review(c, &order, &result).await?;
    c.touch_chart(&order.patient_id).await?;
    Ok(result.into())
}

/// The member's laboratory service: open orders oldest first, or reported newest first.
/// Reported orders carry the laboratory's own latest result so it can be amended.
pub async fn worklist(
    ws: &Workspace,
    after: Option<&str>,
    limit: usize,
    reported: bool,
) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, "lab.read").await?;
    let rows = uow
        .lab_page(
            &actor.facility_id,
            &member.service,
            time_position(after)?,
            limit as i64 + 1,
            reported,
        )
        .await?;
    let shown: Vec<&Order> = rows.iter().take(limit).collect();
    let patients = uow
        .get_many::<Patient>(
            &shown
                .iter()
                .map(|o| o.patient_id.clone())
                .collect::<Vec<_>>(),
        )
        .await?;
    let mut items = Vec::new();
    for order in shown {
        let patient = patients
            .get(&order.patient_id)
            .ok_or(AppError::rule("resource_unavailable", 404))?;
        let filters = [
            ("order_id", order.id.to_sql()),
            ("facility_id", actor.facility_id.to_sql()),
        ];
        let results: Vec<LabResult> = uow.find(&filters).await?;
        let specimens: Vec<Specimen> = uow.find(&filters).await?;
        let reports: Vec<LabReport> = uow
            .find(&[
                ("status", "preliminary".to_sql()),
                ("order_id", order.id.to_sql()),
                ("facility_id", actor.facility_id.to_sql()),
            ])
            .await?;
        items.push(json!({
            // The laboratory identifies the patient; it reads no chart.
            "order": public(order),
            "patient": summary(patient),
            "specimens": specimens.iter().map(public).collect::<Vec<_>>(),
            "reports": reports.iter().map(public).collect::<Vec<_>>(),
            "result": results.iter().max_by_key(|r| r.revision).map(public),
        }));
    }
    uow.commit().await?;
    let next = (rows.len() > limit)
        .then(|| time_cursor(&rows[limit - 1].requested_at, &rows[limit - 1].id));
    Ok(json!({"items": items, "next_cursor": next}))
}
