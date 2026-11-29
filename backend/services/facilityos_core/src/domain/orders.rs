//! Orders, specimens, verified laboratory results and owned result review.

use serde_json::Value;

use crate::record;
use crate::time::Timestamp;

fn s(value: &str) -> String {
    value.to_string()
}

/// Work still to be fulfilled; a reported order's remaining work is its result review.
pub const OPEN_ORDER: &[&str] = &["requested", "collected", "in_progress"];
pub const OPEN_REVIEW: &[&str] = &["open", "acknowledged"];

record! {
    pub struct Order = "order" {
        patient_id: String,
        visit_id: String,
        category: String,
        test_name: String,
        priority: String,
        clinical_note: String,
        specimen_type: String,
        performing_service: String,
        requester_id: String,
        requester_service: String,
        /// Accountable for the result; moves with accepted responsibility, never by itself.
        owner_id: String,
        encounter_id: Option<String>,
        code_system: Option<String>,
        code: Option<String>,
        code_version: Option<String>,
        status: String = s("requested"),
        requested_at: Timestamp,
        ended_at: Option<Timestamp>,
        ended_by: Option<String>,
        ended_reason: String,
    }
}

record! {
    pub struct Specimen = "specimen" {
        patient_id: String,
        visit_id: String,
        order_id: String,
        specimen_type: String,
        accession: String,
        collected_by: String,
        collected_at: Timestamp,
        status: String = s("collected"),
        received_by: Option<String>,
        received_at: Option<Timestamp>,
        rejected_by: Option<String>,
        rejected_at: Option<Timestamp>,
        rejected_reason: String,
    }
}

record! {
    /// Working entry by the laboratory. It is not a result until it is verified.
    pub struct LabReport = "lab_report" {
        patient_id: String,
        visit_id: String,
        order_id: String,
        specimen_id: String,
        #[sqlx(json)]
        values: Vec<Value>,
        comment: String,
        entered_by: String,
        entered_at: Timestamp,
        status: String = s("preliminary"),
        amendment_reason: String,
    }
}

record! {
    /// A verified report version. Append-only: an amendment is a new revision.
    pub struct LabResult = "lab_result" {
        patient_id: String,
        visit_id: String,
        order_id: String,
        specimen_id: String,
        report_id: String,
        revision: i32,
        status: String,
        #[sqlx(json)]
        values: Vec<Value>,
        comment: String,
        critical: bool,
        entered_by: String,
        verified_by: String,
        verifier_name: String,
        self_verified: bool,
        amendment_reason: String,
        verified_at: Timestamp,
    }
}

record! {
    /// The obligation to act on one result version, owned by a named clinician.
    pub struct ResultReview = "result_review" {
        patient_id: String,
        visit_id: String,
        order_id: String,
        result_id: String,
        result_revision: i32,
        critical: bool,
        owner_id: String,
        service: String,
        status: String = s("open"),
        created_at: Timestamp,
        acknowledged_by: Option<String>,
        acknowledged_at: Option<Timestamp>,
        resolved_by: Option<String>,
        resolved_at: Option<Timestamp>,
        outcome: String,
        resolution: String,
    }
}
