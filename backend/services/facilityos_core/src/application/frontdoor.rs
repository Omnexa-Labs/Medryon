//! Patient identity control, service queue and manual triage workflows.

use std::collections::BTreeSet;

use serde_json::{json, Map, Value};

use super::commands::Context;
use super::inputs::{
    CorrectInput, IdentifierInput, MatchInput, PatientInput, ReasonInput, ResolveInput, TriageInput,
};
use super::queries::{page, prepare};
use crate::domain::frontdoor::*;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::Workspace;
use crate::time::Timestamp;

pub const MAX_CANDIDATES: usize = 20;

pub fn keys(identifiers: &[IdentifierInput]) -> BTreeSet<IdentifierKey> {
    identifiers
        .iter()
        .map(|i| (i.system.clone(), normalize_identifier(&i.system, &i.value)))
        .collect()
}

pub async fn active_keys(uow: &mut Uow, patient: &Patient) -> AppResult<BTreeSet<IdentifierKey>> {
    let rows: Vec<PatientIdentifier> = uow
        .find(&[
            ("patient_id", patient.id.to_sql()),
            ("facility_id", patient.facility_id.to_sql()),
            ("status", "active".to_sql()),
        ])
        .await?;
    Ok(rows.into_iter().map(|r| (r.system, r.normalized)).collect())
}

/// Possible existing records with reasons. Ambiguity is reported, never resolved here.
pub async fn candidates(
    uow: &mut Uow,
    patient: &Patient,
    identifiers: &BTreeSet<IdentifierKey>,
) -> AppResult<Vec<(Patient, Vec<String>)>> {
    let strong: BTreeSet<IdentifierKey> = identifiers
        .iter()
        .filter(|(s, _)| STRONG_SYSTEMS.contains(&s.as_str()))
        .cloned()
        .collect();
    let phones: BTreeSet<IdentifierKey> = identifiers
        .iter()
        .filter(|(s, _)| s == "phone")
        .cloned()
        .collect();
    // One row may be the compared record itself.
    let rows = uow
        .patient_candidates(
            &patient.facility_id,
            &patient.name_key,
            patient.date_of_birth.as_deref(),
            &strong,
            &phones,
            MAX_CANDIDATES as i64 + 2,
        )
        .await?;
    let mut result = Vec::new();
    for row in rows {
        if row.id == patient.id {
            continue;
        }
        let theirs = active_keys(uow, &row).await?;
        let reasons = match_reasons(patient, identifiers, &row, &theirs);
        if !reasons.is_empty() {
            result.push((row, reasons));
        }
    }
    Ok(result)
}

pub fn summary(patient: &Patient) -> Value {
    json!({
        "id": patient.id,
        "mrn": patient.mrn,
        "display_name": patient.display_name,
        "date_of_birth": patient.date_of_birth,
        "sex": patient.sex,
        "identity_certainty": patient.identity_certainty,
        "record_status": patient.record_status,
    })
}

async fn open_review(
    c: &mut Context<'_>,
    patient: &Patient,
    candidate: &Patient,
    reasons: Vec<String>,
    reason: &str,
) -> AppResult<()> {
    let existing = c
        .uow
        .identity_reviews(&patient.id, &patient.facility_id)
        .await?;
    let pair: BTreeSet<&str> = [patient.id.as_str(), candidate.id.as_str()].into();
    if existing
        .iter()
        .any(|r| BTreeSet::from([r.patient_id.as_str(), r.candidate_id.as_str()]) == pair)
    {
        return Ok(());
    }
    c.insert(&IdentityReview {
        facility_id: patient.facility_id.clone(),
        patient_id: patient.id.clone(),
        candidate_id: candidate.id.clone(),
        reasons,
        opened_by: c.member.id.clone(),
        opened_reason: reason.to_string(),
        opened_at: c.at,
        ..Default::default()
    })
    .await
}

