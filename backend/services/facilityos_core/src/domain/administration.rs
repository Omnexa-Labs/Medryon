//! Facility configuration and workforce evidence.

use serde_json::{Map, Value};

use crate::record;
use crate::time::Timestamp;

fn s(value: &str) -> String {
    value.to_string()
}

record! {
    pub struct Facility = "facility" {
        display_name: String,
        organization_name: String,
        country: String,
        timezone: String,
        registration_reference: String,
    }
}

record! {
    pub struct Unit = "unit" {
        code: String,
        display_name: String,
        active: bool = true,
    }
}

record! {
    pub struct Service = "service" {
        code: String,
        display_name: String,
        unit_id: String,
        active: bool = true,
        /// Minutes a waiting visit may wait per class; empty means no approved limit.
        #[sqlx(json)]
        waiting_limits: Map<String, Value>,
        /// Most waiting visits, and most active visits per clinician; None means no limit.
        queue_capacity: Option<i32>,
        clinician_capacity: Option<i32>,
        /// Who an unacknowledged escalation is raised to, and after how many minutes.
        escalation_lead_id: Option<String>,
        escalation_after_minutes: Option<i32>,
        /// Minutes a non-critical result may wait for its owner's acknowledgement.
        result_limit_minutes: Option<i32>,
    }
}

impl Service {
    pub fn waiting_limit(&self, class: &str) -> Option<i64> {
        self.waiting_limits.get(class).and_then(Value::as_i64)
    }
}

record! {
    pub struct CredentialReview = "credential_review" {
        membership_id: String,
        reviewer_id: String,
        evidence_reference: String,
        decision: String,
        reason: String,
        assertion_hash: String,
        issuer: String,
        sequence: i32,
        reviewed_at: Timestamp,
        #[sqlx(json)]
        eligibility_snapshot: Map<String, Value>,
    }
}

record! {
    pub struct CoverageCase = "coverage_case" {
        membership_id: String,
        service: String,
        reason: String,
        status: String = s("awaiting_acceptance"),
        created_at: Timestamp,
        accepted_by: Option<String>,
        accepted_at: Option<Timestamp>,
    }
}

/// A verified, pinned-issuer eligibility assertion.
#[derive(Debug, Clone)]
pub struct EligibilityEvidence {
    pub subject: String,
    pub facility_id: String,
    pub role: String,
    pub service: String,
    pub practitioner_id: String,
    pub reference: String,
    pub sequence: i64,
    pub status: String,
    pub expires_at: Timestamp,
    pub actions: Vec<String>,
    pub issuer: String,
    pub assertion_hash: String,
    pub key_id: String,
}
