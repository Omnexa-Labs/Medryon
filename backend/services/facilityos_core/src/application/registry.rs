//! Patient registration.

use super::commands::Context;
use super::frontdoor::register;
use super::inputs::PatientInput;
use crate::domain::records::AnyRecord;
use crate::error::AppResult;

pub async fn register_patient(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let input = c.input::<PatientInput>()?;
    let patient = register(c, &input).await?;
    Ok(patient.into())
}
