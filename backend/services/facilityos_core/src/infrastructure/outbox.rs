//! Claim/send/finish: no broker I/O inside domain transactions or row locks.

use std::future::Future;

use serde_json::{json, Value};
use sqlx::postgres::PgPool;
use sqlx::types::Json;

use crate::domain::records::identifier;
use crate::error::AppResult;
use crate::time::{now, Timestamp};

/// Lease one due event, publish it outside any transaction, then mark the outcome.
/// Returns false when nothing was due.
pub async fn publish_one<F, Fut>(pool: &PgPool, publish: F) -> AppResult<bool>
where
    F: FnOnce(Value) -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    let token = identifier();
    let at = now();
    let mut tx = pool.begin().await?;
    let row: Option<(String, Json<Value>, i32)> = sqlx::query_as(
        "SELECT id, envelope, attempts FROM fos_outbox \
         WHERE published_at IS NULL AND next_attempt_at <= $1 AND (leased_until IS NULL OR leased_until <= $1) \
         ORDER BY next_attempt_at, id LIMIT 1 FOR UPDATE SKIP LOCKED",
    )
    .bind(at)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((event_id, envelope, attempts)) = row else {
        tx.commit().await?;
        return Ok(false);
    };
    let attempts = attempts + 1;
    sqlx::query(
        "UPDATE fos_outbox SET lease_token = $2, leased_until = $3, attempts = $4 WHERE id = $1",
    )
    .bind(&event_id)
    .bind(&token)
    .bind(at.plus_seconds(60))
    .bind(attempts)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    match publish(envelope.0).await {
        Ok(()) => {
            sqlx::query(
                "UPDATE fos_outbox SET published_at = $3, lease_token = NULL, leased_until = NULL WHERE id = $1 AND lease_token = $2",
            )
            .bind(&event_id)
            .bind(&token)
            .bind(now())
            .execute(pool)
            .await?;
        }
        Err(reason) => {
            tracing::warn!(reason = %reason, "facilityos.outbox_publish_failed");
            let delay = 300i64.min(2i64.pow(attempts.clamp(0, 8) as u32));
            sqlx::query(
                "UPDATE fos_outbox SET lease_token = NULL, leased_until = NULL, next_attempt_at = $3 WHERE id = $1 AND lease_token = $2",
            )
            .bind(&event_id)
            .bind(&token)
            .bind(now().plus_seconds(delay))
            .execute(pool)
            .await?;
        }
    }
    Ok(true)
}

/// The `shared.events.DomainEvent` JSON body for a persisted envelope (same id and data).
pub fn domain_event_body(envelope: &Value) -> Result<(String, Vec<u8>), String> {
    let text = |name: &str| {
        envelope
            .get(name)
            .and_then(Value::as_str)
            .map(str::to_string)
    };
    let id = text("id").ok_or("envelope id")?;
    let kind = text("type").ok_or("envelope type")?;
    let source = text("source").ok_or("envelope source")?;
    let time = text("time")
        .and_then(|t| Timestamp::parse(&t))
        .ok_or("envelope time")?;
    // pydantic: Python isoformat digits (6 or none) with a `Z` suffix for UTC.
    let iso = time.isoformat();
    let time = format!("{}Z", iso.strip_suffix("+00:00").unwrap_or(&iso));
    let body = json!({
        "id": id,
        "type": kind,
        "source": source,
        "subject": envelope.get("subject").cloned().unwrap_or(Value::Null),
        "time": time,
        "data": envelope.get("data").cloned().unwrap_or_else(|| json!({})),
        "specversion": envelope.get("specversion").cloned().unwrap_or_else(|| json!("1.0")),
    });
    Ok((kind, serde_json::to_vec(&body).map_err(|e| e.to_string())?))
}
