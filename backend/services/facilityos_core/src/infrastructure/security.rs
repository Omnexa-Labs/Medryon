//! Platform tokens, pinned-issuer eligibility assertions and institutional attestation.

use std::collections::{BTreeMap, HashSet};

use base64::Engine;
use ed25519_dalek::pkcs8::DecodePrivateKey;
use ed25519_dalek::{Signer as _, SigningKey};
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde_json::{json, Value};

use crate::canonical::sha256_hex;
use crate::domain::administration::EligibilityEvidence;
use crate::error::{AppError, AppResult};
use crate::time::{now, Timestamp};

pub const TYP_ACCESS: &str = "access";
pub const TYP_SERVICE: &str = "service";

/// The verified identity behind a request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Principal {
    pub subject: String,
    pub role: String,
    pub typ: String,
    pub service: Option<String>,
    pub session_id: Option<String>,
    pub jti: Option<String>,
}

impl Principal {
    pub fn is_service(&self) -> bool {
        self.typ == TYP_SERVICE
    }
}

fn claim_text(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        other => Some(other.to_string()),
    }
}

/// Explicit, account-scoped hosted evaluation (`shared.deployment_profile`).
#[derive(Debug, Clone, Default)]
pub struct HostedTestProfile {
    pub enabled: bool,
    participants: BTreeMap<String, String>,
}

impl HostedTestProfile {
    pub fn from_env() -> Result<Self, String> {
        let flag = std::env::var("MEDAPP_HOSTED_TEST_PROFILE")
            .unwrap_or_else(|_| "false".into())
            .to_lowercase();
        match flag.as_str() {
            "false" => return Ok(Self::default()),
            "true" => {}
            _ => return Err("MEDAPP_HOSTED_TEST_PROFILE must be true or false".into()),
        }
        if std::env::var("ENV").ok().as_deref() != Some("test") {
            return Err("the hosted test profile requires ENV=test exactly".into());
        }
        if std::env::var("MEDAPP_AI_ENV").is_ok_and(|v| v != "test") {
            return Err("MEDAPP_AI_ENV conflicts with the hosted test profile".into());
        }
        let raw: Value = serde_json::from_str(
            &std::env::var("MEDAPP_TEST_COHORT").unwrap_or_else(|_| "[]".into()),
        )
        .map_err(|_| "MEDAPP_TEST_COHORT must be a JSON array")?;
        let rows = raw
            .as_array()
            .ok_or("MEDAPP_TEST_COHORT must be a JSON array")?;
        let mut participants = BTreeMap::new();
        for row in rows {
            let id = row
                .get("user_id")
                .and_then(Value::as_str)
                .and_then(|v| uuid::Uuid::parse_str(v).ok());
            let role = row.get("role").and_then(Value::as_str);
            let (Some(id), Some(role)) = (id, role) else {
                return Err("invalid hosted-test participant".into());
            };
            if !["user", "doctor", "nurse", "allied", "admin"].contains(&role) {
                return Err("invalid hosted-test participant role".into());
            }
            if participants
                .insert(id.to_string(), role.to_string())
                .is_some()
            {
                return Err("duplicate hosted-test account IDs".into());
            }
        }
        Ok(HostedTestProfile {
            enabled: true,
            participants,
        })
    }

    fn admits(&self, subject: Option<&str>, role: Option<&str>) -> bool {
        let Some(id) = subject.and_then(|s| uuid::Uuid::parse_str(s).ok()) else {
            return false;
        };
        role.is_some_and(|role| {
            self.participants
                .get(&id.to_string())
                .is_some_and(|r| r == role)
        })
    }
}

pub struct TokenVerifier {
    secret: String,
    audience: String,
    issuer: String,
    profile: HostedTestProfile,
}

impl TokenVerifier {
    pub fn new(secret: &str, audience: &str, issuer: &str, profile: HostedTestProfile) -> Self {
        TokenVerifier {
            secret: secret.into(),
            audience: audience.into(),
            issuer: issuer.into(),
            profile,
        }
    }

