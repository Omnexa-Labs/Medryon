//! Controlled link between a local record and a MedAPP account. Nothing is imported or disclosed.

use rand::Rng;
use serde_json::{json, Value};

use super::commands::Context;
use super::inputs::ReasonInput;
use crate::canonical::{digest, sha256_hex};
use crate::domain::administration::Facility;
use crate::domain::frontdoor::PatientLink;
use crate::domain::policies::Actor;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::time::{now, Timestamp};

/// Unambiguous characters; about 49 bits, single use, short lived.
pub const ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
pub const CODE_LENGTH: usize = 10;
pub const CODE_MINUTES: i64 = 15;

pub fn random_code(length: usize) -> String {
    let mut rng = rand::rngs::OsRng;
    (0..length)
        .map(|_| ALPHABET[rng.gen_range(0..ALPHABET.len())] as char)
        .collect()
}

pub fn code_hash(code: &str) -> String {
    let normalized: String = code
        .to_uppercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect();
    sha256_hex(&normalized)
}

/// Staff start a link. The account is named later, by its holder entering the code.
pub async fn request_link(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let patient: Patient = c.load_target().await?;
    require(
        patient.record_status == "active",
        "patient_record_duplicate",
        409,
    )?;
    let links: Vec<PatientLink> = c.uow.find(&[("patient_id", patient.id.to_sql())]).await?;
    for mut link in links {
        if link.status == "pending" && link.expires_at <= c.at {
            link.status = "ended".into();
            link.ended_at = Some(c.at);
            link.ended_by = Some(c.member.id.clone());
            link.ended_reason = "Code expired".into();
            c.change(&mut link).await?;
        } else {
            require(link.status == "ended", "patient_link_exists", 409)?;
        }
    }
    let code = random_code(CODE_LENGTH);
    let link = PatientLink {
        facility_id: patient.facility_id.clone(),
        patient_id: patient.id.clone(),
        code_hash: code_hash(&code),
        expires_at: c.at.plus_minutes(CODE_MINUTES),
        requested_by: c.member.id.clone(),
        requested_at: c.at,
        ..Default::default()
    };
    c.insert(&link).await?;
    // Shown to the registrar once; a lost response needs a new request, not a replay.
    c.once.insert("link_code".into(), json!(code));
    Ok(link.into())
}

pub async fn end_link(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut link: PatientLink = c.load_target().await?;
    require(link.status != "ended", "patient_link_ended", 409)?;
    link.status = "ended".into();
    link.ended_at = Some(c.at);
    link.ended_by = Some(c.member.id.clone());
    link.ended_reason = p.reason.clone();
    c.change(&mut link).await?;
    Ok(link.into())
}

// --- the account holder's own operations (no facility membership or chart access) ---

async fn holder_actor(
    uow: &mut Uow,
    authority_id: &str,
    facility_id: &str,
    subject: &str,
) -> AppResult<Actor> {
    let epoch = uow
        .authority_epoch(authority_id)
        .await?
        .ok_or(AppError::rule("resource_unavailable", 404))?;
    Ok(Actor::with_purpose(
        subject,
        "patient",
        facility_id,
        authority_id,
        epoch,
        "patient_link",
    ))
}

async fn commit_link(
    uow: &mut Uow,
    actor: &Actor,
    action: &str,
    link: &PatientLink,
    at: Timestamp,
) -> AppResult<()> {
    let hash = digest(&json!({"link": link.id, "version": link.version}));
    uow.commit_effect(actor, action, &link.id, &hash, &AnyRecord::of(link), at)
        .await?;
    Ok(())
}

async fn view(uow: &mut Uow, link: &PatientLink) -> AppResult<Value> {
    let facility: Facility = uow.get(&link.facility_id).await?;
    // The holder learns which facility is linked, not any record content.
    Ok(json!({
        "id": link.id,
        "facility_name": facility.display_name,
        "status": link.status,
        "confirmed_at": link.confirmed_at,
    }))
}

/// Bind the caller's own account to the record whose code they were given.
pub async fn confirm(
    pool: &sqlx::PgPool,
    authority_id: &str,
    subject: &str,
    code: &str,
) -> AppResult<Option<Value>> {
    let mut uow = Uow::begin(pool, Some(subject)).await?;
    let found: Vec<PatientLink> = uow.find(&[("code_hash", code_hash(code).to_sql())]).await?;
    let Some(first) = found.into_iter().next() else {
        uow.commit().await?;
        return Ok(None);
    };
    let actor = holder_actor(&mut uow, authority_id, &first.facility_id, subject).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    uow.lock_patient(&first.patient_id, &actor.facility_id)
        .await?;
    let mut link: PatientLink = uow.get(&first.id).await?;
    let at = now();
    require(
        link.status == "pending" && link.expires_at > at,
        "link_code_unavailable",
        409,
    )?;
    // One account maps to one record here; a second match means duplicate records.
    let linked = uow
        .exists::<PatientLink>(&[
            ("facility_id", link.facility_id.to_sql()),
            ("medapp_subject", subject.to_sql()),
            ("status", "active".to_sql()),
        ])
        .await?;
    require(!linked, "account_already_linked", 409)?;
    link.status = "active".into();
    link.medapp_subject = Some(subject.into());
    link.confirmed_at = Some(at);
    link.version += 1;
    uow.update(&link).await?;
    commit_link(&mut uow, &actor, "link.confirm", &link, at).await?;
    let result = view(&mut uow, &link).await?;
    uow.commit().await?;
    Ok(Some(result))
}

pub async fn mine(pool: &sqlx::PgPool, subject: &str) -> AppResult<Vec<Value>> {
    let mut uow = Uow::begin(pool, Some(subject)).await?;
    let links: Vec<PatientLink> = uow
        .find(&[
            ("medapp_subject", subject.to_sql()),
            ("status", "active".to_sql()),
        ])
        .await?;
    let mut items = Vec::new();
    for link in &links {
        items.push(view(&mut uow, link).await?);
    }
    uow.commit().await?;
    Ok(items)
}

pub async fn revoke(
    pool: &sqlx::PgPool,
    authority_id: &str,
    subject: &str,
    link_id: &str,
) -> AppResult<bool> {
    let mut uow = Uow::begin(pool, Some(subject)).await?;
    let found: Vec<PatientLink> = uow
        .find(&[
            ("id", link_id.to_sql()),
            ("medapp_subject", subject.to_sql()),
            ("status", "active".to_sql()),
        ])
        .await?;
    let Some(first) = found.into_iter().next() else {
        uow.commit().await?;
        return Ok(false);
    };
    let actor = holder_actor(&mut uow, authority_id, &first.facility_id, subject).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    uow.lock_patient(&first.patient_id, &actor.facility_id)
        .await?;
    let mut link: PatientLink = uow.get(link_id).await?;
    let at = now();
    if link.status != "active" {
        uow.commit().await?;
        return Ok(false);
    }
    link.status = "ended".into();
    link.ended_at = Some(at);
    link.ended_by = Some("account_holder".into());
    link.ended_reason = "Ended by the account holder".into();
    link.version += 1;
    uow.update(&link).await?;
    commit_link(&mut uow, &actor, "link.revoke", &link, at).await?;
    uow.commit().await?;
    Ok(true)
}
