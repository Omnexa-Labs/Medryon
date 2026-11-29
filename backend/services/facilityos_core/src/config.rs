//! Settings from `FACILITYOS_*` environment variables (and `.env`), with the same
//! names, defaults and tenant-isolation rules as the Python `Settings`.

use std::collections::BTreeMap;
use std::env;

use url::Url;

#[derive(Clone)]
pub struct Settings {
    pub service_name: String,
    pub env: String,
    pub database_url: String,
    /// Operator map: clinical authority id -> its own tenant database URL.
    pub tenant_databases: BTreeMap<String, String>,
    pub jwt_secret: String,
    pub jwt_audience: String,
    pub jwt_issuer: String,
    pub max_tenant_pools: usize,
    pub pool_idle_seconds: u64,
    pub eligibility_public_keys: BTreeMap<String, String>,
    pub eligibility_issuer: String,
    pub eligibility_max_age_seconds: i64,
    pub signing_private_key_file: Option<String>,
    pub signing_key_id: String,
    pub signing_approval_reference: String,
    pub amqp_url: String,
    pub otlp_endpoint: Option<String>,
    pub log_level: String,
    pub medical_intelligence_service_url: String,
    pub medication_identity_timeout_seconds: f64,
    // Rust runtime settings (no Python equivalent).
    pub bind: String,
    pub request_timeout_seconds: u64,
    pub control_pool_size: u32,
    pub tenant_pool_size: u32,
}

impl std::fmt::Debug for Settings {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // Database URLs, secrets and keys are never printed.
        f.debug_struct("Settings")
            .field("service_name", &self.service_name)
            .field("env", &self.env)
            .field(
                "authorities",
                &self.tenant_databases.keys().collect::<Vec<_>>(),
            )
            .field("bind", &self.bind)
            .finish_non_exhaustive()
    }
}

fn var(name: &str) -> Option<String> {
    env::var(format!("FACILITYOS_{name}")).ok()
}

fn json_map(name: &str) -> Result<BTreeMap<String, String>, String> {
    match var(name) {
        None => Ok(BTreeMap::new()),
        Some(raw) if raw.trim().is_empty() => Ok(BTreeMap::new()),
        Some(raw) => serde_json::from_str(&raw)
            .map_err(|_| format!("FACILITYOS_{name} must be a JSON object of strings")),
    }
}

fn number<T: std::str::FromStr>(name: &str, default: T) -> Result<T, String> {
    match var(name) {
        None => Ok(default),
        Some(raw) => raw
            .trim()
            .parse()
            .map_err(|_| format!("FACILITYOS_{name} is not a number")),
    }
}

/// The parts of a database URL that identify a database, with the SQLAlchemy driver
/// suffix (`postgresql+asyncpg`) removed.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct DatabaseIdentity {
    pub host: Option<String>,
    pub port: Option<u16>,
    pub database: String,
}

/// Accept SQLAlchemy-style URLs (`postgresql+asyncpg://`) as well as `postgres://`.
pub fn sqlx_url(url: &str) -> String {
    match url.split_once("://") {
        Some((scheme, rest)) => {
            let base = scheme.split('+').next().unwrap_or(scheme);
            let base = if base == "postgresql" || base == "postgres" {
                "postgres"
            } else {
                base
            };
            format!("{base}://{rest}")
        }
        None => url.to_string(),
    }
}

fn identity(url: &str) -> Result<(DatabaseIdentity, String, String), String> {
    let parsed = Url::parse(&sqlx_url(url)).map_err(|_| "Invalid database URL".to_string())?;
    let scheme = url.split("://").next().unwrap_or_default().to_string();
    Ok((
        DatabaseIdentity {
            host: parsed.host_str().map(str::to_string),
            port: parsed.port(),
            database: parsed.path().trim_start_matches('/').to_string(),
        },
        parsed.username().to_string(),
        scheme,
    ))
}

impl Settings {
    pub fn from_env() -> Result<Self, String> {
        let _ = dotenvy::dotenv();
        let settings = Settings {
            service_name: var("SERVICE_NAME").unwrap_or_else(|| "facilityos_service".into()),
            env: var("ENV")
                .or_else(|| env::var("ENV").ok())
                .unwrap_or_else(|| "development".into()),
            database_url: var("DATABASE_URL").unwrap_or_else(|| {
                "postgresql+asyncpg://medapp:medapp@postgres:5432/medapp_facilityos_control".into()
            }),
            tenant_databases: json_map("TENANT_DATABASES")?,
            jwt_secret: var("JWT_SECRET").unwrap_or_default(),
            jwt_audience: var("JWT_AUDIENCE").unwrap_or_else(|| "medapp.platform".into()),
            jwt_issuer: var("JWT_ISSUER").unwrap_or_else(|| "medapp".into()),
            max_tenant_pools: number("MAX_TENANT_POOLS", 16)?,
            pool_idle_seconds: number("POOL_IDLE_SECONDS", 300)?,
            eligibility_public_keys: json_map("ELIGIBILITY_PUBLIC_KEYS")?,
            eligibility_issuer: var("ELIGIBILITY_ISSUER")
                .unwrap_or_else(|| "medapp.provider-network".into()),
            eligibility_max_age_seconds: number("ELIGIBILITY_MAX_AGE_SECONDS", 86400)?,
            signing_private_key_file: var("SIGNING_PRIVATE_KEY_FILE").filter(|v| !v.is_empty()),
            signing_key_id: var("SIGNING_KEY_ID").unwrap_or_default(),
            signing_approval_reference: var("SIGNING_APPROVAL_REFERENCE").unwrap_or_default(),
            amqp_url: var("AMQP_URL").unwrap_or_else(|| "amqp://guest:guest@rabbitmq/".into()),
            otlp_endpoint: var("OTLP_ENDPOINT").filter(|v| !v.is_empty()),
            log_level: var("LOG_LEVEL").unwrap_or_else(|| "INFO".into()),
            medical_intelligence_service_url: var("MEDICAL_INTELLIGENCE_SERVICE_URL")
                .unwrap_or_default(),
            medication_identity_timeout_seconds: number(
                "MEDICATION_IDENTITY_TIMEOUT_SECONDS",
                5.0,
            )?,
            bind: var("BIND").unwrap_or_else(|| "0.0.0.0:8021".into()),
            request_timeout_seconds: number("REQUEST_TIMEOUT_SECONDS", 30)?,
            control_pool_size: number("CONTROL_POOL_SIZE", 10)?,
            tenant_pool_size: number("TENANT_POOL_SIZE", 5)?,
        };
        settings.validate()?;
        Ok(settings)
    }