async fn add_identifier(
    c: &mut Context<'_>,
    patient: &Patient,
    system: &str,
    value: &str,
) -> AppResult<PatientIdentifier> {
    let identifier = PatientIdentifier {
        facility_id: patient.facility_id.clone(),
        patient_id: patient.id.clone(),
        system: system.into(),
        value: value.into(),
        normalized: normalize_identifier(system, value),
        recorded_by: c.member.id.clone(),
        recorded_at: c.at,
        ..Default::default()
    };
    require(
        !identifier.normalized.is_empty(),
        "identifier_value_required",
        422,
    )?;
    let existing = active_keys(&mut c.uow, patient).await?;
    require(
        !existing.contains(&(system.to_string(), identifier.normalized.clone())),
        "identifier_already_recorded",
        409,
    )?;
    c.insert(&identifier).await?;
    Ok(identifier)
}

/// Create the record only after every possible duplicate was shown and acknowledged.
pub async fn register(c: &mut Context<'_>, input: &PatientInput) -> AppResult<Patient> {
    let mut patient = Patient {
        facility_id: c.actor.facility_id.clone(),
        mrn: input.mrn.clone(),
        display_name: input.display_name.clone(),
        date_of_birth: input.date_of_birth.clone(),
        identity_certainty: input.identity_certainty.clone(),
        sex: input.sex.clone(),
        ..Default::default()
    };
    patient.name_key = name_key(&patient.display_name);
    let found = candidates(&mut c.uow, &patient, &keys(&input.identifiers)).await?;
    require(
        found.len() <= MAX_CANDIDATES,
        "duplicate_candidates_exceed_review",
        409,
    )?;
    let acknowledged: BTreeSet<&str> = input
        .acknowledged_candidates
        .iter()
        .map(String::as_str)
        .collect();
    require(
        found
            .iter()
            .all(|(row, _)| acknowledged.contains(row.id.as_str())),
        "possible_duplicate_review_required",
        409,
    )?;
    require(
        found.is_empty() || !input.duplicate_review_reason.trim().is_empty(),
        "duplicate_review_reason_required",
        422,
    )?;
    c.insert(&patient).await?;
    for identifier in &input.identifiers {
        add_identifier(c, &patient, &identifier.system, &identifier.value).await?;
    }
    // Registration does not decide identity; each acknowledged pair stays open for review.
    for (row, reasons) in found {
        open_review(c, &patient, &row, reasons, &input.duplicate_review_reason).await?;
    }
    Ok(patient)
}

fn demographics(patient: &Patient) -> Map<String, Value> {
    let mut map = Map::new();
    map.insert("display_name".into(), json!(patient.display_name));
    map.insert("date_of_birth".into(), json!(patient.date_of_birth));
    map.insert("sex".into(), json!(patient.sex));
    map.insert(
        "identity_certainty".into(),
        json!(patient.identity_certainty),
    );
    map
}

/// Correct registered details. The earlier values and the reason are kept.
pub async fn correct_demographics(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<CorrectInput>()?;
    let mut patient: Patient = c.load_target().await?;
    let before = demographics(&patient);
    patient.display_name = p.display_name.clone();
    patient.date_of_birth = p.date_of_birth.clone();
    patient.sex = p.sex.clone();
    patient.identity_certainty = p.identity_certainty.clone();
    let after = demographics(&patient);
    require(before != after, "no_change", 422)?;
    patient.name_key = name_key(&patient.display_name);
    c.change(&mut patient).await?;
    let change = DemographicChange {
        facility_id: patient.facility_id.clone(),
        patient_id: patient.id.clone(),
        before,
        after,
        reason: p.reason.clone(),
        changed_by: c.member.id.clone(),
        changed_at: c.at,
        ..Default::default()
    };
    c.insert(&change).await?;
    // Corrected details can match a record the original ones did not.
    let own = active_keys(&mut c.uow, &patient).await?;
    let found = candidates(&mut c.uow, &patient, &own).await?;
    for (row, reasons) in found.into_iter().take(MAX_CANDIDATES) {
        open_review(
            c,
            &patient,
            &row,
            reasons,
            &format!("Details corrected: {}", p.reason),
        )
        .await?;
    }
    Ok(change.into())
}

