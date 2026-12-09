//! FacilityOS clinical core: outpatient care, workforce administration and their worker.
//!
//! Layering mirrors the preserved Python service:
//! - `domain`: clinical records, actor/eligibility policy and business rules (no I/O).
//! - `application`: command/query boundaries and clinical workflows.
//! - `infrastructure`: PostgreSQL stores, tenant pools, security adapters, outbox, timers.
//! - `api`: HTTP transport (Axum), request validation and the route inventory.
//!
//! The service preserves the control and tenant databases (current Rust heads
//! `fos_control_0003` / `fos_tenant_0014`) and keeps the baseline HTTP contract, idempotency,
//! signature digests, audit, outbox envelopes and erasure fences byte-compatible.

pub mod api;
pub mod application;
pub mod canonical;
pub mod config;
pub mod contract;
pub mod domain;
pub mod error;
pub mod infrastructure;
pub mod seed_demo;
pub mod services;
pub mod time;

pub use error::{require, AppError, AppResult};
pub use time::Timestamp;