    /// `make_principal_dependency(...)`: 503 when unconfigured, 401 for anything invalid.
    pub fn principal(
        &self,
        authorization: Option<&str>,
        allow_service: bool,
    ) -> AppResult<Principal> {
        if self.secret.is_empty() {
            tracing::warn!("auth.unconfigured principal dependency invoked with an empty secret");
            return Err(AppError::Http {
                status: 503,
                detail: "auth not configured",
            });
        }
        let missing = AppError::Http {
            status: 401,
            detail: "missing bearer token",
        };
        let header = authorization.ok_or(missing)?;
        if header.len() < 7 || !header[..7].eq_ignore_ascii_case("bearer ") {
            return Err(AppError::Http {
                status: 401,
                detail: "missing bearer token",
            });
        }
        let token = header[7..].trim();
        if token.is_empty() {
            return Err(AppError::Http {
                status: 401,
                detail: "missing bearer token",
            });
        }
        let invalid = || AppError::Http {
            status: 401,
            detail: "invalid token",
        };
        let claims = self.decode(token).ok_or_else(invalid)?;
        let typ = claims.get("typ").and_then(Value::as_str);
        let allowed = typ == Some(TYP_ACCESS) || (allow_service && typ == Some(TYP_SERVICE));
        if !allowed {
            return Err(invalid());
        }
        let subject = claims
            .get("sub")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty());
        let role = claims
            .get("role")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty());
        let (Some(subject), Some(role)) = (subject, role) else {
            return Err(invalid());
        };
        Ok(Principal {
            subject: subject.into(),
            role: role.into(),
            typ: typ.unwrap_or(TYP_ACCESS).into(),
            service: claims
                .get("svc")
                .and_then(Value::as_str)
                .map(str::to_string),
            session_id: claim_text(claims.get("sid")),
            jti: claim_text(claims.get("jti")),
        })
    }

    fn decode(&self, token: &str) -> Option<serde_json::Map<String, Value>> {
        let mut validation = Validation::new(Algorithm::HS256);
        validation.leeway = 0;
        validation.set_audience(&[&self.audience]);
        validation.set_issuer(&[&self.issuer]);
        validation.set_required_spec_claims(&["exp"]);
        validation.validate_nbf = true;
        let data = jsonwebtoken::decode::<serde_json::Map<String, Value>>(
            token,
            &DecodingKey::from_secret(self.secret.as_bytes()),
            &validation,
        )
        .ok()?;
        let claims = data.claims;
        // PyJWT: `iat` must be an integer that is not in the future.
        if let Some(iat) = claims.get("iat") {
            let iat = iat.as_f64()?;
            if iat > chrono::Utc::now().timestamp() as f64 {
                return None;
            }
        }
        if self.profile.enabled
            && claims.get("typ").and_then(Value::as_str) == Some(TYP_ACCESS)
            && !self.profile.admits(
                claims.get("sub").and_then(Value::as_str),
                claims.get("role").and_then(Value::as_str),
            )
        {
            return None;
        }
        Some(claims)
    }
}

