//! Timer transition for expired local duty/eligibility; no remote transport required.

use serde_json::json;
use sqlx::postgres::PgPool;

use super::administration::retain_coverage;
use crate::canonical::digest;
use crate::domain::policies::{is_clinical, Actor};
use crate::domain::records::{AnyRecord, Membership};
use crate::error::AppResult;
use crate::infrastructure::db::Uow;
use crate::time::now;

pub async fn expire_member(pool: &PgPool, actor: &Actor) -> AppResult<bool> {
    let mut uow = Uow::begin(pool, None).await?;
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, true).await?;
    uow.lock_memberships(std::slice::from_ref(&actor.membership_id))
        .await?;
    let mut member: Membership = uow.get(&actor.membership_id).await?;
    let at = now();
    let due = member.duty_until.is_some_and(|until| until <= at)
        || (is_clinical(&member.role) && member.eligible_until.is_some_and(|until| until <= at));
    if !member.active || !member.on_duty || !due {
        uow.commit().await?;
        return Ok(false);
    }
    let key = format!("expiry-{}-{}", member.id, member.version);
    member.on_duty = false;
    member.status_reason = "Duty or professional eligibility expired".into();
    retain_coverage(&mut uow, &member).await?;
    uow.change(&mut member).await?;
    let hash = digest(&json!({"member": member.id, "version": member.version}));
    uow.commit_effect(
        actor,
        "member.expire",
        &key,
        &hash,
        &AnyRecord::of(&member),
        at,
    )
    .await?;
    uow.commit().await?;
    Ok(true)
}