pub async fn identify(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<IdentifierInput>()?;
    let patient: Patient = c.load_target().await?;
    let identifier = add_identifier(c, &patient, &p.system, &p.value).await?;
    if STRONG_SYSTEMS.contains(&p.system.as_str()) {
        let own: BTreeSet<IdentifierKey> =
            [(identifier.system.clone(), identifier.normalized.clone())].into();
        for (row, reasons) in candidates(&mut c.uow, &patient, &own).await? {
            if reasons.iter().any(|r| r == "identifier") {
                open_review(
                    c,
                    &patient,
                    &row,
                    vec!["identifier".into()],
                    "Identifier already recorded",
                )
                .await?;
            }
        }
    }
    Ok(identifier.into())
}

pub async fn retire_identifier(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut identifier: PatientIdentifier = c.load_target().await?;
    require(
        identifier.status == "active",
        "identifier_already_retired",
        409,
    )?;
    identifier.status = "retired".into();
    identifier.retired_by = Some(c.member.id.clone());
    identifier.retired_at = Some(c.at);
    identifier.retired_reason = p.reason.clone();
    c.change(&mut identifier).await?;
    Ok(identifier.into())
}

/// Decide or reopen a pair. A duplicate decision merges the chart view of both records and
/// stops new visits on the retired one. No evidence moves, so reopening splits the view again.
pub async fn resolve_review(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ResolveInput>()?;
    let mut review: IdentityReview = c.load_target().await?;
    let decision = p.decision.as_str();
    let surviving = p.surviving_id.clone();
    require(
        decision != review.status && ((review.status == "open") != (decision == "open")),
        "identity_review_transition_invalid",
        409,
    )?;
    let pair = [review.patient_id.clone(), review.candidate_id.clone()];
    let other = |id: &str| {
        pair.iter()
            .find(|p| p.as_str() != id)
            .cloned()
            .unwrap_or_default()
    };
    if review.status == "duplicate" {
        let kept = review.surviving_id.clone().unwrap_or_default();
        let mut retired: Patient = c.load(&other(&kept)).await?;
        if retired.duplicate_of.as_deref() == Some(kept.as_str()) {
            retired.record_status = "active".into();
            retired.duplicate_of = None;
            c.change(&mut retired).await?;
        }
    }
    if decision == "duplicate" {
        let surviving = surviving.clone().unwrap_or_default();
        require(pair.contains(&surviving), "surviving_record_required", 422)?;
        let kept: Patient = c.load(&surviving).await?;
        let mut retired: Patient = c.load(&other(&surviving)).await?;
        require(
            kept.record_status == "active" && retired.record_status == "active",
            "patient_record_duplicate",
            409,
        )?;
        retired.record_status = "duplicate".into();
        retired.duplicate_of = Some(kept.id.clone());
        c.change(&mut retired).await?;
    }
    review.status = decision.to_string();
    review.surviving_id = if decision == "duplicate" {
        surviving
    } else {
        None
    };
    review.history.push(json!({
        "decision": decision,
        "surviving_id": review.surviving_id,
        "reason": p.reason,
        "decided_by": c.member.id,
        "decided_at": c.at.isoformat(),
    }));
    c.change(&mut review).await?;
    // The combined facts changed for every record involved, before and after the decision.
    let patient_id = review.patient_id.clone();
    c.touch_chart(&patient_id).await?;
    Ok(review.into())
}

