//! Observations, encounter documentation and institutional signing of notes.

use serde_json::{json, Value};

use super::commands::Context;
use super::inputs::{EditNoteInput, NoteInput, ObservationInput, SignInput};
use crate::canonical::digest;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};

pub fn signature_payload(draft: &Draft, intent: &SignIntent, authority: &str, epoch: i32) -> Value {
    json!({
        "authority": authority,
        "epoch": epoch,
        "facility_id": draft.facility_id,
        "patient_id": draft.patient_id,
        "visit_id": draft.visit_id,
        "encounter_id": draft.encounter_id,
        "author_id": draft.author_id,
        "draft_id": draft.id,
        "draft_version": draft.version,
        "content": draft.content,
        "amends_id": draft.amends_id,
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

pub async fn record_observation(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ObservationInput>()?;
    let visit: Visit = c.load_target().await?;
    require(
        matches!(visit.status.as_str(), "registered" | "active"),
        "visit_not_open",
        409,
    )?;
    if c.member.role != "nurse" {
        c.owns(&visit.id).await?;
    }
    if let Some(amends_id) = &p.amends_id {
        let original: Observation = c.load(amends_id).await?;
        require(
            original.patient_id == visit.patient_id && original.visit_id == visit.id,
            "patient_context_mismatch",
            422,
        )?;
    }
    let observation = Observation {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        performer_id: c.member.id.clone(),
        concept: p.concept.clone(),
        value: p.value.clone(),
        unit: p.unit.clone(),
        effective_at: p.effective_at.utc(),
        amends_id: p.amends_id.clone(),
        ..Default::default()
    };
    require(
        observation.effective_at <= c.at,
        "observation_time_in_future",
        422,
    )?;
    c.insert(&observation).await?;
    c.touch_chart(&visit.patient_id).await?;
    Ok(observation.into())
}

pub async fn create_draft(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<NoteInput>()?;
    let encounter: Encounter = c.load_target().await?;
    require(
        matches!(encounter.status.as_str(), "in_progress" | "signed"),
        "encounter_not_open",
        409,
    )?;
    match &p.amends_id {
        Some(amends_id) => {
            let original: SignedNote = c.load(amends_id).await?;
            require(
                original.patient_id == encounter.patient_id
                    && original.encounter_id == encounter.id,
                "patient_context_mismatch",
                422,
            )?;
        }
        None => require(
            encounter.status == "in_progress",
            "amendment_reference_required",
            409,
        )?,
    }
    let draft = Draft {
        facility_id: encounter.facility_id.clone(),
        patient_id: encounter.patient_id.clone(),
        visit_id: encounter.visit_id.clone(),
        encounter_id: encounter.id.clone(),
        author_id: c.member.id.clone(),
        content: p.content.clone(),
        amends_id: p.amends_id.clone(),
        ..Default::default()
    };
    c.insert(&draft).await?;
    Ok(draft.into())
}

pub async fn edit_draft(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<EditNoteInput>()?;
    let mut draft: Draft = c.load_target().await?;
    require(
        draft.author_id == c.member.id && draft.status == "draft",
        "draft_not_editable",
        409,
    )?;
    draft.content = p.content.clone();
    c.change(&mut draft).await?;
    Ok(draft.into())
}

pub async fn create_sign_intent(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let draft: Draft = c.load_target().await?;
    require(
        draft.author_id == c.member.id && draft.status == "draft",
        "draft_not_signable",
        409,
    )?;
    let scope = c.owns(&draft.visit_id).await?;
    let patient: Patient = c.load(&draft.patient_id).await?;
    let signer = &c.services.signer;
    let mut intent = SignIntent {
        facility_id: draft.facility_id.clone(),
        patient_id: draft.patient_id.clone(),
        visit_id: draft.visit_id.clone(),
        draft_id: draft.id.clone(),
        author_id: c.member.id.clone(),
        challenge: identifier(),
        payload_hash: String::new(),
        draft_version: draft.version,
        chart_revision: patient.chart_revision,
        scope_id: scope.id,
        scope_version: scope.version,
        membership_version: c.member.version,
        signing_key_id: signer.key_id().into(),
        signing_scheme: signer.scheme().into(),
        signing_approval_reference: signer.approval_reference().into(),
        expires_at: c.at.plus_minutes(5),
        ..Default::default()
    };
    intent.payload_hash = digest(&signature_payload(
        &draft,
        &intent,
        &c.actor.authority_id,
        c.actor.epoch,
    ));
    c.insert(&intent).await?;
    Ok(intent.into())
}

pub async fn finalize_sign(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<SignInput>()?;
    let mut intent: SignIntent = c.load_target().await?;
    require(
        intent.author_id == c.member.id && intent.status == "frozen" && intent.expires_at > c.at,
        "sign_intent_unavailable",
        409,
    )?;
    require(
        p.professional_confirmation == Value::Bool(true),
        "professional_confirmation_required",
        422,
    )?;
    require(
        p.challenge == intent.challenge,
        "sign_challenge_mismatch",
        409,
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
    let mut draft: Draft = c.load(&intent.draft_id).await?;
    let scope = c.owns(&draft.visit_id).await?;
    let patient: Patient = c.load(&draft.patient_id).await?;
    require(
        draft.status == "draft"
            && draft.version == intent.draft_version
            && patient.chart_revision == intent.chart_revision
            && scope.id == intent.scope_id
            && scope.version == intent.scope_version
            && c.member.version == intent.membership_version,
        "sign_context_changed",
        409,
    )?;
    require(
        digest(&signature_payload(
            &draft,
            &intent,
            &c.actor.authority_id,
            c.actor.epoch,
        )) == intent.payload_hash,
        "sign_content_changed",
        409,
    )?;
    // The signature was obtained by the signing workflow before this transaction opened.
    let signature = c
        .command
        .signature
        .clone()
        .ok_or_else(|| AppError::internal("signature evidence missing"))?;
    let note = SignedNote {
        facility_id: draft.facility_id.clone(),
        patient_id: draft.patient_id.clone(),
        visit_id: draft.visit_id.clone(),
        encounter_id: draft.encounter_id.clone(),
        draft_id: draft.id.clone(),
        intent_id: intent.id.clone(),
        author_id: c.member.id.clone(),
        content: draft.content.clone(),
        amends_id: draft.amends_id.clone(),
        payload_hash: intent.payload_hash.clone(),
        signature,
        signing_key_id: key_id,
        signing_scheme: scheme,
        signing_approval_reference: approval,
        ..Default::default()
    };
    c.insert(&note).await?;
    draft.status = "signed".into();
    intent.status = "consumed".into();
    c.change(&mut draft).await?;
    c.change(&mut intent).await?;
    let mut encounter: Encounter = c.load(&draft.encounter_id).await?;
    encounter.status = "signed".into();
    c.change(&mut encounter).await?;
    c.touch_chart(&patient.id).await?;
    Ok(note.into())
}
