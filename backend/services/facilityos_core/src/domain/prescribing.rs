//! Prescriptions: an editable draft, a frozen review and an immutable issued record.

use std::collections::BTreeSet;

use serde_json::{json, Map, Value};

use super::frontdoor::name_key;
use crate::record;
use crate::time::Timestamp;

fn s(value: &str) -> String {
    value.to_string()
}

/// What this increment can and cannot check. Nothing here is a knowledge source.
pub fn checks() -> Map<String, Value> {
    let mut map = Map::new();
    map.insert(
        "allergy_name_match".into(),
        json!("literal_name_comparison"),
    );
    map.insert("interactions".into(), json!("unavailable"));
    map.insert("duplicate_therapy".into(), json!("unavailable"));
    map.insert("dose_range".into(), json!("unavailable"));
    map.insert("knowledge_source".into(), json!("none_approved"));
    map
}

record! {
    pub struct Prescription = "prescription" {
        patient_id: String,
        visit_id: String,
        prescriber_id: String,
        #[sqlx(json)]
        items: Vec<Value>,
        valid_until: String,
        repeats_allowed: i32,
        note: String,
        encounter_id: Option<String>,
        replaces_id: Option<String>,
        status: String = s("draft"),
        created_at: Timestamp,
        ended_at: Option<Timestamp>,
        ended_by: Option<String>,
        ended_reason: String,
    }
}

record! {
    /// The exact content and safety information shown to the prescriber before issuing.
    pub struct PrescriptionIntent = "prescription_intent" {
        patient_id: String,
        visit_id: String,
        prescription_id: String,
        author_id: String,
        challenge: String,
        payload_hash: String,
        prescription_version: i32,
        chart_revision: i32,
        scope_id: String,
        scope_version: i32,
        membership_version: i32,
        signing_key_id: String,
        signing_scheme: String,
        signing_approval_reference: String,
        #[sqlx(json)]
        safety: Map<String, Value>,
        expires_at: Timestamp,
        status: String = s("frozen"),
    }
}

record! {
    pub struct IssuedPrescription = "issued_prescription" {
        patient_id: String,
        visit_id: String,
        prescription_id: String,
        intent_id: String,
        prescriber_id: String,
        prescriber_name: String,
        #[sqlx(json)]
        items: Vec<Value>,
        valid_until: String,
        repeats_allowed: i32,
        note: String,
        #[sqlx(json)]
        safety: Map<String, Value>,
        safety_override_reason: String,
        payload_hash: String,
        signature: String,
        signing_key_id: String,
        signing_scheme: String,
        signing_approval_reference: String,
        replaces_id: Option<String>,
        issued_at: Timestamp,
    }
}

/// Short words such as "mg" or "of" would match almost anything.
pub fn words(text: &str) -> BTreeSet<String> {
    name_key(text)
        .split(' ')
        .filter(|w| w.chars().count() >= 4)
        .map(str::to_string)
        .collect()
}

/// Recorded allergies whose name shares a whole word with a prescribed medication.
/// A literal comparison only. No match is not evidence that the medication is safe.
pub fn name_matches(items: &[Value], allergies: &[(String, String)]) -> Vec<Value> {
    let mut found = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let medication = item
            .get("medication")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let medicine_words = words(medication);
        for (allergy_id, label) in allergies {
            if !medicine_words.is_disjoint(&words(label)) {
                found.push(json!({
                    "item": index,
                    "medication": medication,
                    "allergy_id": allergy_id,
                    "allergy": label,
                }));
            }
        }
    }
    found
}
