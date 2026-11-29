//! Prescribing: draft, frozen review with what could be checked, institutional issue.

use serde_json::{json, Map, Value};

use super::chart::{heads, snapshot};
use super::commands::Context;
use super::frontdoor::performer_name;
use super::inputs::{IssueInput, PrescriptionContent, PrescriptionInput, ReasonInput};
use crate::canonical::digest;
use crate::domain::chart::current_concern;
use crate::domain::prescribing::*;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};

pub fn signature_payload(
    prescription: &Prescription,
    intent: &PrescriptionIntent,
    authority: &str,
    epoch: i32,
) -> Value {
    json!({
        "authority": authority,
        "epoch": epoch,
        "facility_id": prescription.facility_id,
        "patient_id": prescription.patient_id,
        "visit_id": prescription.visit_id,
        "prescriber_id": prescription.prescriber_id,
        "prescription_id": prescription.id,
        "prescription_version": prescription.version,
        "items": prescription.items,
        "valid_until": prescription.valid_until,
        "repeats_allowed": prescription.repeats_allowed,
        "note": prescription.note,
        "replaces_id": prescription.replaces_id,
        "safety": intent.safety,
        "challenge": intent.challenge,
        "chart_revision": intent.chart_revision,
        "scope_id": intent.scope_id,
        "scope_version": intent.scope_version,
        "membership_version": intent.membership_version,
        "signing_key_id": intent.signing_key_id,
        "signing_scheme": intent.signing_scheme,
        "signing_approval_reference": intent.signing_approval_reference,
    })
}

async fn medication_identity(c: &Context<'_>, items: &[Value]) -> Value {
    // `item.get("medication")` truthy, as text.
    let names: Vec<String> = items
        .iter()
        .filter_map(|item| {
            item.get("medication")
                .and_then(Value::as_str)
                .filter(|m| !m.is_empty())
                .map(str::to_string)
        })
        .collect();
    if names.is_empty() {
        return json!({"status": "not_applicable", "reason": null, "source": null, "medicines": []});
    }
    match &c.services.knowledge {
        None => {
            json!({"status": "unavailable", "reason": "not_configured", "source": null, "medicines": []})
        }
        Some(knowledge) => knowledge.identify(&names).await,
    }
}

/// What the prescriber is shown, taken from the chart at this moment.
/// It lists recorded facts and says which checks do not exist. It never says "safe".
async fn safety_review(
    c: &mut Context<'_>,
    prescription: &Prescription,
) -> AppResult<Map<String, Value>> {
    let identity = medication_identity(c, &prescription.items).await;
    let facility = prescription.facility_id.clone();
    let person = c.person.clone();
    let allergy_heads = heads(&mut c.uow, "allergy", &person, &facility).await?;
    let allergies: Vec<_> = allergy_heads
        .iter()
        .filter(|a| current_concern(&a.certainty, &a.status))
        .collect();
    let medications: Vec<_> = heads(&mut c.uow, "medication", &person, &facility)
        .await?
        .into_iter()
        .filter(|m| current_concern(&m.certainty, &m.status))
        .collect();
    let reviews: Vec<_> = c
        .uow
        .chart_reviews(
            &prescription.patient_id,
            &facility,
            std::slice::from_ref(&prescription.visit_id),
        )
        .await?
        .into_iter()
        .filter(|r| r.section == "allergy")
        .collect();
    let review = match reviews.first() {
        None => "not_reviewed".to_string(),
        Some(r) if r.facts_hash != snapshot(&allergy_heads) => "review_out_of_date".to_string(),
        Some(r) => r.decision.clone(),
    };
    let pairs: Vec<(String, String)> = allergies
        .iter()
        .map(|a| (a.id.clone(), a.label.clone()))
        .collect();
    let mut checks = checks();
    checks.insert(
        "medication_identity".into(),
        json!(if identity["status"] == "checked" {
            "rxnorm_via_medapp_gateway"
        } else {
            "unavailable"
        }),
    );
    let mut safety = Map::new();
    safety.insert(
        "allergies".into(),
        Value::Array(
            allergies
                .iter()
                .map(|a| {
                    json!({
                        "id": a.id,
                        "label": a.label,
                        "reaction": a.field("reaction"),
                        "severity": a.field("severity"),
                        "certainty": a.certainty,
                    })
                })
                .collect(),
        ),
    );
    safety.insert("allergy_review".into(), json!(review));
    safety.insert(
        "medications".into(),
        Value::Array(
            medications
                .iter()
                .map(|m| json!({"id": m.id, "label": m.label, "dose": m.field("dose"), "frequency": m.field("frequency")}))
                .collect(),
        ),
    );
    safety.insert(
        "name_matches".into(),
        Value::Array(name_matches(&prescription.items, &pairs)),
    );
    safety.insert("medication_identity".into(), identity);
    safety.insert("checks".into(), Value::Object(checks));
    Ok(safety)
}

