//! Structured chart workflows: immutable fact revisions and section reviews.

use std::collections::HashMap;

use serde_json::{json, Map, Value};

use super::commands::Context;
use super::frontdoor::performer_name;
use super::inputs::{
    AllergyInput, ChartReviewInput, ConditionInput, HistoryInput, MedicationInput,
};
use super::person::person_ids;
use super::queries::prepare;
use crate::canonical::digest;
use crate::domain::chart::*;
use crate::domain::policies::authorize;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::Workspace;
use crate::time::{now, Timestamp};

/// Current facts of every record of the person; each stays attributed to its own record.
pub async fn heads(
    uow: &mut Uow,
    kind: &str,
    patient_ids: &[String],
    facility_id: &str,
) -> AppResult<Vec<FactHead>> {
    let mut rows: Vec<FactHead> = Vec::new();
    for patient_id in patient_ids {
        let remaining = (MAX_SECTION_HEADS + 1 - rows.len()) as i64;
        rows.extend(
            uow.fact_heads(kind, patient_id, facility_id, remaining)
                .await?,
        );
        require(
            rows.len() <= MAX_SECTION_HEADS,
            "chart_section_capacity_exceeded",
            409,
        )?;
    }
    rows.sort_by(|a, b| (a.recorded_at, &a.id).cmp(&(b.recorded_at, &b.id)));
    Ok(rows)
}

pub fn snapshot(rows: &[FactHead]) -> String {
    let mut ids: Vec<&str> = rows.iter().map(|r| r.id.as_str()).collect();
    ids.sort();
    digest(&json!(ids))
}

/// A current care relationship with any record of the same person.
pub async fn require_care(uow: &mut Uow, member: &Membership, patient_id: &str) -> AppResult<()> {
    for id in person_ids(uow, &[patient_id.to_string()]).await? {
        if !uow
            .accessible_visits(member, &id, Some(1), None)
            .await?
            .is_empty()
        {
            return Ok(());
        }
    }
    Err(AppError::rule("resource_unavailable", 404))
}

/// The fields of a fact input that every kind shares, plus its own kind-specific values.
struct FactPayload {
    common: Map<String, Value>,
    status: String,
    certainty: String,
    source: String,
    effective_at: Timestamp,
    amends_id: Option<String>,
    correction_reason: String,
    classification: Option<String>,
    encounter_id: Option<String>,
}

fn fact_payload(c: &Context<'_>, kind: &str) -> AppResult<FactPayload> {
    macro_rules! read {
        ($T:ty) => {{
            let p = c.input::<$T>()?;
            let value = serde_json::to_value(&*p).map_err(|e| AppError::internal(e.to_string()))?;
            (value, p.effective_at.utc())
        }};
    }
    let (value, effective_at) = match kind {
        "allergy" => read!(AllergyInput),
        "medication" => read!(MedicationInput),
        "history" => read!(HistoryInput),
        _ => read!(ConditionInput),
    };
    let map = value.as_object().cloned().unwrap_or_default();
    let text = |name: &str| map.get(name).and_then(Value::as_str).map(str::to_string);
    Ok(FactPayload {
        status: text("status").unwrap_or_default(),
        certainty: text("certainty").unwrap_or_default(),
        source: text("source").unwrap_or_default(),
        effective_at,
        amends_id: text("amends_id").filter(|a| !a.is_empty()),
        correction_reason: text("correction_reason").unwrap_or_default(),
        classification: text("classification"),
        encounter_id: text("encounter_id"),
        common: map,
    })
}

