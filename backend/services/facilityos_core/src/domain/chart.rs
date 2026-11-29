//! Manual structured facts. Each revision is evidence, never an in-place edit.

use serde_json::Value;

use crate::record;
use crate::time::Timestamp;

pub const FACT_KINDS: &[&str] = &["allergy", "medication", "history", "condition"];
pub const MAX_SECTION_HEADS: usize = 500;

/// Fields shared by every fact kind, in the Python `Fact` field order.
macro_rules! fact {
    ($name:ident = $kind:literal { $( $(#[$fmeta:meta])* $field:ident : $ty:ty $(= $default:expr)? ),* $(,)? }) => {
        record! {
            pub struct $name = $kind {
                patient_id: String,
                visit_id: String,
                root_id: String,
                revision: i32,
                label: String,
                status: String,
                certainty: String,
                source: String,
                source_detail: String,
                effective_at: Timestamp,
                performer_id: String,
                performer_role: String,
                performer_name: String,
                recorded_at: Timestamp,
                amends_id: Option<String>,
                correction_reason: String,
                code_system: Option<String>,
                code: Option<String>,
                code_version: Option<String>,
                $( $(#[$fmeta])* $field: $ty $(= $default)?, )*
            }
        }
    };
}

fact!(Allergy = "allergy" { reaction: String, severity: String });
fact!(Medication = "medication" { dose: String, route: String, frequency: String });
fact!(History = "history" { category: String, detail: String });
fact!(Condition = "condition" { classification: String, encounter_id: Option<String> });

record! {
    pub struct ChartReview = "chart_review" {
        patient_id: String,
        visit_id: String,
        section: String,
        decision: String,
        facts_hash: String,
        #[sqlx(json)]
        fact_ids: Vec<String>,
        source: String,
        source_detail: String,
        performer_id: String,
        performer_role: String,
        performer_name: String,
        recorded_at: Timestamp,
    }
}

/// The common view of a fact head, independent of its kind.
#[derive(Debug, Clone)]
pub struct FactHead {
    pub id: String,
    pub patient_id: String,
    pub recorded_at: Timestamp,
    pub certainty: String,
    pub status: String,
    pub label: String,
    /// The full public record (`{"type": kind, ...}`).
    pub public: Value,
}

impl FactHead {
    pub fn field(&self, name: &str) -> Option<&str> {
        self.public.get(name).and_then(Value::as_str)
    }
}

pub fn current_concern(certainty: &str, status: &str) -> bool {
    certainty != "refuted" && matches!(status, "active" | "taking" | "unknown")
}
