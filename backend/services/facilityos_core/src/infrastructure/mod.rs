//! PostgreSQL stores, tenant pools, security adapters, outbox and broker.

pub mod bus;
pub mod control;
pub mod db;
pub mod medication_knowledge;
pub mod migrations;
pub mod outbox;
pub mod repository;
pub mod security;
pub mod tenants;
pub mod timers;

use sqlx::postgres::PgPool;

use crate::error::AppResult;
use crate::time::now;

/// The worker records that its timers ran, so a stopped worker is visible.
pub async fn beat(pool: &PgPool, component: &str) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO fos_heartbeat (component, beat_at) VALUES ($1, $2) \
         ON CONFLICT (component) DO UPDATE SET beat_at = excluded.beat_at",
    )
    .bind(component)
    .bind(now())
    .execute(pool)
    .await?;
    Ok(())
}