async fn load_fact(c: &mut Context<'_>, kind: &str, id: &str) -> AppResult<Value> {
    let record = c.uow.get_any(kind, id).await?;
    require(
        record.facility_id() == c.actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    Ok(record.public())
}

pub async fn record_fact(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let kind = c.command.action.trim_end_matches(".record");
    let p = fact_payload(c, kind)?;
    let visit: Visit = c.load_target().await?;
    require(
        matches!(visit.status.as_str(), "registered" | "active"),
        "visit_closed",
        409,
    )?;
    require(p.effective_at <= c.at, "future_effective_time", 422)?;
    let nurse = c.member.role == "nurse";
    if nurse {
        require(
            p.certainty == "unconfirmed" && p.source != "clinician",
            "clinical_confirmation_required",
            403,
        )?;
    }
    let (mut root_id, mut revision) = (identifier(), 1);
    let mut previous: Option<Value> = None;
    if let Some(amends_id) = &p.amends_id {
        let prior = load_fact(c, kind, amends_id).await?;
        require(
            prior["patient_id"].as_str() == Some(visit.patient_id.as_str()),
            "patient_context_mismatch",
            409,
        )?;
        require(
            !p.correction_reason.trim().is_empty(),
            "correction_reason_required",
            422,
        )?;
        let superseded = match kind {
            "allergy" => {
                c.uow
                    .exists::<Allergy>(&[("amends_id", amends_id.to_sql())])
                    .await?
            }
            "medication" => {
                c.uow
                    .exists::<Medication>(&[("amends_id", amends_id.to_sql())])
                    .await?
            }
            "history" => {
                c.uow
                    .exists::<History>(&[("amends_id", amends_id.to_sql())])
                    .await?
            }
            _ => {
                c.uow
                    .exists::<Condition>(&[("amends_id", amends_id.to_sql())])
                    .await?
            }
        };
        require(!superseded, "fact_already_superseded", 409)?;
        if nurse {
            require(
                prior["performer_role"] == "nurse" && prior["certainty"] == "unconfirmed",
                "clinical_confirmation_required",
                403,
            )?;
        }
        root_id = prior["root_id"].as_str().unwrap_or_default().to_string();
        revision = prior["revision"].as_i64().unwrap_or_default() as i32 + 1;
        if kind == "condition" {
            require(
                prior["classification"].as_str() == p.classification.as_deref()
                    && prior["encounter_id"].as_str() == p.encounter_id.as_deref(),
                "diagnosis_context_immutable",
                409,
            )?;
        }
        previous = Some(prior);
    } else {
        require(p.status != "entered_in_error", "correction_required", 422)?;
    }
    if kind == "condition"
        && p.classification.as_deref() == Some("encounter_diagnosis")
        && p.amends_id.is_none()
    {
        let encounter: Encounter = c
            .load(p.encounter_id.as_deref().unwrap_or_default())
            .await?;
        require(
            encounter.patient_id == visit.patient_id && encounter.visit_id == visit.id,
            "patient_context_mismatch",
            409,
        )?;
        require(
            encounter.author_id == c.member.id && encounter.status == "in_progress",
            "open_encounter_required",
            409,
        )?;
    }
    // A tombstone cannot quietly substitute different clinical content.
    if p.status == "entered_in_error" {
        let previous = previous
            .as_ref()
            .ok_or(AppError::rule("correction_required", 422))?;
        for (name, value) in &p.common {
            if matches!(name.as_str(), "status" | "amends_id" | "correction_reason") {
                continue;
            }
            let prior = previous.get(name).cloned().unwrap_or(Value::Null);
            let same = if name == "effective_at" {
                Timestamp::parse(value.as_str().unwrap_or_default())
                    == Timestamp::parse(prior.as_str().unwrap_or_default())
            } else {
                *value == prior
            };
            require(same, "error_marker_content_changed", 422)?;
        }
    }
    let person = c.person.clone();
    let existing = heads(&mut c.uow, kind, &person, &visit.facility_id).await?;
    require(
        p.amends_id.is_some() || existing.len() < MAX_SECTION_HEADS,
        "chart_section_capacity_exceeded",
        409,
    )?;
    let mut fields = p.common.clone();
    fields.insert("effective_at".into(), json!(p.effective_at));
    fields.insert(
        "id".into(),
        json!(if revision == 1 {
            root_id.clone()
        } else {
            identifier()
        }),
    );
    fields.insert("version".into(), json!(1));
    fields.insert("root_id".into(), json!(root_id));
    fields.insert("revision".into(), json!(revision));
    fields.insert("facility_id".into(), json!(visit.facility_id));
    fields.insert("patient_id".into(), json!(visit.patient_id));
    fields.insert("visit_id".into(), json!(visit.id));
    fields.insert("performer_id".into(), json!(c.member.id));
    fields.insert("performer_role".into(), json!(c.member.role));
    fields.insert("performer_name".into(), json!(performer_name(&c.member)));
    fields.insert("recorded_at".into(), json!(c.at));
    let record = match kind {
        "allergy" => store::<Allergy>(c, fields).await?,
        "medication" => store::<Medication>(c, fields).await?,
        "history" => store::<History>(c, fields).await?,
        _ => store::<Condition>(c, fields).await?,
    };
    c.touch_chart(&visit.patient_id).await?;
    Ok(record)
}

async fn store<T: Record>(c: &mut Context<'_>, fields: Map<String, Value>) -> AppResult<AnyRecord> {
    let fact: T = serde_json::from_value(Value::Object(fields))
        .map_err(|e| AppError::internal(e.to_string()))?;
    c.insert(&fact).await?;
    Ok(AnyRecord::of(&fact))
}

pub async fn review(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ChartReviewInput>()?;
    let visit: Visit = c.load_target().await?;
    require(
        matches!(visit.status.as_str(), "registered" | "active"),
        "visit_closed",
        409,
    )?;
    // A general review privilege does not elevate section privileges.
    authorize(&c.member, c.actor, &format!("{}.record", p.section), c.at)?;
    if c.member.role == "nurse" {
        require(
            p.source != "clinician",
            "clinical_confirmation_required",
            403,
        )?;
    }
    let person = c.person.clone();
    let rows = heads(&mut c.uow, &p.section, &person, &visit.facility_id).await?;
    require(snapshot(&rows) == p.facts_hash, "chart_review_stale", 409)?;
    if p.decision == "none_reported" {
        require(
            !rows
                .iter()
                .any(|r| current_concern(&r.certainty, &r.status)),
            "current_facts_require_resolution",
            409,
        )?;
    }
    if p.decision == "reviewed" {
        require(!rows.is_empty(), "explicit_empty_review_required", 422)?;
    }
    let mut fact_ids: Vec<String> = rows.iter().map(|r| r.id.clone()).collect();
    fact_ids.sort();
    let result = ChartReview {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        section: p.section.clone(),
        decision: p.decision.clone(),
        facts_hash: p.facts_hash.clone(),
        fact_ids,
        source: p.source.clone(),
        source_detail: p.source_detail.clone(),
        performer_id: c.member.id.clone(),
        performer_role: c.member.role.clone(),
        performer_name: performer_name(&c.member),
        recorded_at: c.at,
        ..Default::default()
    };
    c.insert(&result).await?;
    c.touch_chart(&visit.patient_id).await?;
    Ok(result.into())
}

/// Current heads, exact section hashes and the latest review per accessible visit.
pub async fn summary(
    uow: &mut Uow,
    patient_id: &str,
    facility_id: &str,
    visits: &[Visit],
) -> AppResult<Value> {
    let visit_ids: Vec<String> = visits.iter().map(|v| v.id.clone()).collect();
    let reviews = uow
        .chart_reviews(patient_id, facility_id, &visit_ids)
        .await?;
    let person = person_ids(uow, &[patient_id.to_string()]).await?;
    // A fact recorded on a merged record names that record, so its origin stays visible.
    let mut origin: HashMap<String, String> = HashMap::new();
    for id in person.iter().filter(|id| *id != patient_id) {
        let patient: Patient = uow.get(id).await?;
        origin.insert(id.clone(), patient.mrn);
    }
    let mut result = Map::new();
    for kind in FACT_KINDS {
        let rows = heads(uow, kind, &person, facility_id).await?;
        let facts_hash = snapshot(&rows);
        let items: Vec<Value> = rows
            .iter()
            .map(|r| {
                let mut item = r.public.clone();
                item["origin_mrn"] = json!(origin.get(&r.patient_id));
                item
            })
            .collect();
        let section_reviews: Vec<Value> = reviews
            .iter()
            .filter(|r| r.section == *kind)
            .map(|r| {
                let mut item = public(r);
                item["stale"] = json!(r.facts_hash != facts_hash);
                item
            })
            .collect();
        result.insert(
            (*kind).into(),
            json!({"items": items, "facts_hash": facts_hash, "reviews": section_reviews}),
        );
    }
    Ok(Value::Object(result))
}

pub async fn history(
    ws: &Workspace,
    kind: &str,
    id: &str,
    after: i64,
    limit: usize,
) -> AppResult<Value> {
    require(FACT_KINDS.contains(&kind), "resource_unavailable", 404)?;
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, "chart.read").await?;
    let fact = uow.get_any(kind, id).await?;
    require(
        fact.facility_id() == actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    let patient_id = fact.str("patient_id").unwrap_or_default().to_string();
    uow.lock_patient(&patient_id, &actor.facility_id).await?;
    authorize(&member, actor, "chart.read", now())?;
    require_care(&mut uow, &member, &patient_id).await?;
    let root_id = fact.str("root_id").unwrap_or_default().to_string();
    let revision = fact
        .data
        .get("revision")
        .and_then(Value::as_i64)
        .unwrap_or_default() as i32;
    uow.audit_read(
        actor,
        "chart.history",
        &root_id,
        revision,
        Some(&patient_id),
    )
    .await?;
    let rows = uow
        .fact_history(
            kind,
            &root_id,
            &patient_id,
            &actor.facility_id,
            after,
            limit as i64 + 1,
        )
        .await?;
    uow.commit().await?;
    let next = (rows.len() > limit).then(|| rows[limit - 1].0.to_string());
    Ok(
        json!({"items": rows.into_iter().take(limit).map(|(_, v)| v).collect::<Vec<_>>(), "next_cursor": next}),
    )
}
