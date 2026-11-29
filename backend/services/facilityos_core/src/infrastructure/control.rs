//! The control store: rebuildable context grants, opaque facility contexts, link-code
//! attempt counters and the control side of account erasure.

use std::sync::Arc;

use base64::Engine;
use rand::RngCore;
use serde_json::{json, Value};
use sqlx::postgres::PgPool;
use sqlx::{Postgres, Transaction};

use super::db::{check_caller, fence_subject, ErasureGuard, Uow};
use super::tenants::TenantPools;
use crate::canonical::sha256_hex;
use crate::domain::administration::Facility;
use crate::domain::policies::Actor;
use crate::domain::records::{Membership, ToSql};
use crate::error::{require, AppResult};
use crate::infrastructure::security::Principal;
use crate::time::{now, Timestamp};

pub fn handle_hash(handle: &str) -> String {
    sha256_hex(handle)
}

/// `secrets.token_urlsafe(32)`.
pub fn token_urlsafe(bytes: usize) -> String {
    let mut buffer = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut buffer);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(buffer)
}

async fn begin(
    pool: &PgPool,
    subject: Option<&str>,
) -> AppResult<(Transaction<'static, Postgres>, ErasureGuard)> {
    let mut tx = pool.begin().await?;
    let subject = check_caller(&mut tx, subject).await?;
    Ok((tx, ErasureGuard::for_subject(subject)))
}

#[derive(sqlx::FromRow)]
struct GrantRow {
    id: String,
    subject: String,
    authority_id: String,
    epoch: i32,
    facility_id: String,
    membership_id: String,
    label: String,
    active: bool,
}

pub struct Contexts {
    pub control: PgPool,
    pub tenants: Arc<TenantPools>,
}

impl Contexts {
    /// The operator map is the only routing source. A grant is a rebuildable projection:
    /// invitation acceptance and clinical authorization stay in the tenant.
    pub async fn discover(&self, principal: &Principal) -> AppResult<()> {
        let subject = (!principal.is_service()).then_some(principal.subject.as_str());
        for authority_id in self.tenants.authorities() {
            let lease = self.tenants.lease(&authority_id)?;
            let mut uow = Uow::begin(&lease.pool, subject).await?;
            let authority: Option<(i32, bool)> =
                sqlx::query_as("SELECT epoch, active FROM fos_authority WHERE id = $1")
                    .bind(&authority_id)
                    .fetch_optional(uow.conn())
                    .await?;
            let Some((epoch, true)) = authority else {
                continue;
            };
            let members = uow
                .find::<Membership>(&[("subject", principal.subject.to_sql())])
                .await?;
            let at = now();
            let mut grants = Vec::new();
            for member in members {
                let visible = member.active
                    || (member.status == "invited"
                        && member.invitation_expires_at.is_some_and(|e| e > at));
                let Some(facility) = uow.try_get::<Facility>(&member.facility_id).await? else {
                    continue;
                };
                let name: String = facility.display_name.chars().take(100).collect();
                let invitation = if member.status == "invited" {
                    " · Invitation"
                } else {
                    ""
                };
                let label: String = format!("{name} · {}{invitation}", member.role)
                    .chars()
                    .take(160)
                    .collect();
                let id = uuid::Uuid::new_v5(
                    &uuid::Uuid::NAMESPACE_URL,
                    format!("facilityos/grant/{authority_id}/{}", member.id).as_bytes(),
                );
                grants.push(GrantRow {
                    id: id.to_string(),
                    subject: member.subject.clone(),
                    authority_id: authority_id.clone(),
                    epoch,
                    facility_id: member.facility_id.clone(),
                    membership_id: member.id.clone(),
                    label,
                    active: visible,
                });
            }
            uow.commit().await?;
            let (mut tx, _) = begin(&self.control, subject).await?;
            for g in grants {
                sqlx::query(
                    "INSERT INTO fos_context_grant (id, subject, authority_id, epoch, facility_id, membership_id, label, active) \
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) \
                     ON CONFLICT (subject, authority_id, membership_id) DO UPDATE SET label = excluded.label, epoch = excluded.epoch, active = excluded.active",
                )
                .bind(&g.id)
                .bind(&g.subject)
                .bind(&g.authority_id)
                .bind(g.epoch)
                .bind(&g.facility_id)
                .bind(&g.membership_id)
                .bind(&g.label)
                .bind(g.active)
                .execute(&mut *tx)
                .await?;
            }
            tx.commit().await?;
        }
        Ok(())
    }

    pub async fn grants(&self, principal: &Principal) -> AppResult<Vec<Value>> {
        self.discover(principal).await?;
        let (mut tx, _) = begin(&self.control, Some(&principal.subject)).await?;
        let rows: Vec<(String, String)> =
            sqlx::query_as("SELECT id, label FROM fos_context_grant WHERE subject = $1 AND active IS TRUE ORDER BY label, id")
                .bind(&principal.subject)
                .fetch_all(&mut *tx)
                .await?;
        tx.commit().await?;
        Ok(rows
            .into_iter()
            .map(|(id, label)| json!({"id": id, "label": label}))
            .collect())
    }

