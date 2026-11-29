//! Only operator-configured routes; leased, bounded and idle-evicted tenant pools.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions};

use crate::config::sqlx_url;
use crate::error::{require, AppError, AppResult};

struct Entry {
    pool: PgPool,
    last_used: Instant,
    users: usize,
}

#[derive(Default)]
struct State {
    pools: HashMap<String, Entry>,
}

pub struct TenantPools {
    urls: BTreeMap<String, String>,
    maximum: usize,
    idle: Duration,
    connections: u32,
    state: Mutex<State>,
}

/// A pool in use; returned on drop so idle eviction never closes a busy pool.
pub struct TenantLease {
    pub authority_id: String,
    pub pool: PgPool,
    owner: Arc<TenantPools>,
}

impl Drop for TenantLease {
    fn drop(&mut self) {
        let mut state = self.owner.state.lock().expect("tenant pool state");
        if let Some(entry) = state.pools.get_mut(&self.authority_id) {
            entry.users = entry.users.saturating_sub(1);
            entry.last_used = Instant::now();
        }
    }
}

pub fn connect_options(url: &str) -> AppResult<PgConnectOptions> {
    sqlx_url(url)
        .parse::<PgConnectOptions>()
        .map_err(|_| AppError::internal("invalid database url"))
        .map(|options| options.application_name("facilityos-core"))
}

impl TenantPools {
    pub fn new(
        urls: BTreeMap<String, String>,
        maximum: usize,
        idle_seconds: u64,
        connections: u32,
    ) -> Arc<Self> {
        Arc::new(TenantPools {
            urls,
            maximum,
            idle: Duration::from_secs(idle_seconds),
            connections: connections.max(1),
            state: Mutex::new(State::default()),
        })
    }

    pub fn authorities(&self) -> Vec<String> {
        self.urls.keys().cloned().collect()
    }

    pub fn configured(&self, authority_id: &str) -> bool {
        self.urls.contains_key(authority_id)
    }

    pub fn lease(self: &Arc<Self>, authority_id: &str) -> AppResult<TenantLease> {
        require(
            self.urls.contains_key(authority_id),
            "required_authority_unavailable",
            503,
        )?;
        let mut closing = Vec::new();
        let pool = {
            let mut state = self.state.lock().expect("tenant pool state");
            let now = Instant::now();
            let idle: Vec<String> = state
                .pools
                .iter()
                .filter(|(_, e)| e.users == 0 && now.duration_since(e.last_used) > self.idle)
                .map(|(id, _)| id.clone())
                .collect();
            for id in idle {
                if let Some(entry) = state.pools.remove(&id) {
                    closing.push(entry.pool);
                }
            }
            if !state.pools.contains_key(authority_id) {
                if state.pools.len() >= self.maximum {
                    let oldest = state
                        .pools
                        .iter()
                        .filter(|(_, e)| e.users == 0)
                        .min_by_key(|(_, e)| e.last_used)
                        .map(|(id, _)| id.clone());
                    let Some(oldest) = oldest else {
                        return Err(AppError::rule("tenant_pool_busy", 503));
                    };
                    if let Some(entry) = state.pools.remove(&oldest) {
                        closing.push(entry.pool);
                    }
                }
                let options = connect_options(&self.urls[authority_id])?;
                // pool_size 3 + max_overflow 2 in the Python service; pre-ping before use.
                let pool = PgPoolOptions::new()
                    .max_connections(self.connections)
                    .min_connections(0)
                    .acquire_timeout(Duration::from_secs(10))
                    .idle_timeout(Some(self.idle))
                    .test_before_acquire(true)
                    .connect_lazy_with(options);
                state.pools.insert(
                    authority_id.to_string(),
                    Entry {
                        pool,
                        last_used: now,
                        users: 0,
                    },
                );
            }
            let entry = state.pools.get_mut(authority_id).expect("pool present");
            entry.users += 1;
            entry.pool.clone()
        };
        for pool in closing {
            tokio::spawn(async move { pool.close().await });
        }
        Ok(TenantLease {
            authority_id: authority_id.to_string(),
            pool,
            owner: Arc::clone(self),
        })
    }

    pub async fn close(&self) {
        let pools: Vec<PgPool> = {
            let mut state = self.state.lock().expect("tenant pool state");
            state.pools.drain().map(|(_, e)| e.pool).collect()
        };
        for pool in pools {
            pool.close().await;
        }
    }
}