/// HS256 token with the platform's claims (`shared.auth.jwt`): tests and service calls.
pub fn issue_token(claims: &Value, secret: &str) -> String {
    jsonwebtoken::encode(
        &Header::new(Algorithm::HS256),
        claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .expect("token encodes")
}

pub fn issue_access_token(
    subject: &str,
    role: &str,
    secret: &str,
    audience: &str,
    issuer: &str,
    session_id: Option<&str>,
    ttl_minutes: i64,
) -> String {
    let at = chrono::Utc::now().timestamp();
    let mut claims = json!({
        "sub": subject, "role": role, "aud": audience, "iss": issuer,
        "iat": at, "exp": at + ttl_minutes * 60, "typ": TYP_ACCESS,
    });
    if let Some(session_id) = session_id {
        claims["sid"] = json!(session_id);
    }
    issue_token(&claims, secret)
}

pub fn issue_service_token(service: &str, secret: &str, audience: &str, issuer: &str) -> String {
    let at = chrono::Utc::now().timestamp();
    issue_token(
        &json!({
            "sub": format!("service:{service}"), "role": "service", "svc": service, "typ": TYP_SERVICE,
            "jti": uuid::Uuid::new_v4().simple().to_string(), "aud": audience, "iss": issuer,
            "iat": at, "exp": at + 5 * 60,
        }),
        secret,
    )
}

/// Boot-time JWT secret check: refuses weak secrets in production, warns elsewhere.
pub fn check_jwt_secret_at_boot(secret: &str, env: &str, service: &str) -> Result<(), String> {
    const WEAK: &[&str] = &[
        "",
        "change-me",
        "change-me-change-me-change-me-change-me",
        "change-me-please-use-a-real-32-byte-secret",
        "change-me-in-production",
        "dev-secret-key-not-for-production",
        "dev-secret",
        "test-secret",
    ];
    let mut problems = Vec::new();
    if secret.is_empty() {
        problems.push("empty".to_string());
    } else {
        if WEAK.contains(&secret) {
            problems.push("known-default".into());
        }
        if secret.len() < 32 {
            problems.push("shorter than 32 bytes".into());
        }
    }
    if problems.is_empty() {
        return Ok(());
    }
    let reason = problems.join(", ");
    if matches!(env.trim().to_lowercase().as_str(), "production" | "prod") {
        return Err(format!(
            "{service}: refusing to start in production with a jwt_secret that is {reason}. Set the service's *_JWT_SECRET env var to a real value."
        ));
    }
    tracing::warn!(
        service,
        env,
        "auth.weak_secret jwt_secret is {reason} — fine for tests, dangerous in production"
    );
    Ok(())
}

/// Pinned-issuer eligibility assertions; no remote key discovery or local self-verification.
pub struct EligibilityVerifier {
    keys: BTreeMap<String, DecodingKey>,
    issuer: String,
    max_age_seconds: i64,
}

impl EligibilityVerifier {
    pub fn new(
        keys: &BTreeMap<String, String>,
        issuer: &str,
        max_age_seconds: i64,
    ) -> Result<Self, String> {
        let mut parsed = BTreeMap::new();
        for (kid, pem) in keys {
            let key = DecodingKey::from_ed_pem(pem.as_bytes())
                .map_err(|_| format!("invalid eligibility public key {kid}"))?;
            parsed.insert(kid.clone(), key);
        }
        Ok(EligibilityVerifier {
            keys: parsed,
            issuer: issuer.into(),
            max_age_seconds,
        })
    }

    pub fn verify(&self, assertion: &str) -> AppResult<EligibilityEvidence> {
        if self.keys.is_empty() {
            return Err(AppError::rule("eligibility_issuer_not_configured", 503));
        }
        let invalid = AppError::rule("eligibility_assertion_invalid", 403);
        let header = jsonwebtoken::decode_header(assertion)
            .map_err(|_| AppError::rule("eligibility_assertion_invalid", 403))?;
        let kid = header.kid.clone().unwrap_or_default();
        let key = self.keys.get(&kid);
        if key.is_none() || header.alg != Algorithm::EdDSA {
            return Err(AppError::rule("eligibility_signature_invalid", 403));
        }
        let mut validation = Validation::new(Algorithm::EdDSA);
        validation.leeway = 0;
        validation.validate_nbf = true;
        validation.set_issuer(&[&self.issuer]);
        validation.set_audience(&["medapp.facilityos.eligibility"]);
        validation.set_required_spec_claims(&["exp", "iat", "nbf", "iss", "aud", "sub"]);
        let claims = jsonwebtoken::decode::<serde_json::Map<String, Value>>(
            assertion,
            key.expect("checked"),
            &validation,
        )
        .map_err(|_| AppError::rule("eligibility_assertion_invalid", 403))?
        .claims;
        let integer = |name: &str| claims.get(name).and_then(Value::as_i64);
        let (Some(exp), Some(iat)) = (integer("exp"), integer("iat")) else {
            return Err(invalid);
        };
        if iat > chrono::Utc::now().timestamp() {
            return Err(invalid);
        }
        if !(0 < exp - iat && exp - iat <= self.max_age_seconds) {
            return Err(AppError::rule("eligibility_lease_invalid", 403));
        }
        let claims_invalid = AppError::rule("eligibility_claims_invalid", 403);
        // `type(sequence) is int`: JSON booleans and floats are not sequences.
        let sequence = match claims.get("sequence") {
            Some(Value::Number(n)) if n.is_i64() || n.is_u64() => n.as_i64().unwrap_or(0),
            None => return Err(invalid),
            _ => return Err(claims_invalid),
        };
        if sequence <= 0 {
            return Err(claims_invalid);
        }
        let status = match claims.get("status") {
            None => return Err(invalid),
            Some(value) => value.as_str().unwrap_or_default().to_string(),
        };
        if !matches!(status.as_str(), "active" | "suspended" | "revoked") {
            return Err(claims_invalid);
        }
        let mut fields = BTreeMap::new();
        for name in [
            "facility_id",
            "role",
            "service",
            "practitioner_id",
            "reference",
        ] {
            match claims.get(name) {
                None => return Err(AppError::rule("eligibility_assertion_invalid", 403)),
                Some(Value::String(text)) if !text.is_empty() && text.chars().count() <= 160 => {
                    fields.insert(name, text.clone());
                }
                Some(_) => return Err(AppError::rule("eligibility_claims_invalid", 403)),
            }
        }
        let actions = match claims.get("actions") {
            None => return Err(AppError::rule("eligibility_assertion_invalid", 403)),
            Some(Value::Array(items))
                if items.len() <= 50 && items.iter().all(Value::is_string) =>
            {
                items
                    .iter()
                    .map(|v| v.as_str().unwrap_or_default().to_string())
                    .collect::<Vec<_>>()
            }
            Some(_) => return Err(AppError::rule("eligibility_claims_invalid", 403)),
        };
        let subject = claims
            .get("sub")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        Ok(EligibilityEvidence {
            subject,
            facility_id: fields.remove("facility_id").unwrap_or_default(),
            role: fields.remove("role").unwrap_or_default(),
            service: fields.remove("service").unwrap_or_default(),
            practitioner_id: fields.remove("practitioner_id").unwrap_or_default(),
            reference: fields.remove("reference").unwrap_or_default(),
            sequence,
            status,
            expires_at: Timestamp::from_unix(exp)
                .ok_or(AppError::rule("eligibility_assertion_invalid", 403))?,
            actions,
            issuer: self.issuer.clone(),
            assertion_hash: sha256_hex(assertion),
            key_id: kid,
        })
    }
}

pub const SIGNING_SCHEME: &str = "institutional_attestation_ed25519_v1";

/// The institution's attestation key, or its fail-closed absence.
pub enum Signer {
    Unavailable,
    Institutional {
        key: Box<SigningKey>,
        key_id: String,
        approval_reference: String,
    },
    /// Deterministic synthetic signer for automated tests only.
    Synthetic,
}

impl Signer {
    pub fn from_file(path: &str, key_id: &str, approval_reference: &str) -> Result<Self, String> {
        if key_id.is_empty() || approval_reference.is_empty() {
            return Err("Signing requires a key ID and institutional approval reference".into());
        }
        let pem = std::fs::read_to_string(path)
            .map_err(|_| "Institutional signing key is unreadable".to_string())?;
        let key = SigningKey::from_pkcs8_pem(&pem)
            .map_err(|_| "Institutional attestation requires an Ed25519 key".to_string())?;
        Ok(Signer::Institutional {
            key: Box::new(key),
            key_id: key_id.into(),
            approval_reference: approval_reference.into(),
        })
    }

    pub fn key_id(&self) -> &str {
        match self {
            Signer::Unavailable => "unconfigured",
            Signer::Institutional { key_id, .. } => key_id,
            Signer::Synthetic => "synthetic-test-key",
        }
    }

    pub fn scheme(&self) -> &str {
        match self {
            Signer::Synthetic => "synthetic_test_attestation",
            _ => SIGNING_SCHEME,
        }
    }

    pub fn approval_reference(&self) -> &str {
        match self {
            Signer::Unavailable => "unconfigured",
            Signer::Institutional {
                approval_reference, ..
            } => approval_reference,
            Signer::Synthetic => "SYNTHETIC_TEST_ONLY",
        }
    }

    /// Base64 Ed25519 signature over the raw payload hash bytes.
    pub fn sign(&self, payload_hash: &str) -> AppResult<String> {
        match self {
            Signer::Unavailable => Err(AppError::rule(
                "approved_signing_authority_unavailable",
                503,
            )),
            Signer::Institutional { key, .. } => {
                let bytes = hex::decode(payload_hash)
                    .map_err(|_| AppError::internal("payload hash is not hex"))?;
                Ok(base64::engine::general_purpose::STANDARD.encode(key.sign(&bytes).to_bytes()))
            }
            Signer::Synthetic => Ok(format!("synthetic:{payload_hash}")),
        }
    }
}

/// Distinct entries, preserving first-seen order (`dict.fromkeys`).
pub fn unique_in_order(values: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    values
        .into_iter()
        .filter(|v| seen.insert(v.clone()))
        .collect()
}

pub fn unix_now() -> i64 {
    now().inner().timestamp()
}
