//! Account erasure: cut one deleted MedApp account out of every clinical authority.
//!
//! The account's OWN rows go, shared rows stay with the account's identifiers replaced by
//! a neutral marker, and immutable evidence is kept (reported as `retained`). The decision
//! table is preserved from the Python service (`app/application/erasure.py`):
//!
//! - control store: fence first; delete context grants, facility contexts, link attempts.
//! - each clinical store: fence first; de-identify memberships (`erased:<membership id>`,
//!   "Deleted user", no credentials, inactive, `terminated`), opening a coverage case for
//!   open work; delete the member's own notifications; end patient links held by the
//!   account; record one `membership.erase`/`link.erase` effect by the neutral actor.
//! - audit entries, receipts and credential reviews keep the acting account id as recorded.

use std::sync::Arc;

use hmac::{Hmac, Mac};
use serde_json::{json, Map, Value};
use sha2::Sha256;

use super::administration::retain_coverage;
use crate::canonical::{canonical, digest};
use crate::domain::escalation::Notification;
use crate::domain::frontdoor::PatientLink;
use crate::domain::policies::Actor;
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::control::erase_control;
use crate::infrastructure::db::Uow;
use crate::services::Services;
use crate::time::{now, Timestamp};

pub const ERASED_SUBJECT_PREFIX: &str = "erased:";
pub const ERASURE_ACTOR: &str = "medapp:account-erasure";
pub const ERASURE_MEMBERSHIP: &str = "account_erasure";
pub const DELETED_NAME: &str = "Deleted user";
pub const PARTICIPANT: &str = "facilityos_service";

/// What erasure deliberately keeps about the account (the receipt's `retained`).
pub fn retained() -> Value {
    json!([
        {
            "category": "erasure_fence",
            "reason": "account id only, in the control store and every clinical store; blocks recreation",
        },
        {
            "category": "deidentified_membership",
            "columns": "fos_membership.id, fos_membership.subject",
            "form": "membership id (a FacilityOS-local id, never the account id); subject is the per-membership marker 'erased:<membership id>'",
            "reason": "membership rows keep their id and role for other members' clinical evidence; subject, name and credential references replaced",
        },
        {
            "category": "immutable_clinical_audit",
            "columns": "fos_audit.actor, fos_receipt.actor, fos_receipt.response.resource.subject, fos_receipt.response.resource.display_name, fos_receipt.response.resource.practitioner_id, fos_receipt.response.resource.credential_reference, fos_receipt.response.resource.medapp_subject, fos_receipt.response.resource.eligibility_snapshot, fos_credential_review.eligibility_snapshot.subject, fos_credential_review.eligibility_snapshot.practitioner_id, fos_credential_review.eligibility_snapshot.reference",
            "form": "raw account id as recorded; in fos_receipt.response also the membership's display name and credential references as they were",
            "reason": "audit entries, operation receipts and credential reviews keep the acting account id as recorded: immutable clinical evidence (PostgreSQL triggers reject UPDATE/DELETE); removing it is an open records decision",
        },
    ])
}

pub fn erased_subject(membership_id: &str) -> String {
    format!("{ERASED_SUBJECT_PREFIX}{membership_id}")
}

async fn effect(
    uow: &mut Uow,
    authority_id: &str,
    action: &str,
    record: AnyRecord,
    at: Timestamp,
) -> AppResult<()> {
    // An inactive authority: the rows are still erased, unannounced.
    let Some(epoch) = uow.authority_epoch(authority_id).await? else {
        return Ok(());
    };
    let actor = Actor::new(
        ERASURE_ACTOR,
        ERASURE_MEMBERSHIP,
        record.facility_id(),
        authority_id,
        epoch,
    );
    let key = format!("{action}:{}:{}", record.id(), record.version());
    let hash = digest(&json!({"resource": record.id(), "version": record.version()}));
    uow.commit_effect(&actor, action, &key, &hash, &record, at)
        .await?;
    Ok(())
}

async fn erase_membership(
    uow: &mut Uow,
    authority_id: &str,
    mut member: Membership,
    at: Timestamp,
) -> AppResult<()> {
    uow.lock_facility(&member.facility_id, true).await?;
    if member.active || member.on_duty {
        // As on any termination: open work goes to a coverage case before access stops.
        retain_coverage(uow, &member).await?;
    }
    if !matches!(member.status.as_str(), "declined" | "terminated") {
        member.status = "terminated".into();
    }
    member.subject = erased_subject(&member.id);
    member.display_name = DELETED_NAME.into();
    member.practitioner_id = None;
    member.credential_reference = None;
    member.credential_version = None;
    member.privileges = vec![];
    member.credential_actions = vec![];
    member.active = false;
    member.on_duty = false;
    member.duty_until = None;
    member.eligible_until = None;
    member.status_reason = "account_erased".into();
    member.version += 1;
    uow.update(&member).await?;
    effect(
        uow,
        authority_id,
        "membership.erase",
        AnyRecord::of(&member),
        at,
    )
    .await
}