async fn own_encounter(
    c: &mut Context<'_>,
    visit: &Visit,
    encounter_id: Option<&str>,
) -> AppResult<()> {
    if let Some(encounter_id) = encounter_id {
        let encounter: Encounter = c.load(encounter_id).await?;
        require(
            encounter.visit_id == visit.id && encounter.author_id == c.member.id,
            "patient_context_mismatch",
            409,
        )?;
    }
    Ok(())
}

fn items(values: &[super::inputs::ItemInput]) -> Vec<Value> {
    values
        .iter()
        .map(|i| serde_json::to_value(i).expect("item serializes"))
        .collect()
}

pub async fn draft(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<PrescriptionInput>()?;
    let visit: Visit = c.load_target().await?;
    require(visit.status == "active", "visit_not_active", 409)?;
    own_encounter(c, &visit, p.encounter_id.as_deref()).await?;
    if let Some(replaces_id) = &p.replaces_id {
        let replaced: Prescription = c.load(replaces_id).await?;
        require(
            replaced.visit_id == visit.id && replaced.status == "issued",
            "prescription_not_replaceable",
            409,
        )?;
    }
    let prescription = Prescription {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        prescriber_id: c.member.id.clone(),
        items: items(&p.items),
        valid_until: p.valid_until.clone(),
        repeats_allowed: p.repeats_allowed,
        note: p.note.clone(),
        encounter_id: p.encounter_id.clone(),
        replaces_id: p.replaces_id.clone(),
        created_at: c.at,
        ..Default::default()
    };
    c.insert(&prescription).await?;
    Ok(prescription.into())
}

async fn editable(c: &mut Context<'_>) -> AppResult<Prescription> {
    let prescription: Prescription = c.load_target().await?;
    require(
        prescription.prescriber_id == c.member.id && prescription.status == "draft",
        "prescription_not_editable",
        409,
    )?;
    Ok(prescription)
}

pub async fn update(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<PrescriptionContent>()?;
    let mut prescription = editable(c).await?;
    prescription.items = items(&p.items);
    prescription.valid_until = p.valid_until.clone();
    prescription.repeats_allowed = p.repeats_allowed;
    prescription.note = p.note.clone();
    c.change(&mut prescription).await?;
    Ok(prescription.into())
}

/// Withdraw a draft or an issued prescription. The issued record itself is never changed.
pub async fn cancel(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut prescription: Prescription = c.load_target().await?;
    require(
        matches!(prescription.status.as_str(), "draft" | "issued"),
        "prescription_not_cancellable",
        409,
    )?;
    prescription.status = "cancelled".into();
    prescription.ended_at = Some(c.at);
    prescription.ended_by = Some(c.member.id.clone());
    prescription.ended_reason = p.reason.clone();
    c.change(&mut prescription).await?;
    c.touch_chart(&prescription.patient_id).await?;
    Ok(prescription.into())
}

pub async fn freeze(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let prescription = editable(c).await?;
    let valid_until = chrono::NaiveDate::parse_from_str(&prescription.valid_until, "%Y-%m-%d")
        .map_err(|_| AppError::rule("prescription_validity_past", 422))?;
    require(valid_until > c.at.date(), "prescription_validity_past", 422)?;
    let scope = c.owns(&prescription.visit_id).await?;
    let patient: Patient = c.load(&prescription.patient_id).await?;
    let safety = safety_review(c, &prescription).await?;
    let signer = &c.services.signer;
    let mut intent = PrescriptionIntent {
        facility_id: prescription.facility_id.clone(),
        patient_id: prescription.patient_id.clone(),
        visit_id: prescription.visit_id.clone(),
        prescription_id: prescription.id.clone(),
        author_id: c.member.id.clone(),
        challenge: identifier(),
        payload_hash: String::new(),
        prescription_version: prescription.version,
        chart_revision: patient.chart_revision,
        scope_id: scope.id,
        scope_version: scope.version,
        membership_version: c.member.version,
        signing_key_id: signer.key_id().into(),
        signing_scheme: signer.scheme().into(),
        signing_approval_reference: signer.approval_reference().into(),
        safety,
        expires_at: c.at.plus_minutes(5),
        ..Default::default()
    };
    intent.payload_hash = digest(&signature_payload(
        &prescription,
        &intent,
        &c.actor.authority_id,
        c.actor.epoch,
    ));
    c.insert(&intent).await?;
    Ok(intent.into())
}

