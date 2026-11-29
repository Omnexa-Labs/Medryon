//! In-app notices. Delivery or reading is never acknowledgement of the work itself.

use serde_json::{json, Value};

use super::commands::Context;
use super::queries::{time_cursor, time_position};
use crate::domain::escalation::Notification;
use crate::domain::policies::authorize;
use crate::domain::records::*;
use crate::error::{require, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::Workspace;
use crate::time::{now, Timestamp};

/// The source record a notice points at (any record with a service).
pub struct Source<'a> {
    pub kind: &'a str,
    pub id: &'a str,
    pub facility_id: &'a str,
    pub service: &'a str,
}

/// Record one notice per member, category and source; a repeat is ignored.
pub async fn notify(
    uow: &mut Uow,
    source: &Source<'_>,
    recipient_id: &str,
    category: &str,
    at: Timestamp,
    service: Option<&str>,
) -> AppResult<()> {
    let exists = uow
        .exists::<Notification>(&[
            ("recipient_id", recipient_id.to_sql()),
            ("category", category.to_sql()),
            ("reference_id", source.id.to_sql()),
        ])
        .await?;
    if exists {
        return Ok(());
    }
    uow.insert(&Notification {
        facility_id: source.facility_id.into(),
        recipient_id: recipient_id.into(),
        category: category.into(),
        service: service.unwrap_or(source.service).into(),
        reference_kind: source.kind.into(),
        reference_id: source.id.into(),
        created_at: at,
        ..Default::default()
    })
    .await
}

pub async fn mark_read(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut notice: Notification = c.load_target().await?;
    require(
        notice.recipient_id == c.member.id,
        "resource_unavailable",
        404,
    )?;
    if notice.read_at.is_none() {
        notice.read_at = Some(c.at);
        c.change(&mut notice).await?;
    }
    Ok(notice.into())
}

pub async fn mine(
    ws: &Workspace,
    unread: bool,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, false).await?;
    let member: Membership = uow.get(&actor.membership_id).await?;
    // Not audited as a clinical read: notices carry no patient content.
    authorize(&member, actor, "notification.list", now())?;
    let rows = uow
        .notification_page(&member.id, unread, time_position(after)?, limit as i64 + 1)
        .await?;
    let unread_count = uow
        .count::<Notification>(&[("recipient_id", member.id.to_sql()), ("read_at", null())])
        .await?;
    uow.commit().await?;
    let next =
        (rows.len() > limit).then(|| time_cursor(&rows[limit - 1].created_at, &rows[limit - 1].id));
    Ok(json!({
        "items": rows.iter().take(limit).map(public).collect::<Vec<_>>(),
        "next_cursor": next,
        "unread": unread_count,
    }))
}
