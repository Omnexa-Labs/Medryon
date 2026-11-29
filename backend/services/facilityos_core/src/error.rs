//! Business rule violations and transport errors.
//!
//! Response bodies match the Python service: rule violations are
//! `{"error": {"code": ...}}`, HTTP-level failures (authentication) are
//! `{"detail": "..."}` and request validation is FastAPI's `{"detail": [...]}`.

use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use serde_json::{json, Value};

pub type AppResult<T> = Result<T, AppError>;

/// One FastAPI-style validation problem (`loc`, `msg`, `type`).
#[derive(Debug, Clone, serde::Serialize)]
pub struct FieldError {
    #[serde(rename = "type")]
    pub kind: String,
    pub loc: Vec<Value>,
    pub msg: String,
}

impl FieldError {
    pub fn new(loc: &[&str], kind: &str, msg: impl Into<String>) -> Self {
        Self {
            kind: kind.to_string(),
            loc: loc
                .iter()
                .map(|s| Value::String((*s).to_string()))
                .collect(),
            msg: msg.into(),
        }
    }

    pub fn missing(location: &str, name: &str) -> Self {
        Self::new(&[location, name], "missing", "Field required")
    }
}

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    /// A domain/business rule (`RuleViolation` in the Python service).
    #[error("{code}")]
    Rule { code: &'static str, status: u16 },
    /// An HTTP-level refusal with a string `detail` (authentication, erasure fence).
    #[error("{detail}")]
    Http { status: u16, detail: &'static str },
    /// Request validation (422, FastAPI shape).
    #[error("request validation failed")]
    Validation(Vec<FieldError>),
    /// A complete JSON body with a status (e.g. `PURGE_INCOMPLETE`).
    #[error("response {status}")]
    Body { status: u16, body: Value },
    #[error(transparent)]
    Database(#[from] sqlx::Error),
    #[error("{0}")]
    Internal(String),
}

impl AppError {
    pub const fn rule(code: &'static str, status: u16) -> Self {
        AppError::Rule { code, status }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        AppError::Internal(message.into())
    }

    pub fn validation(errors: Vec<FieldError>) -> Self {
        AppError::Validation(errors)
    }

    /// The rule code, when this is a rule violation.
    pub fn code(&self) -> Option<&'static str> {
        match self {
            AppError::Rule { code, .. } => Some(code),
            _ => None,
        }
    }

    pub fn status(&self) -> u16 {
        match self {
            AppError::Rule { status, .. } | AppError::Http { status, .. } => *status,
            AppError::Body { status, .. } => *status,
            AppError::Validation(_) => 422,
            AppError::Database(error) if integrity_violation(error) => 409,
            AppError::Database(_) | AppError::Internal(_) => 500,
        }
    }
}

/// `require(condition, code, status)` from the Python domain.
#[inline]
pub fn require(condition: bool, code: &'static str, status: u16) -> AppResult<()> {
    if condition {
        Ok(())
    } else {
        Err(AppError::Rule { code, status })
    }
}

/// SQLSTATE class 23 (unique, foreign key, check, not-null): a concurrent or invalid write.
pub fn integrity_violation(error: &sqlx::Error) -> bool {
    match error {
        sqlx::Error::Database(db) => db.code().is_some_and(|code| code.starts_with("23")),
        _ => false,
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let status =
            StatusCode::from_u16(self.status()).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        let body = match &self {
            AppError::Rule { code, .. } => json!({"error": {"code": code}}),
            AppError::Http { detail, .. } => json!({"detail": detail}),
            AppError::Validation(errors) => json!({"detail": errors}),
            AppError::Body { body, .. } => body.clone(),
            // SQL errors can contain chart values and credential details; never echo them.
            AppError::Database(error) if integrity_violation(error) => {
                json!({"error": {"code": "record_integrity_conflict"}})
            }
            AppError::Database(error) => {
                tracing::error!(
                    kind = database_error_kind(error),
                    "facilityos.database_error"
                );
                json!({"error": {"code": "internal_error"}})
            }
            AppError::Internal(message) => {
                tracing::error!(message = %message, "facilityos.internal_error");
                json!({"error": {"code": "internal_error"}})
            }
        };
        let mut response = (status, axum::Json(body)).into_response();
        response
            .headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        response
    }
}

/// A log-safe description of a database failure (SQLSTATE only, never the message).
pub fn database_error_kind(error: &sqlx::Error) -> String {
    match error {
        sqlx::Error::Database(db) => format!("sqlstate:{}", db.code().unwrap_or_default()),
        sqlx::Error::PoolTimedOut => "pool_timed_out".into(),
        sqlx::Error::PoolClosed => "pool_closed".into(),
        sqlx::Error::Io(_) => "io".into(),
        sqlx::Error::RowNotFound => "row_not_found".into(),
        sqlx::Error::ColumnDecode { .. } | sqlx::Error::Decode(_) => "decode".into(),
        _ => "other".into(),
    }
}
