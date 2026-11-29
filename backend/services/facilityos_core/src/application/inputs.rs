//! Command and query inputs with the pydantic models' defaults and rules.
//! Each serializes like `model_dump()` (every field, defaults included) for digests.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::validate::{finite_decimal, Aware, Input, Validator, CODE, COUNTRY, HASH};

fn empty() -> String {
    String::new()
}

macro_rules! default_fn {
    ($name:ident, $value:expr) => {
        fn $name() -> String {
            $value.to_string()
        }
    };
}
default_fn!(patient_reported, "patient_reported");
default_fn!(unknown, "unknown");
default_fn!(walk_in, "walk_in");
default_fn!(unconfirmed, "unconfirmed");
default_fn!(active, "active");
default_fn!(laboratory, "laboratory");
default_fn!(routine, "routine");
fn yes() -> bool {
    true
}

const CERTAINTY: &[&str] = &["patient_reported", "document_verified", "unknown"];
const SEX: &[&str] = &["female", "male", "other", "unknown"];

/// `BirthDate.valid_birth_date`: ISO date, not in the future, one stored form.
fn birth_date(v: &mut Validator, value: &mut Option<String>) {
    if let Some(text) = value.as_mut() {
        if let Some(born) = v.iso_date("date_of_birth", text) {
            if born > chrono::Utc::now().date_naive() {
                v.fail(
                    "date_of_birth",
                    "value_error",
                    "Value error, date_of_birth must not be in the future",
                );
            }
        }
    }
}

fn coding(
    v: &mut Validator,
    system: &mut Option<String>,
    code: &mut Option<String>,
    version: &mut Option<String>,
) {
    v.opt_text("code_system", system, 1, 160);
    v.opt_text("code", code, 1, 160);
    v.opt_text("code_version", version, 1, 160);
    let set = [system.as_deref(), code.as_deref(), version.as_deref()]
        .map(|c| c.is_some_and(|s| !s.is_empty()));
    v.model(
        !set.iter().any(|x| *x) || set.iter().all(|x| *x),
        "Coding requires system, code and version",
    );
}

// --- core flow (schemas.py) ----------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IdentifierInput {
    pub system: String,
    pub value: String,
}

impl IdentifierInput {
    fn check(&mut self, v: &mut Validator, prefix: &str) {
        v.choice(
            &format!("{prefix}system"),
            &self.system,
            &["national_id", "health_insurance", "external_mrn", "phone"],
        );
        v.text(&format!("{prefix}value"), &mut self.value, 1, 64);
    }
}

impl Input for IdentifierInput {
    fn validate(&mut self, v: &mut Validator) {
        self.check(v, "");
    }
}

