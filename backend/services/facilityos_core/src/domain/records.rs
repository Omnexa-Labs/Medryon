//! Clinical values. Each record kind maps to the `fos_<kind>` table with the same
//! column names as the Python dataclasses, in the same field order.

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{Map, Value};

use crate::time::Timestamp;

pub fn identifier() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub use crate::time::now;

impl Default for Timestamp {
    /// Python `field(default_factory=now)`.
    fn default() -> Self {
        crate::time::now()
    }
}

/// A column value for the generic repository.
#[derive(Debug, Clone, PartialEq)]
pub enum SqlValue {
    Text(Option<String>),
    Int(Option<i32>),
    Bool(bool),
    Time(Option<Timestamp>),
    Json(Value),
}

impl SqlValue {
    pub fn is_null(&self) -> bool {
        matches!(
            self,
            SqlValue::Text(None)
                | SqlValue::Int(None)
                | SqlValue::Time(None)
                | SqlValue::Json(Value::Null)
        )
    }

    pub fn as_text(&self) -> Option<&str> {
        match self {
            SqlValue::Text(Some(text)) => Some(text),
            _ => None,
        }
    }
}

pub trait ToSql {
    fn to_sql(&self) -> SqlValue;
}

impl ToSql for String {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Text(Some(self.clone()))
    }
}
impl ToSql for &str {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Text(Some((*self).to_string()))
    }
}
impl ToSql for Option<String> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Text(self.clone())
    }
}
impl ToSql for Option<&str> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Text(self.map(str::to_string))
    }
}
impl ToSql for i32 {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Int(Some(*self))
    }
}
impl ToSql for Option<i32> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Int(*self)
    }
}
impl ToSql for bool {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Bool(*self)
    }
}
impl ToSql for Timestamp {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Time(Some(*self))
    }
}
impl ToSql for Option<Timestamp> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Time(*self)
    }
}
impl ToSql for Vec<String> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Json(Value::from(self.clone()))
    }
}
impl ToSql for Vec<Value> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Json(Value::Array(self.clone()))
    }
}
impl ToSql for Map<String, Value> {
    fn to_sql(&self) -> SqlValue {
        SqlValue::Json(Value::Object(self.clone()))
    }
}
impl ToSql for SqlValue {
    fn to_sql(&self) -> SqlValue {
        self.clone()
    }
}

/// Filter values for `find`/`page`/`count` (`None` means `IS NULL`).
pub fn null() -> SqlValue {
    SqlValue::Text(None)
}

pub trait Record:
    Serialize
    + DeserializeOwned
    + for<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow>
    + Clone
    + Send
    + Sync
    + Unpin
    + 'static
{
    const KIND: &'static str;
    const TABLE: &'static str;
    const COLUMNS: &'static [&'static str];
    fn id(&self) -> &str;
    fn version(&self) -> i32;
    fn version_mut(&mut self) -> &mut i32;
    fn facility_id(&self) -> &str;
    fn values(&self) -> Vec<SqlValue>;
}

/// Evidence that is only ever appended (database triggers also reject changes).
pub const IMMUTABLE: &[&str] = &[
    "signed_note",
    "observation",
    "credential_review",
    "triage",
    "visit_route",
    "lab_result",
    "demographic_change",
    "issued_prescription",
    "allergy",
    "medication",
    "history",
    "condition",
    "chart_review",
];

pub fn is_immutable(kind: &str) -> bool {
    IMMUTABLE.contains(&kind)
}

/// `{"type": kind, **asdict(record)}`.
pub fn public<T: Record>(record: &T) -> Value {
    let mut out = Map::new();
    out.insert("type".into(), Value::String(T::KIND.into()));
    if let Value::Object(fields) = serde_json::to_value(record).expect("record serializes") {
        out.extend(fields);
    }
    Value::Object(out)
}

/// A record of any kind, for the generic command boundary, access checks and receipts.
#[derive(Debug, Clone, PartialEq)]
pub struct AnyRecord {
    pub kind: &'static str,
    pub data: Map<String, Value>,
}

impl AnyRecord {
    pub fn of<T: Record>(record: &T) -> Self {
        let data = match serde_json::to_value(record).expect("record serializes") {
            Value::Object(map) => map,
            _ => Map::new(),
        };
        AnyRecord {
            kind: T::KIND,
            data,
        }
    }

    pub fn str(&self, field: &str) -> Option<&str> {
        self.data.get(field).and_then(Value::as_str)
    }

    pub fn id(&self) -> &str {
        self.str("id").unwrap_or_default()
    }

    pub fn version(&self) -> i32 {
        self.data
            .get("version")
            .and_then(Value::as_i64)
            .unwrap_or_default() as i32
    }

    pub fn facility_id(&self) -> &str {
        self.str("facility_id").unwrap_or_default()
    }

    pub fn patient_id(&self) -> Option<&str> {
        if self.kind == "patient" {
            Some(self.id())
        } else {
            self.str("patient_id")
        }
    }

    pub fn public(&self) -> Value {
        let mut out = Map::new();
        out.insert("type".into(), Value::String(self.kind.into()));
        out.extend(self.data.clone());
        Value::Object(out)
    }

    pub fn typed<T: Record>(&self) -> Option<T> {
        if self.kind != T::KIND {
            return None;
        }
        serde_json::from_value(Value::Object(self.data.clone())).ok()
    }
}

impl<T: Record> From<T> for AnyRecord {
    fn from(record: T) -> Self {
        AnyRecord::of(&record)
    }
}

