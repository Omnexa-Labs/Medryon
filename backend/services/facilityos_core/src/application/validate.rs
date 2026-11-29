//! Request validation with pydantic's rules and FastAPI's error shape.

use std::str::FromStr;
use std::sync::LazyLock;

use regex::Regex;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::error::{AppError, FieldError};
use crate::time::AwareTime;

pub static IDENTIFIER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[0-9a-fA-F-]{36}$").unwrap());
pub static CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[a-z][a-z0-9_-]{0,63}$").unwrap());
pub static COUNTRY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Z]{2}$").unwrap());
pub static HASH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[0-9a-f]{64}$").unwrap());

/// A validated command or query body.
pub trait Input: DeserializeOwned + serde::Serialize + Send + Sync + 'static {
    /// Nullable fields that must still be present (pydantic fields without defaults).
    const REQUIRED: &'static [&'static str] = &[];
    fn validate(&mut self, v: &mut Validator);
}

#[derive(Default)]
pub struct Validator {
    pub errors: Vec<FieldError>,
}

fn loc(field: &str) -> Vec<&str> {
    let mut parts = vec!["body"];
    parts.extend(field.split('.').filter(|p| !p.is_empty()));
    parts
}

impl Validator {
    pub fn fail(&mut self, field: &str, kind: &str, msg: impl Into<String>) {
        self.errors.push(FieldError::new(&loc(field), kind, msg));
    }

    /// A model-level validator (`@model_validator`).
    pub fn model(&mut self, ok: bool, message: &str) {
        if !ok {
            self.errors.push(FieldError::new(
                &["body"],
                "value_error",
                format!("Value error, {message}"),
            ));
        }
    }

    /// `str_strip_whitespace=True` plus length bounds (characters, like `len`).
    pub fn text(&mut self, field: &str, value: &mut String, min: usize, max: usize) {
        let trimmed = value.trim();
        if trimmed.len() != value.len() {
            *value = trimmed.to_string();
        }
        let count = value.chars().count();
        if count < min {
            self.fail(
                field,
                "string_too_short",
                format!(
                    "String should have at least {min} character{}",
                    if min == 1 { "" } else { "s" }
                ),
            );
        } else if count > max {
            self.fail(
                field,
                "string_too_long",
                format!("String should have at most {max} characters"),
            );
        }
    }

    pub fn opt_text(&mut self, field: &str, value: &mut Option<String>, min: usize, max: usize) {
        if let Some(inner) = value.as_mut() {
            self.text(field, inner, min, max);
        }
    }

    pub fn pattern(&mut self, field: &str, value: &mut String, regex: &Regex) {
        let trimmed = value.trim();
        if trimmed.len() != value.len() {
            *value = trimmed.to_string();
        }
        if !regex.is_match(value) {
            self.fail(
                field,
                "string_pattern_mismatch",
                format!("String should match pattern '{}'", regex.as_str()),
            );
        }
    }

    pub fn identifier(&mut self, field: &str, value: &mut String) {
        self.pattern(field, value, &IDENTIFIER);
    }

    pub fn opt_identifier(&mut self, field: &str, value: &mut Option<String>) {
        if let Some(inner) = value.as_mut() {
            self.identifier(field, inner);
        }
    }

    pub fn choice(&mut self, field: &str, value: &str, options: &[&str]) {
        if !options.contains(&value) {
            let expected = match options {
                [] => String::new(),
                [only] => format!("'{only}'"),
                [init @ .., last] => format!(
                    "{} or '{last}'",
                    init.iter()
                        .map(|o| format!("'{o}'"))
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            };
            self.fail(
                field,
                "literal_error",
                format!("Input should be {expected}"),
            );
        }
    }

    pub fn range(&mut self, field: &str, value: i64, min: i64, max: i64) {
        if value < min {
            self.fail(
                field,
                "greater_than_equal",
                format!("Input should be greater than or equal to {min}"),
            );
        } else if value > max {
            self.fail(
                field,
                "less_than_equal",
                format!("Input should be less than or equal to {max}"),
            );
        }
    }

    pub fn items(&mut self, field: &str, count: usize, min: usize, max: usize) {
        if count < min {
            self.fail(
                field,
                "too_short",
                format!("List should have at least {min} item after validation, not {count}"),
            );
        } else if count > max {
            self.fail(
                field,
                "too_long",
                format!("List should have at most {max} items after validation, not {count}"),
            );
        }
    }

    /// `date.fromisoformat(value).isoformat()`.
    pub fn iso_date(&mut self, field: &str, value: &mut String) -> Option<chrono::NaiveDate> {
        let trimmed = value.trim().to_string();
        let parsed = chrono::NaiveDate::parse_from_str(&trimmed, "%Y-%m-%d")
            .ok()
            .filter(|_| trimmed.len() == 10)
            .or_else(|| {
                chrono::NaiveDate::parse_from_str(&trimmed, "%Y%m%d")
                    .ok()
                    .filter(|_| trimmed.len() == 8)
            });
        match parsed {
            Some(date) => {
                *value = date.format("%Y-%m-%d").to_string();
                Some(date)
            }
            None => {
                self.fail(
                    field,
                    "value_error",
                    format!("Value error, Invalid isoformat string: '{trimmed}'"),
                );
                None
            }
        }
    }

    pub fn timezone(&mut self, field: &str, value: &str) {
        if chrono_tz::Tz::from_str(value).is_err() {
            self.fail(field, "value_error", "Value error, Unknown timezone");
        }
    }

    pub fn finish(self) -> Result<(), AppError> {
        if self.errors.is_empty() {
            Ok(())
        } else {
            Err(AppError::validation(self.errors))
        }
    }
}

/// A date-time that must carry an offset (pydantic `AwareDatetime`).
#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Serialize)]
pub struct Aware(pub AwareTime);

impl<'de> serde::Deserialize<'de> for Aware {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        let text = value.as_str().ok_or_else(|| {
            serde::de::Error::custom("datetime_type: Input should be a valid datetime")
        })?;
        if let Some(aware) = AwareTime::parse(text) {
            return Ok(Aware(aware));
        }
        let naive = chrono::NaiveDateTime::parse_from_str(text.trim(), "%Y-%m-%dT%H:%M:%S%.f")
            .is_ok()
            || chrono::NaiveDateTime::parse_from_str(text.trim(), "%Y-%m-%d %H:%M:%S%.f").is_ok();
        if naive {
            Err(serde::de::Error::custom(
                "timezone_aware: Input should have timezone info",
            ))
        } else {
            Err(serde::de::Error::custom(
                "datetime_from_date_parsing: Input should be a valid datetime",
            ))
        }
    }
}