pub async fn record_triage(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<TriageInput>()?;
    let mut visit: Visit = c.load_target().await?;
    require(
        OPEN_VISIT.contains(&visit.status.as_str()),
        "visit_closed",
        409,
    )?;
    let previous = c
        .uow
        .count::<Triage>(&[
            ("visit_id", visit.id.to_sql()),
            ("facility_id", visit.facility_id.to_sql()),
        ])
        .await?;
    // A changed category after the first assessment must explain itself.
    require(
        previous == 0 || !p.acuity_reason.trim().is_empty(),
        "retriage_reason_required",
        422,
    )?;
    let triage = Triage {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        revision: previous as i32 + 1,
        chief_complaint: p.chief_complaint.clone(),
        duration: p.duration.clone(),
        acuity: p.acuity.clone(),
        acuity_reason: p.acuity_reason.clone(),
        consciousness: p.consciousness.clone(),
        pain_score: p.pain_score,
        red_flags: p.red_flags.clone(),
        population_note: p.population_note.clone(),
        performer_id: c.member.id.clone(),
        performer_role: c.member.role.clone(),
        performer_name: performer_name(&c.member),
        recorded_at: c.at,
        ..Default::default()
    };
    c.insert(&triage).await?;
    visit.acuity = Some(triage.acuity.clone());
    visit.triaged_at = Some(c.at);
    visit.queue_priority = queue_priority(&visit.arrival_mode, Some(&triage.acuity));
    c.change(&mut visit).await?;
    let patient_id = visit.patient_id.clone();
    c.touch_chart(&patient_id).await?;
    Ok(triage.into())
}

pub fn performer_name(member: &Membership) -> String {
    if member.display_name.is_empty() {
        member.role.clone()
    } else {
        member.display_name.clone()
    }
}

// --- queries ---------------------------------------------------------------------

fn queue_cursor(visit: &Visit) -> String {
    format!(
        "{}~{}~{}",
        visit.queue_priority,
        visit.registered_at.isoformat(),
        visit.id
    )
}

fn queue_position(value: Option<&str>) -> AppResult<Option<(i32, Timestamp, String)>> {
    let Some(value) = value.filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let parts: Vec<&str> = value.split('~').collect();
    let invalid = AppError::rule("invalid_cursor", 422);
    if parts.len() != 3 || parts[0].is_empty() || !parts[0].bytes().all(|b| b.is_ascii_digit()) {
        return Err(invalid);
    }
    let priority = parts[0]
        .parse()
        .map_err(|_| AppError::rule("invalid_cursor", 422))?;
    let at = Timestamp::parse(parts[1]).ok_or(invalid)?;
    Ok(Some((priority, at, parts[2].to_string())))
}

pub async fn search(
    ws: &Workspace,
    text: &str,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, &ws.actor, "patient.list").await?;
    let tokens: Vec<String> = name_key(text)
        .split(' ')
        .filter(|t| !t.is_empty())
        .map(str::to_string)
        .collect();
    let identifiers: BTreeSet<String> = ["phone", "national_id"]
        .iter()
        .map(|system| normalize_identifier(system, text))
        .filter(|v| !v.is_empty())
        .collect();
    let identifiers: Vec<String> = identifiers.into_iter().collect();
    let rows = uow
        .patient_search(
            &member,
            &tokens,
            &casefold(text),
            &identifiers,
            after,
            limit as i64 + 1,
        )
        .await?;
    uow.commit().await?;
    Ok(page(&rows, limit, public, |p| p.id.clone()))
}

/// Preview before registration, so a duplicate is seen before it is created.
pub async fn matches(ws: &Workspace, input: &MatchInput) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    prepare(&mut uow, &ws.actor, "patient.match").await?;
    let probe = Patient {
        id: crate::domain::records::identifier(),
        facility_id: ws.actor.facility_id.clone(),
        mrn: String::new(),
        display_name: input.display_name.clone(),
        date_of_birth: input.date_of_birth.clone(),
        name_key: name_key(&input.display_name),
        ..Default::default()
    };
    let found = candidates(&mut uow, &probe, &keys(&input.identifiers)).await?;
    uow.commit().await?;
    Ok(json!({
        "items": found
            .iter()
            .take(MAX_CANDIDATES)
            .map(|(row, reasons)| json!({"patient": summary(row), "reasons": reasons}))
            .collect::<Vec<_>>(),
        "truncated": found.len() > MAX_CANDIDATES,
    }))
}

