//! Timestamps with the Python service's wire formats.
//!
//! - Responses use `datetime.isoformat()`: `2026-11-14T10:00:00.123456+00:00`
//!   (fraction omitted when zero).
//! - Digests use `str(datetime)`: `2026-11-14 10:00:00.123456+00:00`, keeping the
//!   caller's original offset for request payloads (`AwareTime`).
//!
//! Values are truncated to microseconds, the PostgreSQL and Python resolution, so an
//! in-memory value always equals what the database returns.

use chrono::{
    DateTime, Duration, FixedOffset, NaiveDate, NaiveDateTime, Offset, SecondsFormat, TimeZone,
    Timelike, Utc,
};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use sqlx::postgres::{PgArgumentBuffer, PgTypeInfo, PgValueRef};
use sqlx::{Decode, Encode, Postgres, Type};
use std::fmt;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Timestamp(pub DateTime<Utc>);

pub fn now() -> Timestamp {
    Timestamp::from_utc(Utc::now())
}

fn truncate_micros<Tz: TimeZone>(value: DateTime<Tz>) -> DateTime<Tz> {
    let nanos = value.nanosecond();
    value
        .with_nanosecond(nanos - nanos % 1000)
        .expect("valid nanosecond")
}

impl Timestamp {
    pub fn from_utc(value: DateTime<Utc>) -> Self {
        Timestamp(truncate_micros(value))
    }

    pub fn from_unix(seconds: i64) -> Option<Self> {
        Utc.timestamp_opt(seconds, 0).single().map(Timestamp)
    }

    pub fn inner(&self) -> DateTime<Utc> {
        self.0
    }

    /// `datetime.isoformat()` of a UTC-aware datetime.
    pub fn isoformat(&self) -> String {
        isoformat(&self.0.fixed_offset(), 'T')
    }

    /// `str(datetime)` of a UTC-aware datetime.
    pub fn py_str(&self) -> String {
        isoformat(&self.0.fixed_offset(), ' ')
    }

    pub fn plus_minutes(&self, minutes: i64) -> Self {
        Timestamp(self.0 + Duration::minutes(minutes))
    }

    pub fn plus_seconds(&self, seconds: i64) -> Self {
        Timestamp(self.0 + Duration::seconds(seconds))
    }

    pub fn seconds_since(&self, earlier: &Timestamp) -> f64 {
        (self.0 - earlier.0).num_microseconds().unwrap_or(i64::MAX) as f64 / 1_000_000.0
    }

    pub fn date(&self) -> NaiveDate {
        self.0.date_naive()
    }

    /// Parse an ISO 8601 date-time that carries an offset (Python `fromisoformat`/pydantic).
    pub fn parse(value: &str) -> Option<Self> {
        AwareTime::parse(value).map(|aware| aware.utc())
    }
}

impl fmt::Debug for Timestamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.isoformat())
    }
}

impl fmt::Display for Timestamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.isoformat())
    }
}

fn isoformat(value: &DateTime<FixedOffset>, separator: char) -> String {
    let micros = value.nanosecond() / 1000;
    let mut text = value.naive_local().format("%Y-%m-%d").to_string();
    text.push(separator);
    text.push_str(&value.naive_local().format("%H:%M:%S").to_string());
    if micros != 0 {
        text.push_str(&format!(".{micros:06}"));
    }
    let offset = value.offset().fix().local_minus_utc();
    let sign = if offset < 0 { '-' } else { '+' };
    let offset = offset.abs();
    text.push_str(&format!(
        "{sign}{:02}:{:02}",
        offset / 3600,
        (offset % 3600) / 60
    ));
    if offset % 60 != 0 {
        text.push_str(&format!(":{:02}", offset % 60));
    }
    text
}

impl Serialize for Timestamp {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.isoformat())
    }
}

impl<'de> Deserialize<'de> for Timestamp {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        Timestamp::parse(&text).ok_or_else(|| serde::de::Error::custom("invalid aware datetime"))
    }
}

impl Type<Postgres> for Timestamp {
    fn type_info() -> PgTypeInfo {
        <DateTime<Utc> as Type<Postgres>>::type_info()
    }
    fn compatible(ty: &PgTypeInfo) -> bool {
        <DateTime<Utc> as Type<Postgres>>::compatible(ty)
    }
}

impl<'r> Decode<'r, Postgres> for Timestamp {
    fn decode(value: PgValueRef<'r>) -> Result<Self, sqlx::error::BoxDynError> {
        Ok(Timestamp(<DateTime<Utc> as Decode<Postgres>>::decode(
            value,
        )?))
    }
}