impl Aware {
    pub fn utc(&self) -> crate::time::Timestamp {
        self.0.utc()
    }
}

/// Parse and validate a JSON body into `T` (FastAPI's 422 on any failure).
pub fn parse_body<T: Input>(bytes: &[u8]) -> Result<(T, Value), AppError> {
    let raw: Value = serde_json::from_slice(bytes).map_err(|e| {
        AppError::validation(vec![FieldError::new(
            &["body"],
            "json_invalid",
            format!("JSON decode error: {e}"),
        )])
    })?;
    let Some(object) = raw.as_object() else {
        return Err(AppError::validation(vec![FieldError::new(
            &["body"],
            "model_attributes_type",
            "Input should be a valid dictionary or object to extract fields from",
        )]));
    };
    let missing: Vec<FieldError> = T::REQUIRED
        .iter()
        .filter(|name| !object.contains_key(**name))
        .map(|name| FieldError::missing("body", name))
        .collect();
    if !missing.is_empty() {
        return Err(AppError::validation(missing));
    }
    let mut input: T = serde_json::from_value(raw)
        .map_err(|e| AppError::validation(vec![serde_error(&e.to_string())]))?;
    let mut validator = Validator::default();
    input.validate(&mut validator);
    validator.finish()?;
    let dumped = serde_json::to_value(&input).map_err(|e| AppError::internal(e.to_string()))?;
    Ok((input, dumped))
}

/// Map serde's message to a FastAPI-like entry with the field location when known.
fn serde_error(message: &str) -> FieldError {
    let field = message.split('`').nth(1).unwrap_or_default();
    if message.starts_with("missing field") {
        return FieldError::missing("body", field);
    }
    if message.starts_with("unknown field") {
        return FieldError::new(
            &["body", field],
            "extra_forbidden",
            "Extra inputs are not permitted",
        );
    }
    let (kind, text) = match message.split_once(": ") {
        Some((kind, rest)) if !kind.contains(' ') => (kind.to_string(), rest.to_string()),
        _ => ("type_error".to_string(), message.to_string()),
    };
    let text = text.split(" at line ").next().unwrap_or(&text).to_string();
    FieldError::new(&["body"], &kind, text)
}

/// Python `Decimal(value).is_finite()` for an already stripped string.
pub fn finite_decimal(value: &str) -> bool {
    let text = value.trim();
    let body = text.strip_prefix(['+', '-']).unwrap_or(text);
    let (mantissa, exponent) = match body.find(['e', 'E']) {
        Some(index) => (&body[..index], Some(&body[index + 1..])),
        None => (body, None),
    };
    let digits_ok = |s: &str| {
        !s.is_empty()
            && s.chars().all(|c| c.is_ascii_digit() || c == '_')
            && !s.starts_with('_')
            && !s.ends_with('_')
            && !s.contains("__")
    };
    let mantissa_ok = match mantissa.split_once('.') {
        Some((int, frac)) => {
            (int.is_empty() || digits_ok(int))
                && (frac.is_empty() || digits_ok(frac))
                && !(int.is_empty() && frac.is_empty())
        }
        None => digits_ok(mantissa),
    };
    let exponent_ok = match exponent {
        None => true,
        Some(e) => digits_ok(e.strip_prefix(['+', '-']).unwrap_or(e)),
    };
    mantissa_ok && exponent_ok
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decimals() {
        for ok in ["1", "-1.5", "+2.", ".5", "1e3", "1_000", "36.6"] {
            assert!(finite_decimal(ok), "{ok}");
        }
        for bad in ["", "NaN", "inf", "Infinity", "1..2", "abc", "_1", "1e", "."] {
            assert!(!finite_decimal(bad), "{bad}");
        }
    }
}
