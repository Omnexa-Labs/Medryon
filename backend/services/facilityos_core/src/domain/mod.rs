//! Clinical records, actor and eligibility policies and business rules. No I/O.

pub mod administration;
pub mod chart;
pub mod escalation;
pub mod frontdoor;
pub mod orders;
pub mod policies;
pub mod prescribing;
pub mod records;
pub mod scheduling;

/// Every record kind, as `fos_<kind>` tables.
pub const RECORD_KINDS: &[&str] = &[
    "membership",
    "patient",
    "visit",
    "scope",
    "encounter",
    "observation",
    "draft",
    "sign_intent",
    "signed_note",
    "task",
    "handoff",
    "facility",
    "unit",
    "service",
    "credential_review",
    "coverage_case",
    "allergy",
    "medication",
    "history",
    "condition",
    "chart_review",
    "patient_identifier",
    "identity_review",
    "triage",
    "patient_link",
    "demographic_change",
    "escalation",
    "notification",
    "clinic_session",
    "appointment",
    "visit_route",
    "order",
    "specimen",
    "lab_report",
    "lab_result",
    "result_review",
    "prescription",
    "prescription_intent",
    "issued_prescription",
];

/// Calls `$callback!(Type)` style dispatch for a kind name; see `infrastructure::db::load_any`.
#[macro_export]
macro_rules! dispatch_kind {
    ($kind:expr, $T:ident => $body:expr, _ => $fallback:expr) => {{
        use $crate::domain::{
            administration::*, chart::*, escalation::*, frontdoor::*, orders::*, prescribing::*,
            records::*, scheduling::*,
        };
        match $kind {
            "membership" => {
                type $T = Membership;
                $body
            }
            "patient" => {
                type $T = Patient;
                $body
            }
            "visit" => {
                type $T = Visit;
                $body
            }
            "scope" => {
                type $T = Scope;
                $body
            }
            "encounter" => {
                type $T = Encounter;
                $body
            }
            "observation" => {
                type $T = Observation;
                $body
            }
            "draft" => {
                type $T = Draft;
                $body
            }
            "sign_intent" => {
                type $T = SignIntent;
                $body
            }
            "signed_note" => {
                type $T = SignedNote;
                $body
            }
            "task" => {
                type $T = Task;
                $body
            }
            "handoff" => {
                type $T = Handoff;
                $body
            }
            "facility" => {
                type $T = Facility;
                $body
            }
            "unit" => {
                type $T = Unit;
                $body
            }
            "service" => {
                type $T = Service;
                $body
            }
            "credential_review" => {
                type $T = CredentialReview;
                $body
            }
            "coverage_case" => {
                type $T = CoverageCase;
                $body
            }
            "allergy" => {
                type $T = Allergy;
                $body
            }
            "medication" => {
                type $T = Medication;
                $body
            }
            "history" => {
                type $T = History;
                $body
            }
            "condition" => {
                type $T = Condition;
                $body
            }
            "chart_review" => {
                type $T = ChartReview;
                $body
            }
            "patient_identifier" => {
                type $T = PatientIdentifier;
                $body
            }
            "identity_review" => {
                type $T = IdentityReview;
                $body
            }
            "triage" => {
                type $T = Triage;
                $body
            }
            "patient_link" => {
                type $T = PatientLink;
                $body
            }
            "demographic_change" => {
                type $T = DemographicChange;
                $body
            }
            "escalation" => {
                type $T = Escalation;
                $body
            }
            "notification" => {
                type $T = Notification;
                $body
            }
            "clinic_session" => {
                type $T = ClinicSession;
                $body
            }
            "appointment" => {
                type $T = Appointment;
                $body
            }
            "visit_route" => {
                type $T = VisitRoute;
                $body
            }
            "order" => {
                type $T = Order;
                $body
            }
            "specimen" => {
                type $T = Specimen;
                $body
            }
            "lab_report" => {
                type $T = LabReport;
                $body
            }
            "lab_result" => {
                type $T = LabResult;
                $body
            }
            "result_review" => {
                type $T = ResultReview;
                $body
            }
            "prescription" => {
                type $T = Prescription;
                $body
            }
            "prescription_intent" => {
                type $T = PrescriptionIntent;
                $body
            }
            "issued_prescription" => {
                type $T = IssuedPrescription;
                $body
            }
            _ => $fallback,
        }
    }};
}