fn identifiers(v: &mut Validator, items: &mut [IdentifierInput]) {
    v.items("identifiers", items.len(), 0, 8);
    for (index, item) in items.iter_mut().enumerate() {
        item.check(v, &format!("identifiers.{index}."));
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PatientInput {
    #[serde(default)]
    pub date_of_birth: Option<String>,
    pub mrn: String,
    pub display_name: String,
    #[serde(default = "patient_reported")]
    pub identity_certainty: String,
    #[serde(default = "unknown")]
    pub sex: String,
    #[serde(default)]
    pub identifiers: Vec<IdentifierInput>,
    #[serde(default)]
    pub acknowledged_candidates: Vec<String>,
    #[serde(default = "empty")]
    pub duplicate_review_reason: String,
}

impl Input for PatientInput {
    fn validate(&mut self, v: &mut Validator) {
        birth_date(v, &mut self.date_of_birth);
        v.text("mrn", &mut self.mrn, 1, 64);
        v.text("display_name", &mut self.display_name, 1, 160);
        v.choice("identity_certainty", &self.identity_certainty, CERTAINTY);
        v.choice("sex", &self.sex, SEX);
        identifiers(v, &mut self.identifiers);
        v.items(
            "acknowledged_candidates",
            self.acknowledged_candidates.len(),
            0,
            20,
        );
        for (i, c) in self.acknowledged_candidates.iter_mut().enumerate() {
            v.identifier(&format!("acknowledged_candidates.{i}"), c);
        }
        v.text(
            "duplicate_review_reason",
            &mut self.duplicate_review_reason,
            0,
            2000,
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VisitInput {
    pub patient_id: String,
    pub service: String,
    pub reason: String,
    #[serde(default = "walk_in")]
    pub arrival_mode: String,
    /// Stated by registration to place a routine arrival in a service that is full.
    #[serde(default = "empty")]
    pub capacity_override: String,
}

impl Input for VisitInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("patient_id", &mut self.patient_id);
        v.text("service", &mut self.service, 1, 160);
        v.text("reason", &mut self.reason, 1, 2000);
        v.choice(
            "arrival_mode",
            &self.arrival_mode,
            &["walk_in", "scheduled", "referral", "emergency"],
        );
        v.text("capacity_override", &mut self.capacity_override, 0, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReceiverInput {
    pub receiver_id: String,
}

impl Input for ReceiverInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("receiver_id", &mut self.receiver_id);
    }
}

pub const OBSERVATION_UNITS: &[(&str, &str)] = &[
    ("heart_rate", "/min"),
    ("respiratory_rate", "/min"),
    ("temperature", "Cel"),
    ("weight", "kg"),
    ("height", "cm"),
    ("blood_pressure_systolic", "mm[Hg]"),
    ("blood_pressure_diastolic", "mm[Hg]"),
    ("spo2", "%"),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObservationInput {
    pub concept: String,
    pub value: String,
    pub unit: String,
    pub effective_at: Aware,
    #[serde(default)]
    pub amends_id: Option<String>,
}

impl Input for ObservationInput {
    fn validate(&mut self, v: &mut Validator) {
        let concepts: Vec<&str> = OBSERVATION_UNITS.iter().map(|(c, _)| *c).collect();
        v.choice("concept", &self.concept, &concepts);
        v.text("value", &mut self.value, 1, 32);
        v.text("unit", &mut self.unit, 1, 16);
        v.opt_identifier("amends_id", &mut self.amends_id);
        if v.errors.is_empty() {
            let expected = OBSERVATION_UNITS
                .iter()
                .find(|(c, _)| *c == self.concept)
                .map(|(_, u)| *u);
            v.model(
                expected == Some(self.unit.as_str()),
                "Unit does not match the observation concept",
            );
            if v.errors.is_empty() && !finite_decimal(&self.value) {
                v.model(false, "Observation value must be numeric");
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NoteInput {
    pub content: String,
    #[serde(default)]
    pub amends_id: Option<String>,
}

impl Input for NoteInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("content", &mut self.content, 1, 32000);
        v.opt_identifier("amends_id", &mut self.amends_id);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EditNoteInput {
    pub content: String,
}

impl Input for EditNoteInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("content", &mut self.content, 1, 32000);
    }
}

/// `Literal[True]`.
fn confirmed(v: &mut Validator, field: &str, value: &Value) {
    if value != &Value::Bool(true) {
        v.fail(field, "literal_error", "Input should be True");
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SignInput {
    pub challenge: String,
    pub professional_confirmation: Value,
}

impl Input for SignInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("challenge", &mut self.challenge);
        confirmed(
            v,
            "professional_confirmation",
            &self.professional_confirmation,
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TaskInput {
    pub title: String,
    pub due_at: Aware,
    #[serde(default = "yes")]
    pub required: bool,
}

impl Input for TaskInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("title", &mut self.title, 1, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EvidenceInput {
    pub evidence: String,
}

impl Input for EvidenceInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("evidence", &mut self.evidence, 1, 4000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HandoffInput {
    pub receiver_id: String,
    pub summary: String,
}

impl Input for HandoffInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("receiver_id", &mut self.receiver_id);
        v.text("summary", &mut self.summary, 1, 4000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DispositionInput {
    pub disposition: String,
}

impl Input for DispositionInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("disposition", &mut self.disposition, 1, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ContextInput {
    pub grant_id: String,
}

impl Input for ContextInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("grant_id", &mut self.grant_id);
    }
}

// --- administration ------------------------------------------------------------

pub const ROLES: &[&str] = &[
    "administrator",
    "credential_reviewer",
    "registrar",
    "nurse",
    "clinician",
    "lab_technician",
];
pub const WAITING_LIMIT_KEYS: &[&str] =
    &["emergency", "very_urgent", "urgent", "routine", "untriaged"];

fn reason(v: &mut Validator, value: &mut String) {
    v.text("reason", value, 3, 1000);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FacilityInput {
    pub display_name: String,
    pub organization_name: String,
    pub country: String,
    pub timezone: String,
    pub registration_reference: String,
}

impl Input for FacilityInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("display_name", &mut self.display_name, 1, 160);
        v.text("organization_name", &mut self.organization_name, 1, 160);
        v.pattern("country", &mut self.country, &COUNTRY);
        v.text("timezone", &mut self.timezone, 1, 64);
        if !self.timezone.is_empty() {
            v.timezone("timezone", &self.timezone);
        }
        v.text(
            "registration_reference",
            &mut self.registration_reference,
            1,
            160,
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UnitInput {
    pub code: String,
    pub display_name: String,
}

impl Input for UnitInput {
    fn validate(&mut self, v: &mut Validator) {
        v.pattern("code", &mut self.code, &CODE);
        v.text("display_name", &mut self.display_name, 1, 160);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UnitUpdate {
    pub display_name: String,
    pub active: bool,
}

impl Input for UnitUpdate {
    fn validate(&mut self, v: &mut Validator) {
        v.text("display_name", &mut self.display_name, 1, 160);
    }
}

fn waiting_limits(v: &mut Validator, limits: &Map<String, Value>) {
    for (key, value) in limits {
        v.choice(
            &format!("waiting_limits.{key}.[key]"),
            key,
            WAITING_LIMIT_KEYS,
        );
        match value.as_i64() {
            Some(minutes) if value.is_i64() => {
                v.range(&format!("waiting_limits.{key}"), minutes, 1, 1440)
            }
            _ => v.fail(
                &format!("waiting_limits.{key}"),
                "int_type",
                "Input should be a valid integer",
            ),
        }
    }
}

fn opt_range(v: &mut Validator, field: &str, value: Option<i32>, min: i64, max: i64) {
    if let Some(value) = value {
        v.range(field, value as i64, min, max);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ServiceInput {
    pub code: String,
    pub display_name: String,
    pub unit_id: String,
    #[serde(default)]
    pub waiting_limits: Map<String, Value>,
    #[serde(default)]
    pub queue_capacity: Option<i32>,
    #[serde(default)]
    pub clinician_capacity: Option<i32>,
    #[serde(default)]
    pub escalation_lead_id: Option<String>,
    #[serde(default)]
    pub escalation_after_minutes: Option<i32>,
    #[serde(default)]
    pub result_limit_minutes: Option<i32>,
}

impl Input for ServiceInput {
    fn validate(&mut self, v: &mut Validator) {
        v.pattern("code", &mut self.code, &CODE);
        v.text("display_name", &mut self.display_name, 1, 160);
        v.identifier("unit_id", &mut self.unit_id);
        waiting_limits(v, &self.waiting_limits);
        opt_range(v, "queue_capacity", self.queue_capacity, 1, 10000);
        opt_range(v, "clinician_capacity", self.clinician_capacity, 1, 10000);
        v.opt_identifier("escalation_lead_id", &mut self.escalation_lead_id);
        opt_range(
            v,
            "escalation_after_minutes",
            self.escalation_after_minutes,
            1,
            1440,
        );
        opt_range(
            v,
            "result_limit_minutes",
            self.result_limit_minutes,
            1,
            1440,
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ServiceUpdate {
    pub display_name: String,
    pub active: bool,
    pub unit_id: String,
    /// Required, so an update can never clear approved limits by omission.
    pub waiting_limits: Map<String, Value>,
    pub queue_capacity: Option<i32>,
    pub clinician_capacity: Option<i32>,
    pub escalation_lead_id: Option<String>,
    pub escalation_after_minutes: Option<i32>,
    pub result_limit_minutes: Option<i32>,
}

impl Input for ServiceUpdate {
    const REQUIRED: &'static [&'static str] = &[
        "queue_capacity",
        "clinician_capacity",
        "escalation_lead_id",
        "escalation_after_minutes",
        "result_limit_minutes",
    ];
    fn validate(&mut self, v: &mut Validator) {
        v.text("display_name", &mut self.display_name, 1, 160);
        v.identifier("unit_id", &mut self.unit_id);
        waiting_limits(v, &self.waiting_limits);
        opt_range(v, "queue_capacity", self.queue_capacity, 1, 10000);
        opt_range(v, "clinician_capacity", self.clinician_capacity, 1, 10000);
        v.opt_identifier("escalation_lead_id", &mut self.escalation_lead_id);
        opt_range(
            v,
            "escalation_after_minutes",
            self.escalation_after_minutes,
            1,
            1440,
        );
        opt_range(
            v,
            "result_limit_minutes",
            self.result_limit_minutes,
            1,
            1440,
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct InviteInput {
    pub subject: String,
    pub display_name: String,
    pub role: String,
    pub service: String,
    pub expires_at: Aware,
}

impl Input for InviteInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("subject", &mut self.subject);
        match uuid::Uuid::parse_str(&self.subject) {
            Ok(id) => self.subject = id.to_string(),
            Err(_) => v.fail(
                "subject",
                "value_error",
                "Value error, badly formed hexadecimal UUID string",
            ),
        }
        v.text("display_name", &mut self.display_name, 1, 160);
        v.choice("role", &self.role, ROLES);
        v.pattern("service", &mut self.service, &CODE);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RespondInput {
    pub accept: bool,
}

impl Input for RespondInput {
    fn validate(&mut self, _: &mut Validator) {}
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StatusInput {
    pub status: String,
    pub reason: String,
}

impl Input for StatusInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "status",
            &self.status,
            &["active", "leave", "suspended", "terminated"],
        );
        reason(v, &mut self.reason);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrivilegeInput {
    pub privileges: Vec<String>,
    pub reason: String,
}

impl Input for PrivilegeInput {
    fn validate(&mut self, v: &mut Validator) {
        v.items("privileges", self.privileges.len(), 0, 50);
        for (i, p) in self.privileges.iter_mut().enumerate() {
            v.text(&format!("privileges.{i}"), p, 1, 160);
        }
        reason(v, &mut self.reason);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DutyInput {
    pub on_duty: bool,
    #[serde(default)]
    pub until: Option<Aware>,
    pub reason: String,
}

impl Input for DutyInput {
    fn validate(&mut self, v: &mut Validator) {
        reason(v, &mut self.reason);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CredentialReviewInput {
    pub assertion: String,
    pub evidence_reference: String,
    pub decision: String,
    pub reason: String,
}

impl Input for CredentialReviewInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("assertion", &mut self.assertion, 20, 16000);
        v.text("evidence_reference", &mut self.evidence_reference, 1, 160);
        v.choice("decision", &self.decision, &["approved", "rejected"]);
        reason(v, &mut self.reason);
    }
}

// --- structured chart ----------------------------------------------------------

const SOURCES: &[&str] = &["patient", "caregiver", "document", "clinician"];

/// The fields every fact input shares (`FactInput`), declared beside the kind's own.
macro_rules! fact_input {
    ($name:ident, status = $status:literal, { $( $(#[$m:meta])* $field:ident : $ty:ty ),* $(,)? }) => {
        #[derive(Debug, Clone, Serialize, Deserialize)]
        #[serde(deny_unknown_fields)]
        pub struct $name {
            pub label: String,
            #[serde(default = "unconfirmed")]
            pub certainty: String,
            pub source: String,
            pub source_detail: String,
            pub effective_at: Aware,
            #[serde(default)]
            pub amends_id: Option<String>,
            #[serde(default = "empty")]
            pub correction_reason: String,
            #[serde(default)]
            pub code_system: Option<String>,
            #[serde(default)]
            pub code: Option<String>,
            #[serde(default)]
            pub code_version: Option<String>,
            #[serde(default = $status)]
            pub status: String,
            $( $(#[$m])* pub $field: $ty, )*
        }

        impl $name {
            fn check_common(&mut self, v: &mut Validator) {
                v.text("label", &mut self.label, 1, 160);
                v.choice("certainty", &self.certainty, &["unconfirmed", "confirmed", "refuted"]);
                v.choice("source", &self.source, SOURCES);
                v.text("source_detail", &mut self.source_detail, 1, 2000);
                v.opt_identifier("amends_id", &mut self.amends_id);
                v.text("correction_reason", &mut self.correction_reason, 0, 2000);
                if !v.errors.is_empty() {
                    return;
                }
                let amends = self.amends_id.as_deref().is_some_and(|a| !a.is_empty());
                v.model(amends == !self.correction_reason.is_empty(), "A correction requires its predecessor and a reason");
                v.model(self.status != "entered_in_error" || amends, "Entered in error requires an existing fact");
                coding(v, &mut self.code_system, &mut self.code, &mut self.code_version);
            }
        }
    };
}

fact_input!(AllergyInput, status = "active", {
    reaction: String,
    #[serde(default = "unknown")]
    severity: String,
});
fact_input!(MedicationInput, status = "unknown", { dose: String, route: String, frequency: String });
fact_input!(HistoryInput, status = "active", { category: String, detail: String });
fact_input!(ConditionInput, status = "active", {
    classification: String,
    #[serde(default)]
    encounter_id: Option<String>,
});

impl Input for AllergyInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "status",
            &self.status,
            &["active", "inactive", "resolved", "entered_in_error"],
        );
        v.text("reaction", &mut self.reaction, 1, 2000);
        v.choice(
            "severity",
            &self.severity,
            &["unknown", "mild", "moderate", "severe"],
        );
        self.check_common(v);
    }
}

impl Input for MedicationInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "status",
            &self.status,
            &[
                "taking",
                "not_taking",
                "stopped",
                "unknown",
                "entered_in_error",
            ],
        );
        v.text("dose", &mut self.dose, 1, 160);
        v.text("route", &mut self.route, 1, 160);
        v.text("frequency", &mut self.frequency, 1, 160);
        self.check_common(v);
    }
}

impl Input for HistoryInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "status",
            &self.status,
            &["active", "resolved", "entered_in_error"],
        );
        v.choice(
            "category",
            &self.category,
            &["medical", "surgical", "family", "social"],
        );
        v.text("detail", &mut self.detail, 1, 2000);
        self.check_common(v);
    }
}

impl Input for ConditionInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "status",
            &self.status,
            &["active", "inactive", "resolved", "entered_in_error"],
        );
        v.choice(
            "classification",
            &self.classification,
            &["problem", "encounter_diagnosis"],
        );
        v.opt_identifier("encounter_id", &mut self.encounter_id);
        self.check_common(v);
        if v.errors.is_empty() {
            let has = self.encounter_id.as_deref().is_some_and(|e| !e.is_empty());
            v.model(
                (self.classification == "encounter_diagnosis") == has,
                "Only an encounter diagnosis requires an encounter",
            );
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ChartReviewInput {
    pub section: String,
    pub decision: String,
    pub facts_hash: String,
    pub source: String,
    pub source_detail: String,
}

impl Input for ChartReviewInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "section",
            &self.section,
            &["allergy", "medication", "history", "condition"],
        );
        v.choice(
            "decision",
            &self.decision,
            &["reviewed", "none_reported", "unable_to_review"],
        );
        v.pattern("facts_hash", &mut self.facts_hash, &HASH);
        v.choice("source", &self.source, SOURCES);
        v.text("source_detail", &mut self.source_detail, 1, 2000);
    }
}

// --- front door ----------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SearchInput {
    pub query: String,
    #[serde(default)]
    pub after: Option<String>,
    #[serde(default = "thirty")]
    pub limit: i64,
}

fn thirty() -> i64 {
    30
}

impl Input for SearchInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("query", &mut self.query, 2, 160);
        v.opt_identifier("after", &mut self.after);
        v.range("limit", self.limit, 1, 100);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MatchInput {
    #[serde(default)]
    pub date_of_birth: Option<String>,
    pub display_name: String,
    #[serde(default)]
    pub identifiers: Vec<IdentifierInput>,
}

impl Input for MatchInput {
    fn validate(&mut self, v: &mut Validator) {
        birth_date(v, &mut self.date_of_birth);
        v.text("display_name", &mut self.display_name, 1, 160);
        identifiers(v, &mut self.identifiers);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CorrectInput {
    #[serde(default)]
    pub date_of_birth: Option<String>,
    pub display_name: String,
    pub sex: String,
    pub identity_certainty: String,
    pub reason: String,
}

impl Input for CorrectInput {
    fn validate(&mut self, v: &mut Validator) {
        birth_date(v, &mut self.date_of_birth);
        v.text("display_name", &mut self.display_name, 1, 160);
        v.choice("sex", &self.sex, SEX);
        v.choice("identity_certainty", &self.identity_certainty, CERTAINTY);
        v.text("reason", &mut self.reason, 1, 2000);
    }
}

/// `{reason}` with 1..2000 characters (retire, close, cancel, end, reject...).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReasonInput {
    pub reason: String,
}

impl Input for ReasonInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("reason", &mut self.reason, 1, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ResolveInput {
    pub decision: String,
    #[serde(default)]
    pub surviving_id: Option<String>,
    pub reason: String,
}

impl Input for ResolveInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice(
            "decision",
            &self.decision,
            &["distinct", "duplicate", "open"],
        );
        v.opt_identifier("surviving_id", &mut self.surviving_id);
        v.text("reason", &mut self.reason, 1, 2000);
        if v.errors.is_empty() {
            let has = self.surviving_id.as_deref().is_some_and(|s| !s.is_empty());
            v.model(
                (self.decision == "duplicate") == has,
                "Only a duplicate decision names the surviving record",
            );
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CloseInput {
    pub outcome: String,
    pub reason: String,
}

impl Input for CloseInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice("outcome", &self.outcome, &["left_unseen", "cancelled"]);
        v.text("reason", &mut self.reason, 1, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TriageInput {
    pub chief_complaint: String,
    pub duration: String,
    pub acuity: String,
    #[serde(default = "empty")]
    pub acuity_reason: String,
    pub consciousness: String,
    #[serde(default)]
    pub pain_score: Option<i32>,
    #[serde(default = "empty")]
    pub red_flags: String,
    #[serde(default = "empty")]
    pub population_note: String,
}

impl Input for TriageInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("chief_complaint", &mut self.chief_complaint, 1, 2000);
        v.text("duration", &mut self.duration, 1, 160);
        v.choice(
            "acuity",
            &self.acuity,
            &["emergency", "very_urgent", "urgent", "routine"],
        );
        v.text("acuity_reason", &mut self.acuity_reason, 0, 2000);
        v.choice(
            "consciousness",
            &self.consciousness,
            &["alert", "voice", "pain", "unresponsive"],
        );
        opt_range(v, "pain_score", self.pain_score, 0, 10);
        v.text("red_flags", &mut self.red_flags, 0, 2000);
        v.text("population_note", &mut self.population_note, 0, 2000);
    }
}

// --- escalation and links --------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AcknowledgeInput {
    pub note: String,
}

impl Input for AcknowledgeInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("note", &mut self.note, 1, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConfirmInput {
    pub code: String,
}

impl Input for ConfirmInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("code", &mut self.code, 10, 16);
    }
}

// --- scheduling ----------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionInput {
    pub service: String,
    pub starts_at: Aware,
    pub ends_at: Aware,
    pub capacity: i32,
    #[serde(default)]
    pub clinician_id: Option<String>,
    #[serde(default = "empty")]
    pub note: String,
}

impl Input for SessionInput {
    fn validate(&mut self, v: &mut Validator) {
        v.pattern("service", &mut self.service, &CODE);
        v.range("capacity", self.capacity as i64, 1, 500);
        v.opt_identifier("clinician_id", &mut self.clinician_id);
        v.text("note", &mut self.note, 0, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionUpdate {
    pub capacity: i32,
    pub status: String,
    pub note: String,
}

impl Input for SessionUpdate {
    fn validate(&mut self, v: &mut Validator) {
        v.range("capacity", self.capacity as i64, 1, 500);
        v.choice("status", &self.status, &["open", "closed"]);
        v.text("note", &mut self.note, 0, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BookInput {
    pub patient_id: String,
    pub session_id: String,
    pub reason: String,
}

impl Input for BookInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("patient_id", &mut self.patient_id);
        v.identifier("session_id", &mut self.session_id);
        v.text("reason", &mut self.reason, 1, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RescheduleInput {
    pub reason: String,
    pub session_id: String,
}

impl Input for RescheduleInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("reason", &mut self.reason, 1, 2000);
        v.identifier("session_id", &mut self.session_id);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RouteInput {
    pub reason: String,
    pub to_service: String,
    #[serde(default = "empty")]
    pub capacity_override: String,
}

impl Input for RouteInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("reason", &mut self.reason, 1, 2000);
        v.pattern("to_service", &mut self.to_service, &CODE);
        v.text("capacity_override", &mut self.capacity_override, 0, 2000);
    }
}

// --- orders and laboratory ------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OrderInput {
    #[serde(default = "laboratory")]
    pub category: String,
    pub test_name: String,
    #[serde(default = "routine")]
    pub priority: String,
    #[serde(default = "empty")]
    pub clinical_note: String,
    pub specimen_type: String,
    pub performing_service: String,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub code_system: Option<String>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub code_version: Option<String>,
}

impl Input for OrderInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice("category", &self.category, &["laboratory"]);
        v.text("test_name", &mut self.test_name, 1, 160);
        v.choice("priority", &self.priority, &["routine", "urgent", "stat"]);
        v.text("clinical_note", &mut self.clinical_note, 0, 2000);
        v.text("specimen_type", &mut self.specimen_type, 1, 160);
        v.pattern("performing_service", &mut self.performing_service, &CODE);
        v.opt_identifier("encounter_id", &mut self.encounter_id);
        if v.errors.is_empty() {
            coding(
                v,
                &mut self.code_system,
                &mut self.code,
                &mut self.code_version,
            );
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CollectInput {
    pub confirmed_mrn: String,
    pub confirmed_name: String,
    #[serde(default = "empty")]
    pub specimen_type: String,
    pub collected_at: Aware,
}

impl Input for CollectInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("confirmed_mrn", &mut self.confirmed_mrn, 1, 64);
        v.text("confirmed_name", &mut self.confirmed_name, 1, 160);
        v.text("specimen_type", &mut self.specimen_type, 0, 160);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReceiveInput {
    pub accession: String,
}

impl Input for ReceiveInput {
    fn validate(&mut self, v: &mut Validator) {
        v.text("accession", &mut self.accession, 1, 32);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ValueInput {
    pub analyte: String,
    pub value: String,
    #[serde(default = "empty")]
    pub unit: String,
    #[serde(default = "empty")]
    pub reference_range: String,
    pub flag: String,
}

fn values(v: &mut Validator, items: &mut [ValueInput]) {
    v.items("values", items.len(), 1, 50);
    for (i, item) in items.iter_mut().enumerate() {
        v.text(&format!("values.{i}.analyte"), &mut item.analyte, 1, 160);
        v.text(&format!("values.{i}.value"), &mut item.value, 1, 64);
        v.text(&format!("values.{i}.unit"), &mut item.unit, 0, 32);
        v.text(
            &format!("values.{i}.reference_range"),
            &mut item.reference_range,
            0,
            64,
        );
        v.choice(
            &format!("values.{i}.flag"),
            &item.flag,
            &["normal", "abnormal", "critical", "not_assessed"],
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReportInput {
    pub values: Vec<ValueInput>,
    #[serde(default = "empty")]
    pub comment: String,
    #[serde(default = "empty")]
    pub amendment_reason: String,
}

impl Input for ReportInput {
    fn validate(&mut self, v: &mut Validator) {
        values(v, &mut self.values);
        v.text("comment", &mut self.comment, 0, 2000);
        v.text("amendment_reason", &mut self.amendment_reason, 0, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReportUpdate {
    pub values: Vec<ValueInput>,
    pub comment: String,
}

impl Input for ReportUpdate {
    fn validate(&mut self, v: &mut Validator) {
        values(v, &mut self.values);
        v.text("comment", &mut self.comment, 0, 2000);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ResultResolveInput {
    pub outcome: String,
    pub evidence: String,
}

impl Input for ResultResolveInput {
    fn validate(&mut self, v: &mut Validator) {
        v.choice("outcome", &self.outcome, &["action_taken", "no_action"]);
        v.text("evidence", &mut self.evidence, 1, 2000);
    }
}

// --- prescribing ----------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ItemInput {
    pub medication: String,
    pub form: String,
    pub strength: String,
    pub dose: String,
    pub route: String,
    pub frequency: String,
    pub duration: String,
    pub quantity: String,
    pub indication: String,
    #[serde(default = "empty")]
    pub instructions: String,
    #[serde(default)]
    pub code_system: Option<String>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub code_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrescriptionContent {
    pub items: Vec<ItemInput>,
    pub valid_until: String,
    #[serde(default)]
    pub repeats_allowed: i32,
    #[serde(default = "empty")]
    pub note: String,
}

fn content(
    v: &mut Validator,
    items: &mut [ItemInput],
    valid_until: &mut String,
    repeats: i32,
    note: &mut String,
) {
    v.items("items", items.len(), 1, 20);
    for (i, item) in items.iter_mut().enumerate() {
        let p = format!("items.{i}.");
        for (name, value) in [
            ("medication", &mut item.medication),
            ("form", &mut item.form),
            ("strength", &mut item.strength),
            ("dose", &mut item.dose),
            ("route", &mut item.route),
            ("frequency", &mut item.frequency),
            ("duration", &mut item.duration),
            ("indication", &mut item.indication),
        ] {
            v.text(&format!("{p}{name}"), value, 1, 160);
        }
        v.text(&format!("{p}quantity"), &mut item.quantity, 1, 32);
        v.text(&format!("{p}instructions"), &mut item.instructions, 0, 2000);
        let before = v.errors.len();
        coding(
            v,
            &mut item.code_system,
            &mut item.code,
            &mut item.code_version,
        );
        for error in v.errors.iter_mut().skip(before) {
            error.loc = vec!["body".into(), "items".into(), i.into()];
        }
    }
    v.iso_date("valid_until", valid_until);
    v.range("repeats_allowed", repeats as i64, 0, 11);
    v.text("note", note, 0, 2000);
}

impl Input for PrescriptionContent {
    fn validate(&mut self, v: &mut Validator) {
        content(
            v,
            &mut self.items,
            &mut self.valid_until,
            self.repeats_allowed,
            &mut self.note,
        );
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PrescriptionInput {
    pub items: Vec<ItemInput>,
    pub valid_until: String,
    #[serde(default)]
    pub repeats_allowed: i32,
    #[serde(default = "empty")]
    pub note: String,
    #[serde(default)]
    pub encounter_id: Option<String>,
    #[serde(default)]
    pub replaces_id: Option<String>,
}

impl Input for PrescriptionInput {
    fn validate(&mut self, v: &mut Validator) {
        content(
            v,
            &mut self.items,
            &mut self.valid_until,
            self.repeats_allowed,
            &mut self.note,
        );
        v.opt_identifier("encounter_id", &mut self.encounter_id);
        v.opt_identifier("replaces_id", &mut self.replaces_id);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IssueInput {
    pub challenge: String,
    pub professional_confirmation: Value,
    /// The prescriber saw the recorded allergies, medicines and the checks that do not exist.
    pub safety_acknowledged: Value,
    #[serde(default = "empty")]
    pub override_reason: String,
}

impl Input for IssueInput {
    fn validate(&mut self, v: &mut Validator) {
        v.identifier("challenge", &mut self.challenge);
        confirmed(
            v,
            "professional_confirmation",
            &self.professional_confirmation,
        );
        confirmed(v, "safety_acknowledged", &self.safety_acknowledged);
        v.text("override_reason", &mut self.override_reason, 0, 2000);
    }
}