    pub fn is_production(&self) -> bool {
        matches!(self.env.to_lowercase().as_str(), "prod" | "production")
    }

    /// The same isolation rules as the Python `Settings.isolate_tenants` validator.
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=100).contains(&self.max_tenant_pools) {
            return Err("FACILITYOS_MAX_TENANT_POOLS must be 1..100".into());
        }
        if self.pool_idle_seconds < 30 {
            return Err("FACILITYOS_POOL_IDLE_SECONDS must be at least 30".into());
        }
        if !(60..=86400).contains(&self.eligibility_max_age_seconds) {
            return Err("FACILITYOS_ELIGIBILITY_MAX_AGE_SECONDS must be 60..86400".into());
        }
        if !(self.medication_identity_timeout_seconds > 0.0
            && self.medication_identity_timeout_seconds <= 15.0)
        {
            return Err("FACILITYOS_MEDICATION_IDENTITY_TIMEOUT_SECONDS must be in (0, 15]".into());
        }
        let mut databases = Vec::new();
        let mut users = Vec::new();
        let mut schemes = Vec::new();
        for url in std::iter::once(&self.database_url).chain(self.tenant_databases.values()) {
            let (database, user, scheme) = identity(url)?;
            databases.push(database);
            users.push(user);
            schemes.push(scheme);
        }
        let mut unique = databases.iter().collect::<Vec<_>>();
        unique.sort();
        unique.dedup();
        if unique.len() != databases.len() {
            return Err("Each clinical authority requires a separate tenant database".into());
        }
        if self.is_production() {
            let reference = self.signing_approval_reference.to_uppercase();
            if ["SYNTHETIC", "DEMO", "TEST"]
                .iter()
                .any(|p| reference.starts_with(p))
            {
                return Err("Synthetic signing approval cannot be used in production".into());
            }
            if self.tenant_databases.is_empty() {
                return Err("No clinical tenants configured".into());
            }
            if schemes
                .iter()
                .any(|s| !matches!(s.as_str(), "postgresql+asyncpg" | "postgresql" | "postgres"))
            {
                return Err("Production FacilityOS requires PostgreSQL".into());
            }
            if self.jwt_audience.is_empty() || self.jwt_issuer.is_empty() {
                return Err("JWT audience and issuer are required".into());
            }
            let mut distinct = users.clone();
            distinct.sort();
            distinct.dedup();
            if users.iter().any(|u| u.is_empty()) || distinct.len() != users.len() {
                return Err(
                    "Control and each clinical tenant require distinct database credentials".into(),
                );
            }
        }
        Ok(())
    }

    /// For tests and tools: a settings object without reading the environment.
    pub fn for_test(
        database_url: &str,
        tenants: BTreeMap<String, String>,
        jwt_secret: &str,
    ) -> Self {
        Settings {
            service_name: "facilityos_service".into(),
            env: "test".into(),
            database_url: database_url.into(),
            tenant_databases: tenants,
            jwt_secret: jwt_secret.into(),
            jwt_audience: "medapp.platform".into(),
            jwt_issuer: "medapp".into(),
            max_tenant_pools: 16,
            pool_idle_seconds: 300,
            eligibility_public_keys: BTreeMap::new(),
            eligibility_issuer: "medapp.provider-network".into(),
            eligibility_max_age_seconds: 86400,
            signing_private_key_file: None,
            signing_key_id: String::new(),
            signing_approval_reference: String::new(),
            amqp_url: "amqp://guest:guest@127.0.0.1/".into(),
            otlp_endpoint: None,
            log_level: "WARN".into(),
            medical_intelligence_service_url: String::new(),
            medication_identity_timeout_seconds: 5.0,
            bind: "127.0.0.1:0".into(),
            request_timeout_seconds: 30,
            control_pool_size: 4,
            tenant_pool_size: 5,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_sqlalchemy_urls() {
        assert_eq!(
            sqlx_url("postgresql+asyncpg://u:p@h:5432/db"),
            "postgres://u:p@h:5432/db"
        );
    }

    #[test]
    fn rejects_shared_tenant_database() {
        let url = "postgresql+asyncpg://u:p@h:5432/db";
        let settings = Settings::for_test(url, [("a".to_string(), url.to_string())].into(), "x");
        assert!(settings.validate().is_err());
    }
}