pub async fn identity(ws: &Workspace, patient_id: &str) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    prepare(&mut uow, actor, "identity.read").await?;
    let patient: Patient = uow.get(patient_id).await?;
    require(
        patient.facility_id == actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    uow.audit_read(
        actor,
        "identity.read",
        patient_id,
        patient.version,
        Some(patient_id),
    )
    .await?;
    let filters = [
        ("patient_id", patient_id.to_sql()),
        ("facility_id", actor.facility_id.to_sql()),
    ];
    let identifiers: Vec<PatientIdentifier> = uow.find(&filters).await?;
    let mut reviews = Vec::new();
    for review in uow.identity_reviews(patient_id, &actor.facility_id).await? {
        let other_id = if review.patient_id == patient_id {
            &review.candidate_id
        } else {
            &review.patient_id
        };
        let other: Patient = uow.get(other_id).await?;
        let mut item = public(&review);
        item["other"] = summary(&other);
        reviews.push(item);
    }
    let mut links: Vec<PatientLink> = uow.find(&filters).await?;
    links.sort_by_key(|l| l.requested_at);
    let mut changes: Vec<DemographicChange> = uow.find(&filters).await?;
    changes.sort_by_key(|c| c.changed_at);
    uow.commit().await?;
    Ok(json!({
        "patient": public(&patient),
        "identifiers": identifiers.iter().map(public).collect::<Vec<_>>(),
        // Staff see that a link exists and its history, never the account identity.
        "links": links
            .iter()
            .map(|link| {
                let mut value = public(link);
                if let Value::Object(map) = &mut value {
                    map.remove("code_hash");
                    map.remove("medapp_subject");
                }
                value
            })
            .collect::<Vec<_>>(),
        "reviews": reviews,
        "changes": changes.iter().map(public).collect::<Vec<_>>(),
    }))
}

pub async fn queue(
    ws: &Workspace,
    service: Option<&str>,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, "queue.read").await?;
    // Clinical staff see their own service; registration sees the facility front door.
    let service = if member.role != "registrar" {
        Some(member.service.clone())
    } else {
        service.map(str::to_string)
    };
    let rows = uow
        .queue_page(
            &actor.facility_id,
            service.as_deref(),
            queue_position(after)?,
            limit as i64 + 1,
        )
        .await?;
    let shown: Vec<&Visit> = rows.iter().take(limit).collect();
    let patient_ids: Vec<String> = shown.iter().map(|v| v.patient_id.clone()).collect();
    let patients = uow.get_many::<Patient>(&patient_ids).await?;
    let mut items = Vec::with_capacity(shown.len());
    for visit in shown {
        let patient = patients
            .get(&visit.patient_id)
            .ok_or(AppError::rule("resource_unavailable", 404))?;
        let triage = if member.role != "registrar" {
            let rows: Vec<Triage> = uow
                .find(&[
                    ("visit_id", visit.id.to_sql()),
                    ("facility_id", actor.facility_id.to_sql()),
                ])
                .await?;
            rows.into_iter()
                .max_by_key(|t| t.revision)
                .map(|t| public(&t))
        } else {
            // Registration sees the category that orders the queue, not the assessment.
            None
        };
        items.push(json!({"visit": public(visit), "patient": summary(patient), "triage": triage}));
    }
    uow.commit().await?;
    Ok(
        json!({"items": items, "next_cursor": (rows.len() > limit).then(|| queue_cursor(&rows[limit - 1]))}),
    )
}