/// Declares a record kind: struct, `Default` (Python dataclass defaults; `id` is a new
/// UUID and `version` is 1), column list and SQL values.
#[macro_export]
macro_rules! record {
    (@default) => { ::core::default::Default::default() };
    (@default $value:expr) => { $value };
    (
        $(#[$meta:meta])*
        pub struct $name:ident = $kind:literal {
            $( $(#[$fmeta:meta])* $field:ident : $ty:ty $(= $default:expr)? ),* $(,)?
        }
    ) => {
        $(#[$meta])*
        #[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, sqlx::FromRow)]
        pub struct $name {
            pub id: String,
            pub version: i32,
            pub facility_id: String,
            $( $(#[$fmeta])* pub $field: $ty, )*
        }

        impl ::core::default::Default for $name {
            fn default() -> Self {
                Self {
                    id: $crate::domain::records::identifier(),
                    version: 1,
                    facility_id: String::new(),
                    $( $field: $crate::record!(@default $($default)?), )*
                }
            }
        }

        impl $crate::domain::records::Record for $name {
            const KIND: &'static str = $kind;
            const TABLE: &'static str = concat!("fos_", $kind);
            const COLUMNS: &'static [&'static str] = &["id", "version", "facility_id", $(stringify!($field)),*];
            fn id(&self) -> &str { &self.id }
            fn version(&self) -> i32 { self.version }
            fn version_mut(&mut self) -> &mut i32 { &mut self.version }
            fn facility_id(&self) -> &str { &self.facility_id }
            fn values(&self) -> Vec<$crate::domain::records::SqlValue> {
                #[allow(unused_imports)]
                use $crate::domain::records::ToSql;
                vec![self.id.to_sql(), self.version.to_sql(), self.facility_id.to_sql(), $( self.$field.to_sql() ),*]
            }
        }
    };
}

fn s(value: &str) -> String {
    value.to_string()
}

record! {
    pub struct Membership = "membership" {
        subject: String,
        role: String,
        service: String,
        active: bool = true,
        on_duty: bool = true,
        practitioner_id: Option<String>,
        credential_reference: Option<String>,
        credential_version: Option<String>,
        eligible_until: Option<Timestamp>,
        #[sqlx(json)]
        privileges: Vec<String>,
        display_name: String,
        status: String = s("active"),
        invitation_expires_at: Option<Timestamp>,
        invited_by: Option<String>,
        accepted_at: Option<Timestamp>,
        duty_until: Option<Timestamp>,
        credential_status: String = s("legacy"),
        credential_sequence: i32,
        #[sqlx(json)]
        credential_actions: Vec<String>,
        status_reason: String,
    }
}

record! {
    pub struct Patient = "patient" {
        mrn: String,
        display_name: String,
        date_of_birth: Option<String>,
        identity_certainty: String = s("patient_reported"),
        chart_revision: i32 = 1,
        sex: String = s("unknown"),
        name_key: String,
        record_status: String = s("active"),
        duplicate_of: Option<String>,
    }
}

record! {
    pub struct Visit = "visit" {
        patient_id: String,
        service: String,
        reason: String,
        status: String = s("registered"),
        registered_at: Timestamp,
        disposition: Option<String>,
        arrival_mode: String = s("walk_in"),
        acuity: Option<String>,
        queue_priority: i32 = 2,
        triaged_at: Option<Timestamp>,
        capacity_override: String,
    }
}

record! {
    pub struct Scope = "scope" {
        patient_id: String,
        visit_id: String,
        service: String,
        holder_id: String,
        started_at: Timestamp,
        ended_at: Option<Timestamp>,
    }
}

record! {
    pub struct Encounter = "encounter" {
        patient_id: String,
        visit_id: String,
        scope_id: String,
        author_id: String,
        status: String = s("in_progress"),
        started_at: Timestamp,
    }
}

record! {
    pub struct Observation = "observation" {
        patient_id: String,
        visit_id: String,
        concept: String,
        value: String,
        unit: String,
        effective_at: Timestamp,
        performer_id: String,
        recorded_at: Timestamp,
        status: String = s("final"),
        amends_id: Option<String>,
    }
}

record! {
    pub struct Draft = "draft" {
        patient_id: String,
        visit_id: String,
        encounter_id: String,
        author_id: String,
        content: String,
        status: String = s("draft"),
        amends_id: Option<String>,
    }
}

record! {
    pub struct SignIntent = "sign_intent" {
        patient_id: String,
        visit_id: String,
        draft_id: String,
        author_id: String,
        challenge: String,
        payload_hash: String,
        draft_version: i32,
        chart_revision: i32,
        scope_id: String,
        scope_version: i32,
        membership_version: i32,
        signing_key_id: String,
        signing_scheme: String,
        signing_approval_reference: String,
        expires_at: Timestamp,
        status: String = s("frozen"),
    }
}

record! {
    pub struct SignedNote = "signed_note" {
        patient_id: String,
        visit_id: String,
        encounter_id: String,
        draft_id: String,
        intent_id: String,
        author_id: String,
        content: String,
        payload_hash: String,
        signature: String,
        signing_key_id: String,
        signing_scheme: String,
        signing_approval_reference: String,
        signed_at: Timestamp,
        amends_id: Option<String>,
    }
}

record! {
    pub struct Task = "task" {
        patient_id: String,
        visit_id: String,
        owner_id: String,
        service: String,
        title: String,
        due_at: Timestamp,
        required: bool = true,
        status: String = s("requested"),
        completion_evidence: Option<String>,
        completed_at: Option<Timestamp>,
    }
}

record! {
    pub struct Handoff = "handoff" {
        patient_id: String,
        visit_id: String,
        scope_id: String,
        scope_version: i32,
        sender_id: String,
        receiver_id: String,
        summary: String,
        source_service: String,
        target_service: String,
        status: String = s("offered"),
        accepted_at: Option<Timestamp>,
        declined_at: Option<Timestamp>,
        decision_reason: String,
    }
}
