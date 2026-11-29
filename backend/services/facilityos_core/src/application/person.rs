//! Records decided to describe one person. Evidence stays on its own record; views combine.

use std::collections::BTreeSet;

use crate::domain::records::{Patient, ToSql};
use crate::error::{require, AppResult};
use crate::infrastructure::db::Uow;

pub const MAX_PERSON_RECORDS: usize = 10;

/// The given records with every record merged into or with them, in lock order.
pub async fn person_ids(uow: &mut Uow, patient_ids: &[String]) -> AppResult<Vec<String>> {
    let mut seen = BTreeSet::new();
    let mut frontier: Vec<String> = patient_ids.to_vec();
    while let Some(id) = frontier.pop() {
        if !seen.insert(id.clone()) {
            continue;
        }
        require(
            seen.len() <= MAX_PERSON_RECORDS,
            "identity_group_too_large",
            409,
        )?;
        let patient: Patient = uow.get(&id).await?;
        if let Some(duplicate_of) = patient.duplicate_of {
            frontier.push(duplicate_of);
        }
        let merged: Vec<Patient> = uow.find(&[("duplicate_of", id.to_sql())]).await?;
        frontier.extend(merged.into_iter().map(|p| p.id));
    }
    Ok(seen.into_iter().collect())
}
