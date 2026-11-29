//! Initial local records for an operator-provisioned tenant, and the operator bootstrap
//! of the first facility and administrator (no token or credential minting).

use sqlx::postgres::PgPool;

use crate::application::inputs::FacilityInput;
use crate::canonical::digest;
use crate::domain::administration::{Facility, Service, Unit};
use crate::domain::policies::Actor;
use crate::domain::records::*;
use crate::error::{AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::time::now;

pub async fn initial_configuration(
    uow: &mut Uow,
    facility_id: &str,
    config: &FacilityInput,
) -> AppResult<Facility> {
    let facility = Facility {
        id: facility_id.into(),
        facility_id: facility_id.into(),
        display_name: config.display_name.clone(),
        organization_name: config.organization_name.clone(),
        country: config.country.clone(),
        timezone: config.timezone.clone(),
        registration_reference: config.registration_reference.clone(),
        ..Default::default()
    };
    uow.insert(&facility).await?;
    let unit = Unit {
        facility_id: facility_id.into(),
        code: "general".into(),
        display_name: "General unit".into(),
        ..Default::default()
    };
    uow.insert(&unit).await?;
    let service = Service {
        facility_id: facility_id.into(),
        code: "outpatient".into(),
        display_name: "Outpatient".into(),
        unit_id: unit.id.clone(),
        ..Default::default()
    };
    uow.insert(&service).await?;
    Ok(facility)
}

pub enum Bootstrapped {
    Created,
    AlreadyExists,
}

pub struct BootstrapRequest {
    pub authority: String,
    pub facility: String,
    pub admin_subject: String,
    pub admin_name: String,
    pub operator: String,
    pub config: FacilityInput,
}

/// Idempotent for the same existing active administrator; never resets a facility's access.
pub async fn bootstrap(pool: &PgPool, request: &BootstrapRequest) -> AppResult<Bootstrapped> {
    let mut uow = Uow::begin(pool, None).await?;
    let authority: Option<(i32, bool)> =
        sqlx::query_as("SELECT epoch, active FROM fos_authority WHERE id = $1 FOR UPDATE")
            .bind(&request.authority)
            .fetch_optional(uow.conn())
            .await?;
    let (epoch, active) = match authority {
        Some(row) => row,
        None => {
            sqlx::query("INSERT INTO fos_authority (id, epoch, active) VALUES ($1, 1, TRUE)")
                .bind(&request.authority)
                .execute(uow.conn())
                .await?;
            (1, true)
        }
    };
    if !active {
        return Err(AppError::internal("Authority is inactive"));
    }
    let existing: Option<Facility> = uow.try_get(&request.facility).await?;
    if existing.is_some() {
        let members = uow
            .exists::<Membership>(&[
                ("facility_id", request.facility.to_sql()),
                ("subject", request.admin_subject.to_sql()),
                ("role", "administrator".to_sql()),
                ("active", true.to_sql()),
            ])
            .await?;
        if !members {
            return Err(AppError::internal(
                "Existing facility requires its administration workflow",
            ));
        }
        uow.commit().await?;
        return Ok(Bootstrapped::AlreadyExists);
    }
    let facility = initial_configuration(&mut uow, &request.facility, &request.config).await?;
    let member = Membership {
        facility_id: request.facility.clone(),
        subject: request.admin_subject.clone(),
        display_name: request.admin_name.clone(),
        role: "administrator".into(),
        service: "outpatient".into(),
        on_duty: false,
        credential_status: "not_applicable".into(),
        ..Default::default()
    };
    uow.insert(&member).await?;
    let actor = Actor::new(
        &format!("operator:{}", request.operator),
        &member.id,
        &request.facility,
        &request.authority,
        epoch,
    );
    let config =
        serde_json::to_value(&request.config).map_err(|e| AppError::internal(e.to_string()))?;
    uow.commit_effect(
        &actor,
        "facility.bootstrap",
        &request.facility,
        &digest(&config),
        &AnyRecord::of(&facility),
        now(),
    )
    .await?;
    uow.commit().await?;
    Ok(Bootstrapped::Created)
}
