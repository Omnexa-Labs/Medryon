//! Request extraction: verified callers, facility workspaces, headers, bodies and queries.

use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{FromRequest, FromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::HeaderMap;
use serde_json::Value;

use crate::application::validate::{parse_body, Input};
use crate::error::{require, AppError, AppResult, FieldError};
use crate::infrastructure::security::Principal;
use crate::services::{Services, Workspace};
use crate::time::{AwareTime, Timestamp};

fn header<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers.get(name).and_then(|v| v.to_str().ok())
}

fn missing_header(name: &str) -> AppError {
    AppError::validation(vec![FieldError::missing("header", name)])
}

/// A verified platform access token (user routes without a facility context).
pub struct Caller(pub Principal);

impl FromRequestParts<Arc<Services>> for Caller {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        services: &Arc<Services>,
    ) -> Result<Self, Self::Rejection> {
        let principal = services
            .tokens
            .principal(header(&parts.headers, "authorization"), false)?;
        Ok(Caller(principal))
    }
}

/// A platform token that may also be a `typ=service` token (internal routes only).
pub struct ServiceCaller(pub Principal);

impl FromRequestParts<Arc<Services>> for ServiceCaller {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        services: &Arc<Services>,
    ) -> Result<Self, Self::Rejection> {
        let principal = services
            .tokens
            .principal(header(&parts.headers, "authorization"), true)?;
        Ok(ServiceCaller(principal))
    }
}

/// The caller's facility workspace from the opaque `X-Facility-Context` handle.
/// Database routing comes from the operator map, never from the caller.
pub struct Current(pub Workspace);

impl FromRequestParts<Arc<Services>> for Current {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        services: &Arc<Services>,
    ) -> Result<Self, Self::Rejection> {
        let Caller(principal) = Caller::from_request_parts(parts, services).await?;
        let handle = header(&parts.headers, "x-facility-context")
            .ok_or_else(|| missing_header("X-Facility-Context"))?;
        let actor = services.contexts.resolve(&principal, handle).await?;
        Ok(Current(Workspace::new(Arc::clone(services), actor)?))
    }
}

/// `Idempotency-Key` (validated by `idempotency` when the command runs).
pub struct IdemKey(pub String);

impl<S: Send + Sync> FromRequestParts<S> for IdemKey {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Self::Rejection> {
        let key = header(&parts.headers, "idempotency-key")
            .ok_or_else(|| missing_header("Idempotency-Key"))?;
        Ok(IdemKey(key.to_string()))
    }
}

/// Optional `If-Match` with the reviewed revision.
pub struct IfMatch(pub Option<String>);

impl<S: Send + Sync> FromRequestParts<S> for IfMatch {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Self::Rejection> {
        Ok(IfMatch(
            header(&parts.headers, "if-match").map(str::to_string),
        ))
    }
}

pub fn idempotency(key: &str) -> AppResult<String> {
    require(
        (1..=128).contains(&key.chars().count())
            && key.is_ascii()
            && !key.chars().any(char::is_whitespace),
        "invalid_idempotency_key",
        422,
    )?;
    Ok(key.to_string())
}

pub fn revision(if_match: Option<&str>) -> AppResult<i32> {
    let value = if_match.ok_or(AppError::rule("resource_version_required", 428))?;
    let value = value.trim_matches('"');
    let parsed = (!value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()))
        .then(|| value.parse::<i64>().ok())
        .flatten()
        .filter(|v| *v > 0 && *v < (1i64 << 31));
    parsed
        .map(|v| v as i32)
        .ok_or(AppError::rule("invalid_resource_version", 422))
}

/// A validated JSON body and its `model_dump()`.
pub struct Body<T>(pub T, pub Value);

impl<T: Input, S: Send + Sync> FromRequest<S> for Body<T> {
    type Rejection = AppError;

    async fn from_request(request: Request, state: &S) -> Result<Self, Self::Rejection> {
        let bytes = Bytes::from_request(request, state).await.map_err(|_| {
            AppError::validation(vec![FieldError::new(
                &["body"],
                "too_large",
                "Request body is too large or unreadable",
            )])
        })?;
        if bytes.is_empty() {
            return Err(AppError::validation(vec![FieldError::new(
                &["body"],
                "missing",
                "Field required",
            )]));
        }
        let (input, dump) = parse_body::<T>(&bytes)?;
        Ok(Body(input, dump))
    }
}