impl Encode<'_, Postgres> for Timestamp {
    fn encode_by_ref(
        &self,
        buf: &mut PgArgumentBuffer,
    ) -> Result<sqlx::encode::IsNull, sqlx::error::BoxDynError> {
        <DateTime<Utc> as Encode<Postgres>>::encode_by_ref(&self.0, buf)
    }
}

/// A request date-time that kept its offset, as pydantic's `AwareDatetime` does.
/// Serializes as Python `str(datetime)` for idempotency digests.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct AwareTime(pub DateTime<FixedOffset>);

impl AwareTime {
    pub fn utc(&self) -> Timestamp {
        Timestamp(self.0.with_timezone(&Utc))
    }

    /// ISO 8601 with `T` or a space, optional fraction (truncated to microseconds) and a
    /// mandatory `Z`/`±HH:MM[:SS]`/`±HHMM` offset. Naive values are rejected.
    pub fn parse(value: &str) -> Option<Self> {
        let value = value.trim();
        if value.len() < 20 || !value.is_ascii() {
            return None;
        }
        let (date, rest) = value.split_at(10);
        let separator = rest.chars().next()?;
        if separator != 'T' && separator != 't' && separator != ' ' {
            return None;
        }
        let rest = &rest[1..];
        let offset_start = rest.find(['Z', 'z', '+', '-'])?;
        let (clock, offset) = rest.split_at(offset_start);
        let date = NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()?;
        let (clock, fraction) = match clock.split_once(['.', ',']) {
            Some((clock, fraction)) => (clock, Some(fraction)),
            None => (clock, None),
        };
        let time = chrono::NaiveTime::parse_from_str(clock, "%H:%M:%S")
            .or_else(|_| chrono::NaiveTime::parse_from_str(clock, "%H:%M"))
            .ok()?;
        let mut micros = 0u32;
        if let Some(fraction) = fraction {
            if fraction.is_empty() || !fraction.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            let digits: String = fraction.chars().chain("000000".chars()).take(6).collect();
            micros = digits.parse().ok()?;
        }
        let seconds = match offset {
            "Z" | "z" => 0,
            _ => {
                let sign = if offset.starts_with('-') { -1 } else { 1 };
                let digits: String = offset[1..].chars().filter(|c| *c != ':').collect();
                if !digits.bytes().all(|b| b.is_ascii_digit()) || !matches!(digits.len(), 2 | 4 | 6)
                {
                    return None;
                }
                let hours: i32 = digits[0..2].parse().ok()?;
                let minutes: i32 = if digits.len() >= 4 {
                    digits[2..4].parse().ok()?
                } else {
                    0
                };
                let secs: i32 = if digits.len() == 6 {
                    digits[4..6].parse().ok()?
                } else {
                    0
                };
                if hours > 23 || minutes > 59 || secs > 59 {
                    return None;
                }
                sign * (hours * 3600 + minutes * 60 + secs)
            }
        };
        let offset = FixedOffset::east_opt(seconds)?;
        let naive = NaiveDateTime::new(date, time.with_nanosecond(micros * 1000)?);
        offset.from_local_datetime(&naive).single().map(AwareTime)
    }
}

impl fmt::Debug for AwareTime {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&isoformat(&self.0, 'T'))
    }
}

impl Serialize for AwareTime {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&isoformat(&self.0, ' '))
    }
}

/// The UTC truncation of `Utc::now()` as a fixed-offset value (tests and defaults).
pub fn utc_now_fixed() -> DateTime<FixedOffset> {
    truncate_micros(Utc::now()).fixed_offset()
}

pub fn seconds_format(value: &DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Micros, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn python_formats() {
        let t = Timestamp::parse("2026-01-02T03:04:05.0006+01:00").unwrap();
        assert_eq!(t.isoformat(), "2026-01-02T02:04:05.000600+00:00");
        let aware = AwareTime::parse("2026-01-02T03:04:05.0006+01:00").unwrap();
        assert_eq!(
            serde_json::to_string(&aware).unwrap(),
            "\"2026-01-02 03:04:05.000600+01:00\""
        );
        let whole = Timestamp::parse("2026-01-02 03:04:05Z").unwrap();
        assert_eq!(whole.isoformat(), "2026-01-02T03:04:05+00:00");
        assert_eq!(whole.py_str(), "2026-01-02 03:04:05+00:00");
        assert!(Timestamp::parse("2026-01-02T03:04:05").is_none());
    }
}
