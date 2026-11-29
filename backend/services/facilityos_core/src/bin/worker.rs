//! `facilityos-worker`: duty/eligibility expiry, escalation timers and outbox delivery.
//!
//! Timers and event delivery run as independent loops so duty expiry and escalation
//! progress even when the broker is unavailable. Nothing escalates while this is stopped;
//! `/workerz` on the API reports a stale heartbeat.

use std::sync::Arc;
use std::time::Duration;

use facilityos::config::Settings;
use facilityos::infrastructure::bus::EventBus;
use facilityos::infrastructure::outbox::{domain_event_body, publish_one};
use facilityos::infrastructure::tenants::TenantPools;
use facilityos::infrastructure::{beat, timers};

async fn timer_loop(settings: Arc<Settings>, pools: Arc<TenantPools>) {
    loop {
        for authority in settings.tenant_databases.keys() {
            let mut healthy = true;
            match pools.lease(authority) {
                Ok(lease) => {
                    if timers::expire_due_members(&lease.pool, authority)
                        .await
                        .is_err()
                    {
                        healthy = false;
                        tracing::error!(authority = %authority, "facilityos.workforce_timer_unavailable");
                    }
                    let escalation = async {
                        timers::escalate_overdue(&lease.pool, authority, 100).await?;
                        timers::raise_unacknowledged(&lease.pool, authority, 100).await?;
                        // Recorded only after every timer ran for this authority.
                        if healthy {
                            beat(&lease.pool, "timers").await?;
                        }
                        Ok::<_, facilityos::AppError>(())
                    };
                    if escalation.await.is_err() {
                        tracing::error!(authority = %authority, "facilityos.escalation_timer_unavailable");
                    }
                }
                Err(_) => {
                    tracing::error!(authority = %authority, "facilityos.escalation_timer_unavailable")
                }
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn event_loop(settings: Arc<Settings>, pools: Arc<TenantPools>, bus: Arc<EventBus>) {
    loop {
        for authority in settings.tenant_databases.keys() {
            let Ok(lease) = pools.lease(authority) else {
                tracing::error!(authority = %authority, "facilityos.outbox_authority_unavailable");
                continue;
            };
            for _ in 0..100 {
                let bus = Arc::clone(&bus);
                // The persisted event id and body are retained across crashes and retries.
                let published = publish_one(&lease.pool, |envelope| async move {
                    let (kind, body) = domain_event_body(&envelope)?;
                    let id = envelope
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .to_string();
                    bus.publish(&kind, &id, body).await
                })
                .await;
                match published {
                    Ok(true) => continue,
                    Ok(false) => break,
                    Err(_) => {
                        tracing::error!(authority = %authority, "facilityos.outbox_authority_unavailable");
                        break;
                    }
                }
            }
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let settings = Arc::new(Settings::from_env()?);
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(settings.log_level.to_lowercase()));
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .init();
    let pools = TenantPools::new(
        settings.tenant_databases.clone(),
        settings.max_tenant_pools,
        settings.pool_idle_seconds,
        settings.tenant_pool_size,
    );
    let bus = Arc::new(EventBus::new(&settings.amqp_url));
    tracing::info!(
        authorities = settings.tenant_databases.len(),
        "facilityos.worker_started"
    );
    let timers = tokio::spawn(timer_loop(Arc::clone(&settings), Arc::clone(&pools)));
    let events = tokio::spawn(event_loop(
        Arc::clone(&settings),
        Arc::clone(&pools),
        Arc::clone(&bus),
    ));
    tokio::select! {
        _ = tokio::signal::ctrl_c() => tracing::info!("facilityos.worker_stopping"),
        result = timers => tracing::error!(?result, "facilityos.timer_loop_exited"),
        result = events => tracing::error!(?result, "facilityos.event_loop_exited"),
    }
    pools.close().await;
    bus.close().await;
    Ok(())
}