/// A path identifier, canonicalized like FastAPI's `UUID` (`str(id)`).
pub fn uuid_path(name: &str, raw: &str) -> AppResult<String> {
    uuid::Uuid::parse_str(raw).map(|u| u.to_string()).map_err(|_| {
        AppError::validation(vec![FieldError::new(
            &["path", name],
            "uuid_parsing",
            "Input should be a valid UUID, invalid character: expected an optional prefix of `urn:uuid:` followed by [0-9a-fA-F-], found `.` at 1",
        )])
    })
}

/// Query parameters with FastAPI validation (all problems reported together).
pub struct QueryArgs {
    values: HashMap<String, String>,
    errors: Vec<FieldError>,
}

impl<S: Send + Sync> FromRequestParts<S> for QueryArgs {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Self::Rejection> {
        let values = url::form_urlencoded::parse(parts.uri.query().unwrap_or_default().as_bytes())
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        Ok(QueryArgs {
            values,
            errors: vec![],
        })
    }
}

impl QueryArgs {
    fn fail(&mut self, name: &str, kind: &str, msg: impl Into<String>) {
        self.errors
            .push(FieldError::new(&["query", name], kind, msg));
    }

    /// `Annotated[int, Query(ge=1, le=100)]`.
    pub fn limit(&mut self, default: usize) -> usize {
        self.int("limit", default as i64, 1, 100) as usize
    }

    pub fn int(&mut self, name: &str, default: i64, min: i64, max: i64) -> i64 {
        let Some(raw) = self.values.get(name).cloned() else {
            return default;
        };
        match raw.trim().parse::<i64>() {
            Ok(v) if v < min => {
                self.fail(
                    name,
                    "greater_than_equal",
                    format!("Input should be greater than or equal to {min}"),
                );
                default
            }
            Ok(v) if v > max => {
                self.fail(
                    name,
                    "less_than_equal",
                    format!("Input should be less than or equal to {max}"),
                );
                default
            }
            Ok(v) => v,
            Err(_) => {
                self.fail(
                    name,
                    "int_parsing",
                    "Input should be a valid integer, unable to parse string as an integer",
                );
                default
            }
        }
    }

    /// An optional UUID (`str(UUID)` canonical form).
    pub fn uuid(&mut self, name: &str) -> Option<String> {
        let raw = self.values.get(name).cloned()?;
        match uuid::Uuid::parse_str(raw.trim()) {
            Ok(id) => Some(id.to_string()),
            Err(_) => {
                self.fail(name, "uuid_parsing", "Input should be a valid UUID");
                None
            }
        }
    }

    /// An optional text parameter with length bounds.
    pub fn text(&mut self, name: &str, min: usize, max: usize) -> Option<String> {
        let raw = self.values.get(name).cloned()?;
        let count = raw.chars().count();
        if count < min {
            self.fail(
                name,
                "string_too_short",
                format!("String should have at least {min} character"),
            );
            None
        } else if count > max {
            self.fail(
                name,
                "string_too_long",
                format!("String should have at most {max} characters"),
            );
            None
        } else {
            Some(raw)
        }
    }

    /// An opaque cursor (`next_cursor`), at most 128 characters.
    pub fn cursor(&mut self) -> Option<String> {
        self.text("after", 0, 128).filter(|c| !c.is_empty())
    }

    pub fn boolean(&mut self, name: &str) -> bool {
        let Some(raw) = self.values.get(name).cloned() else {
            return false;
        };
        match raw.trim().to_lowercase().as_str() {
            "1" | "true" | "t" | "yes" | "y" | "on" => true,
            "0" | "false" | "f" | "no" | "n" | "off" => false,
            _ => {
                self.fail(
                    name,
                    "bool_parsing",
                    "Input should be a valid boolean, unable to interpret input",
                );
                false
            }
        }
    }

    pub fn aware(&mut self, name: &str) -> Option<Timestamp> {
        let raw = self.values.get(name).cloned()?;
        match AwareTime::parse(&raw) {
            Some(value) => Some(value.utc()),
            None => {
                self.fail(name, "timezone_aware", "Input should have timezone info");
                None
            }
        }
    }

    pub fn finish(self) -> AppResult<()> {
        if self.errors.is_empty() {
            Ok(())
        } else {
            Err(AppError::validation(self.errors))
        }
    }
}
