//! Patient identity evidence, duplicate review and manual triage.

use std::collections::BTreeSet;

use serde_json::{Map, Value};
use unicode_general_category::{get_general_category, GeneralCategory as G};
use unicode_normalization::char::canonical_combining_class;
use unicode_normalization::UnicodeNormalization;

use super::records::Patient;
use crate::record;
use crate::time::Timestamp;

fn s(value: &str) -> String {
    value.to_string()
}

/// Identifiers that should name one person. A shared family phone is not one.
pub const STRONG_SYSTEMS: &[&str] = &["national_id", "health_insurance", "external_mrn"];
pub const OPEN_VISIT: &[&str] = &["registered", "active"];
/// An untriaged arrival has unknown risk and must not sink below routine work.
pub const UNTRIAGED_PRIORITY: i32 = 2;
pub const DEMOGRAPHICS: &[&str] = &["display_name", "date_of_birth", "sex", "identity_certainty"];

record! {
    pub struct PatientIdentifier = "patient_identifier" {
        patient_id: String,
        system: String,
        value: String,
        normalized: String,
        recorded_by: String,
        recorded_at: Timestamp,
        status: String = s("active"),
        retired_by: Option<String>,
        retired_at: Option<Timestamp>,
        retired_reason: String,
    }
}

record! {
    pub struct IdentityReview = "identity_review" {
        patient_id: String,
        candidate_id: String,
        #[sqlx(json)]
        reasons: Vec<String>,
        opened_by: String,
        opened_reason: String,
        opened_at: Timestamp,
        status: String = s("open"),
        surviving_id: Option<String>,
        #[sqlx(json)]
        history: Vec<Value>,
    }
}

record! {
    pub struct Triage = "triage" {
        patient_id: String,
        visit_id: String,
        revision: i32,
        chief_complaint: String,
        duration: String,
        acuity: String,
        acuity_reason: String,
        consciousness: String,
        pain_score: Option<i32>,
        red_flags: String,
        population_note: String,
        performer_id: String,
        performer_role: String,
        performer_name: String,
        recorded_at: Timestamp,
    }
}

record! {
    /// A local record linked to a MedAPP account by that account holder's own confirmation.
    pub struct PatientLink = "patient_link" {
        patient_id: String,
        code_hash: String,
        expires_at: Timestamp,
        requested_by: String,
        requested_at: Timestamp,
        status: String = s("pending"),
        medapp_subject: Option<String>,
        confirmed_at: Option<Timestamp>,
        ended_at: Option<Timestamp>,
        ended_by: Option<String>,
        ended_reason: String,
    }
}

record! {
    /// What a registered detail was before and after a correction, and why.
    pub struct DemographicChange = "demographic_change" {
        patient_id: String,
        #[sqlx(json)]
        before: Map<String, Value>,
        #[sqlx(json)]
        after: Map<String, Value>,
        reason: String,
        changed_by: String,
        changed_at: Timestamp,
    }
}

/// Python `str.isalnum()` per character: letters and numbers.
fn alphanumeric(c: char) -> bool {
    matches!(
        get_general_category(c),
        G::UppercaseLetter
            | G::LowercaseLetter
            | G::TitlecaseLetter
            | G::ModifierLetter
            | G::OtherLetter
            | G::DecimalNumber
            | G::LetterNumber
            | G::OtherNumber
    )
}

/// Order- and punctuation-insensitive comparison key; never shown as the name.
/// NFKD, casefold, combining marks removed, `[^\W_]+` tokens sorted and joined.
pub fn name_key(display_name: &str) -> String {
    let folded = caseless::default_case_fold_str(&display_name.nfkd().collect::<String>());
    let stripped: String = folded
        .chars()
        .filter(|c| canonical_combining_class(*c) == 0)
        .collect();
    let mut tokens: Vec<String> = Vec::new();
    let mut current = String::new();
    for c in stripped.chars() {
        if alphanumeric(c) {
            current.push(c);
        } else if !current.is_empty() {
            tokens.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens.sort();
    tokens.join(" ")
}

pub fn casefold(text: &str) -> String {
    caseless::default_case_fold_str(text)
}

pub fn normalize_identifier(system: &str, value: &str) -> String {
    if system == "phone" {
        let digits: Vec<char> = value
            .chars()
            .filter(|c| get_general_category(*c) == G::DecimalNumber)
            .collect();
        // National and international forms of one number share their trailing digits.
        let start = digits.len().saturating_sub(9);
        return digits[start..].iter().collect();
    }
    value
        .chars()
        .filter(|c| !(c.is_whitespace() || matches!(c, '-' | '.' | '/')))
        .collect::<String>()
        .to_uppercase()
}

pub type IdentifierKey = (String, String);

/// Why two records may describe one person. An empty list is not proof of difference.
pub fn match_reasons(
    patient: &Patient,
    identifiers: &BTreeSet<IdentifierKey>,
    candidate: &Patient,
    candidate_identifiers: &BTreeSet<IdentifierKey>,
) -> Vec<String> {
    let mut reasons = Vec::new();
    let shared: Vec<&IdentifierKey> = identifiers.intersection(candidate_identifiers).collect();
    if shared
        .iter()
        .any(|(system, _)| STRONG_SYSTEMS.contains(&system.as_str()))
    {
        reasons.push("identifier".to_string());
    }
    if !patient.name_key.is_empty() && patient.name_key == candidate.name_key {
        let known = |v: &Option<String>| v.as_deref().is_some_and(|d| !d.is_empty());
        if known(&patient.date_of_birth) && patient.date_of_birth == candidate.date_of_birth {
            reasons.push("name_and_birth_date".into());
        }
        if shared.iter().any(|(system, _)| system == "phone") {
            reasons.push("name_and_phone".into());
        }
        if reasons.is_empty() && !(known(&patient.date_of_birth) && known(&candidate.date_of_birth))
        {
            reasons.push("name_birth_date_unknown".into());
        }
    }
    reasons
}

/// Manual categories chosen by the triaging professional; no score is computed.
pub fn acuity_priority(acuity: &str) -> i32 {
    match acuity {
        "emergency" => 0,
        "very_urgent" => 1,
        "urgent" => 2,
        _ => 3,
    }
}

pub fn queue_priority(arrival_mode: &str, acuity: Option<&str>) -> i32 {
    match acuity {
        Some(acuity) => acuity_priority(acuity),
        None if arrival_mode == "emergency" => acuity_priority("emergency"),
        None => UNTRIAGED_PRIORITY,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn name_keys_match_python() {
        // python: name_key("Ámà  DEMO-test_x") == "ama demo test x"
        assert_eq!(name_key("Ámà  DEMO-test_x"), "ama demo test x");
        assert_eq!(name_key("Straße Kofi"), "kofi strasse");
    }

    #[test]
    fn identifiers_normalize() {
        assert_eq!(
            normalize_identifier("phone", "+233 24-412-3456"),
            "244123456"
        );
        assert_eq!(
            normalize_identifier("national_id", "gha-123 456.7/8"),
            "GHA12345678"
        );
    }
}
