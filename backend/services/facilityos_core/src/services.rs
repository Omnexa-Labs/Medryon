//! Composition root: the only place that chooses implementations.

use std::sync::Arc;
use std::time::Duration;

use sqlx::postgres::{PgPool, PgPoolOptions};

use crate::config::Settings;
use crate::domain::policies::Actor;
use crate::error::AppResult;
use crate::infrastructure::control::{Contexts, LinkAttempts};
use crate::infrastructure::db::Uow;
use crate::infrastructure::medication_knowledge::MedicationKnowledge;
use crate::infrastructure::security::{
    EligibilityVerifier, HostedTestProfile, Signer, TokenVerifier,
};
use crate::infrastructure::tenants::{connect_options, TenantLease, TenantPools};

pub struct Services {
    pub settings: Settings,
    pub control: PgPool,
    pub tenants: Arc<TenantPools>,
    pub contexts: Contexts,
    pub link_attempts: LinkAttempts,
    pub tokens: TokenVerifier,
    pub eligibility: EligibilityVerifier,
    pub signer: Signer,
    pub knowledge: Option<MedicationKnowledge>,
}

impl Services {
    pub fn new(settings: Settings) -> Result<Arc<Self>, String> {
        let signer = match &settings.signing_private_key_file {
            Some(path) => Signer::from_file(
                path,
                &settings.signing_key_id,
                &settings.signing_approval_reference,
            )?,
            None => Signer::Unavailable,
        };
        Self::with_signer(settings, signer)
    }

    pub fn with_signer(settings: Settings, signer: Signer) -> Result<Arc<Self>, String> {
        let control = PgPoolOptions::new()
            .max_connections(settings.control_pool_size.max(1))
            .acquire_timeout(Duration::from_secs(10))
            .test_before_acquire(true)
            .connect_lazy_with(
                connect_options(&settings.database_url)
                    .map_err(|_| "invalid control database url")?,
            );
        let tenants = TenantPools::new(
            settings.tenant_databases.clone(),
            settings.max_tenant_pools,
            settings.pool_idle_seconds,
            settings.tenant_pool_size,
        );
        let knowledge = (!settings.medical_intelligence_service_url.is_empty()).then(|| {
            MedicationKnowledge::new(
                &settings.medical_intelligence_service_url,
                &settings.jwt_secret,
                &settings.jwt_audience,
                &settings.jwt_issuer,
                settings.medication_identity_timeout_seconds,
            )
        });
        Ok(Arc::new(Services {
            contexts: Contexts {
                control: control.clone(),
                tenants: Arc::clone(&tenants),
            },
            link_attempts: LinkAttempts {
                control: control.clone(),
            },
            tokens: TokenVerifier::new(
                &settings.jwt_secret,
                &settings.jwt_audience,
                &settings.jwt_issuer,
                HostedTestProfile::from_env()?,
            ),
            eligibility: EligibilityVerifier::new(
                &settings.eligibility_public_keys,
                &settings.eligibility_issuer,
                settings.eligibility_max_age_seconds,
            )?,
            control,
            tenants,
            signer,
            knowledge,
            settings,
        }))
    }

    pub fn authorities(&self) -> Vec<String> {
        self.tenants.authorities()
    }

    pub async fn close(&self) {
        self.control.close().await;
        self.tenants.close().await;
    }
}

/// One request's facility workspace: the resolved actor and its tenant pool lease.
pub struct Workspace {
    pub services: Arc<Services>,
    pub actor: Actor,
    pub lease: TenantLease,
    /// The calling account for erasure fence checks (`None` for system work).
    pub subject: Option<String>,
}

impl Workspace {
    pub fn new(services: Arc<Services>, actor: Actor) -> AppResult<Self> {
        let lease = services.tenants.lease(&actor.authority_id)?;
        let subject = Some(actor.subject.clone());
        Ok(Workspace {
            services,
            actor,
            lease,
            subject,
        })
    }

    pub fn pool(&self) -> &PgPool {
        &self.lease.pool
    }

    pub async fn begin(&self) -> AppResult<Uow> {
        Uow::begin(&self.lease.pool, self.subject.as_deref()).await
    }
}