pub async fn issue(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<IssueInput>()?;
    let mut intent: PrescriptionIntent = c.load_target().await?;
    require(
        intent.author_id == c.member.id && intent.status == "frozen" && intent.expires_at > c.at,
        "sign_intent_unavailable",
        409,
    )?;
    require(
        p.professional_confirmation == Value::Bool(true)
            && p.safety_acknowledged == Value::Bool(true),
        "professional_confirmation_required",
        422,
    )?;
    require(
        p.challenge == intent.challenge,
        "sign_challenge_mismatch",
        409,
    )?;
    // Prescribing a medication named like a recorded allergy needs a stated reason.
    let matched = intent
        .safety
        .get("name_matches")
        .and_then(Value::as_array)
        .is_some_and(|m| !m.is_empty());
    require(
        !matched || !p.override_reason.trim().is_empty(),
        "allergy_match_override_required",
        422,
    )?;
    let signer = &c.services.signer;
    require(
        (
            signer.key_id(),
            signer.scheme(),
            signer.approval_reference(),
        ) == (
            intent.signing_key_id.as_str(),
            intent.signing_scheme.as_str(),
            intent.signing_approval_reference.as_str(),
        ),
        "signing_authority_changed",
        409,
    )?;
    let (key_id, scheme, approval) = (
        signer.key_id().to_string(),
        signer.scheme().to_string(),
        signer.approval_reference().to_string(),
    );
    let mut prescription: Prescription = c.load(&intent.prescription_id).await?;
    let scope = c.owns(&prescription.visit_id).await?;
    let patient: Patient = c.load(&prescription.patient_id).await?;
    let visit: Visit = c.load(&prescription.visit_id).await?;
    require(visit.status == "active", "visit_not_active", 409)?;
    require(
        prescription.status == "draft"
            && prescription.version == intent.prescription_version
            && patient.chart_revision == intent.chart_revision
            && scope.id == intent.scope_id
            && scope.version == intent.scope_version
            && c.member.version == intent.membership_version,
        "sign_context_changed",
        409,
    )?;
    require(
        digest(&signature_payload(
            &prescription,
            &intent,
            &c.actor.authority_id,
            c.actor.epoch,
        )) == intent.payload_hash,
        "sign_content_changed",
        409,
    )?;
    let signature = c
        .command
        .signature
        .clone()
        .ok_or_else(|| AppError::internal("signature evidence missing"))?;
    let issued = IssuedPrescription {
        facility_id: prescription.facility_id.clone(),
        patient_id: prescription.patient_id.clone(),
        visit_id: prescription.visit_id.clone(),
        prescription_id: prescription.id.clone(),
        intent_id: intent.id.clone(),
        prescriber_id: c.member.id.clone(),
        prescriber_name: performer_name(&c.member),
        items: prescription.items.clone(),
        valid_until: prescription.valid_until.clone(),
        repeats_allowed: prescription.repeats_allowed,
        note: prescription.note.clone(),
        safety: intent.safety.clone(),
        safety_override_reason: p.override_reason.clone(),
        payload_hash: intent.payload_hash.clone(),
        signature,
        signing_key_id: key_id,
        signing_scheme: scheme,
        signing_approval_reference: approval,
        replaces_id: prescription.replaces_id.clone(),
        issued_at: c.at,
        ..Default::default()
    };
    c.insert(&issued).await?;
    prescription.status = "issued".into();
    c.change(&mut prescription).await?;
    intent.status = "consumed".into();
    c.change(&mut intent).await?;
    if let Some(replaces_id) = &prescription.replaces_id {
        let mut replaced: Prescription = c.load(replaces_id).await?;
        require(
            replaced.status == "issued",
            "prescription_not_replaceable",
            409,
        )?;
        replaced.status = "replaced".into();
        replaced.ended_at = Some(c.at);
        replaced.ended_by = Some(c.member.id.clone());
        replaced.ended_reason = "Replaced by a new prescription".into();
        c.change(&mut replaced).await?;
    }
    c.touch_chart(&patient.id).await?;
    Ok(issued.into())
}