    pub async fn create(&self, principal: &Principal, grant_id: &str) -> AppResult<Value> {
        require(
            principal.session_id.is_some(),
            "facility_session_required",
            403,
        )?;
        let (mut tx, mut guard) = begin(&self.control, Some(&principal.subject)).await?;
        let grant: Option<GrantRow> =
            sqlx::query_as("SELECT * FROM fos_context_grant WHERE id = $1")
                .bind(grant_id)
                .fetch_optional(&mut *tx)
                .await?;
        let grant = grant.filter(|g| g.active && g.subject == principal.subject);
        require(grant.is_some(), "resource_unavailable", 404)?;
        let grant = grant.expect("checked");
        let handle = token_urlsafe(32);
        let expires_at = now().plus_minutes(15);
        guard
            .check_writes(&mut tx, vec![principal.subject.clone()])
            .await?;
        sqlx::query(
            "INSERT INTO fos_facility_context (handle_hash, grant_id, subject, session_id, expires_at, revoked) VALUES ($1, $2, $3, $4, $5, FALSE)",
        )
        .bind(handle_hash(&handle))
        .bind(&grant.id)
        .bind(&principal.subject)
        .bind(&principal.session_id)
        .bind(expires_at)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(json!({"handle": handle, "label": grant.label, "expires_at": expires_at.isoformat()}))
    }

    pub async fn resolve(&self, principal: &Principal, handle: &str) -> AppResult<Actor> {
        require(
            principal.session_id.is_some(),
            "facility_session_required",
            403,
        )?;
        let (mut tx, _) = begin(&self.control, Some(&principal.subject)).await?;
        let context: Option<(String, String, Option<String>, Timestamp, bool)> = sqlx::query_as(
            "SELECT grant_id, subject, session_id, expires_at, revoked FROM fos_facility_context WHERE handle_hash = $1",
        )
        .bind(handle_hash(handle))
        .fetch_optional(&mut *tx)
        .await?;
        let Some((grant_id, subject, session_id, expires_at, revoked)) = context else {
            return Err(crate::error::AppError::rule(
                "facility_context_unavailable",
                403,
            ));
        };
        require(!revoked, "facility_context_unavailable", 403)?;
        require(
            subject == principal.subject
                && session_id == principal.session_id
                && expires_at > now(),
            "facility_context_unavailable",
            403,
        )?;
        let grant: Option<GrantRow> =
            sqlx::query_as("SELECT * FROM fos_context_grant WHERE id = $1")
                .bind(&grant_id)
                .fetch_optional(&mut *tx)
                .await?;
        tx.commit().await?;
        let grant = grant.filter(|g| g.active && g.subject == principal.subject);
        require(grant.is_some(), "facility_context_unavailable", 403)?;
        let g = grant.expect("checked");
        Ok(Actor::new(
            &principal.subject,
            &g.membership_id,
            &g.facility_id,
            &g.authority_id,
            g.epoch,
        ))
    }
}

pub const MAX_LINK_ATTEMPTS: i32 = 5;
pub const LINK_WINDOW_MINUTES: i64 = 15;

/// Bound how often one account may try link codes. Clinical stores are never consulted.
pub struct LinkAttempts {
    pub control: PgPool,
}

impl LinkAttempts {
    /// Count the attempt before any code is looked up, so parallel guesses all count.
    pub async fn begin(&self, subject: &str) -> AppResult<()> {
        let (mut tx, mut guard) = begin(&self.control, Some(subject)).await?;
        let row: Option<(i32, Timestamp)> =
            sqlx::query_as("SELECT attempts, window_started_at FROM fos_link_attempt WHERE subject = $1 FOR UPDATE")
                .bind(subject)
                .fetch_optional(&mut *tx)
                .await?;
        let at = now();
        let allowed = match row {
            None => {
                guard
                    .check_writes(&mut tx, vec![subject.to_string()])
                    .await?;
                sqlx::query("INSERT INTO fos_link_attempt (subject, attempts, window_started_at) VALUES ($1, 1, $2)")
                    .bind(subject)
                    .bind(at)
                    .execute(&mut *tx)
                    .await?;
                true
            }
            Some((_, started))
                if at.seconds_since(&started) >= (LINK_WINDOW_MINUTES * 60) as f64 =>
            {
                sqlx::query("UPDATE fos_link_attempt SET attempts = 1, window_started_at = $2 WHERE subject = $1")
                    .bind(subject)
                    .bind(at)
                    .execute(&mut *tx)
                    .await?;
                true
            }
            Some((attempts, _)) => {
                let allowed = attempts < MAX_LINK_ATTEMPTS;
                if allowed {
                    sqlx::query(
                        "UPDATE fos_link_attempt SET attempts = attempts + 1 WHERE subject = $1",
                    )
                    .bind(subject)
                    .execute(&mut *tx)
                    .await?;
                }
                allowed
            }
        };
        tx.commit().await?;
        require(allowed, "link_attempts_exceeded", 429)
    }

    pub async fn succeeded(&self, subject: &str) -> AppResult<()> {
        let (mut tx, _) = begin(&self.control, Some(subject)).await?;
        sqlx::query("DELETE FROM fos_link_attempt WHERE subject = $1")
            .bind(subject)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}

/// Fence first, then delete the account's grants, contexts and link attempts.
pub async fn erase_control(
    control: &PgPool,
    subject: &str,
    request_id: Option<&str>,
) -> AppResult<serde_json::Map<String, Value>> {
    let mut tx = control.begin().await?;
    fence_subject(&mut tx, subject, request_id).await?;
    let mut counts = serde_json::Map::new();
    for (key, table) in [
        ("context_grants", "fos_context_grant"),
        ("facility_contexts", "fos_facility_context"),
        ("link_attempts", "fos_link_attempt"),
    ] {
        let deleted = sqlx::query(&format!("DELETE FROM {table} WHERE subject = $1"))
            .bind(subject)
            .execute(&mut *tx)
            .await?
            .rows_affected();
        counts.insert(key.into(), json!(deleted));
    }
    tx.commit().await?;
    Ok(counts)
}