/// Erase `subject` from one clinical store; the caller commits the unit of work.
pub async fn erase_account(
    uow: &mut Uow,
    authority_id: &str,
    subject: &str,
    request_id: Option<&str>,
) -> AppResult<Map<String, Value>> {
    require(
        !subject.starts_with(ERASED_SUBJECT_PREFIX),
        "invalid_subject",
        422,
    )?;
    uow.fence_subject(subject, request_id).await?;
    let at = now();
    let (mut memberships, mut notifications, mut links_ended) = (0u64, 0u64, 0u64);
    let members: Vec<Membership> = uow.find(&[("subject", subject.to_sql())]).await?;
    for member in members {
        notifications += uow
            .delete::<Notification>(&[
                ("recipient_id", member.id.to_sql()),
                ("facility_id", member.facility_id.to_sql()),
            ])
            .await?;
        erase_membership(uow, authority_id, member, at).await?;
        memberships += 1;
    }
    let links: Vec<PatientLink> = uow.find(&[("medapp_subject", subject.to_sql())]).await?;
    for mut link in links {
        uow.lock_facility(&link.facility_id, false).await?;
        uow.lock_patient(&link.patient_id, &link.facility_id)
            .await?;
        if link.status != "ended" {
            link.status = "ended".into();
            link.ended_at = Some(at);
            link.ended_by = Some(ERASURE_MEMBERSHIP.into());
            link.ended_reason = "MedApp account deleted".into();
        }
        link.medapp_subject = None;
        link.version += 1;
        uow.update(&link).await?;
        effect(uow, authority_id, "link.erase", AnyRecord::of(&link), at).await?;
        links_ended += 1;
    }
    let mut counts = Map::new();
    counts.insert("memberships_deidentified".into(), json!(memberships));
    counts.insert("notifications".into(), json!(notifications));
    counts.insert("patient_links_ended".into(), json!(links_ended));
    Ok(counts)
}

/// A clinical store could not be erased; the purge is not complete (retry).
#[derive(Debug)]
pub struct ErasureIncomplete(pub String);

/// Control store first (committed: no new context from here), then each clinical store
/// in its own transaction.
pub async fn run(
    services: &Arc<Services>,
    subject: &str,
    request_id: Option<&str>,
) -> Result<Map<String, Value>, ErasureIncomplete> {
    let mut counts = erase_control(&services.control, subject, request_id)
        .await
        .map_err(|_| ErasureIncomplete("control".into()))?;
    for authority_id in services.authorities() {
        let attempt = async {
            let lease = services.tenants.lease(&authority_id)?;
            let mut uow = Uow::begin(&lease.pool, None).await?;
            let found = erase_account(&mut uow, &authority_id, subject, request_id).await?;
            uow.commit().await?;
            Ok::<_, AppError>(found)
        }
        .await;
        match attempt {
            Ok(found) => {
                for (key, value) in found {
                    let total = counts.get(&key).and_then(Value::as_u64).unwrap_or(0)
                        + value.as_u64().unwrap_or(0);
                    counts.insert(key, json!(total));
                }
            }
            Err(_) => {
                tracing::warn!(authority = %authority_id, "account_erasure.store_failed");
                return Err(ErasureIncomplete(authority_id));
            }
        }
    }
    Ok(counts)
}

/// The signed deletion receipt (`shared.erasure.receipts`).
pub fn purge_response(
    subject_id: &str,
    request_id: Option<&str>,
    deleted: Map<String, Value>,
    secret: &str,
) -> AppResult<Value> {
    if secret.is_empty() {
        return Err(AppError::internal("receipt_secret_unconfigured"));
    }
    let mut sorted: Vec<(String, Value)> = deleted
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    sorted.sort_by(|a, b| a.0.cmp(&b.0));
    let claims = json!({
        "v": 1,
        "participant": PARTICIPANT,
        "subject_id": subject_id,
        "request_id": request_id,
        "state": "completed",
        "fenced": true,
        "deleted": Value::Object(sorted.into_iter().collect()),
        "retained": retained(),
        "external": {},
        "issued_at": now().isoformat(),
    });
    let mut key = Hmac::<Sha256>::new_from_slice(secret.as_bytes())
        .map_err(|e| AppError::internal(e.to_string()))?;
    key.update(format!("medapp.deletion-receipt.v1:{PARTICIPANT}").as_bytes());
    let derived = key.finalize().into_bytes();
    let mut mac =
        Hmac::<Sha256>::new_from_slice(&derived).map_err(|e| AppError::internal(e.to_string()))?;
    mac.update(canonical(&claims).as_bytes());
    let signature = hex::encode(mac.finalize().into_bytes());
    Ok(json!({
        "user_id": subject_id,
        "request_id": request_id,
        "deleted": deleted,
        "receipt": {"claims": claims, "signature": signature},
    }))
}
