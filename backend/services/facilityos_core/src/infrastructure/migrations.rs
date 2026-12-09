//! Schema history of the control and tenant stores, owned by the Rust core.
//!
//! The revision identifiers, their order and the `alembic_version` bookkeeping table are
//! those of the preserved Alembic chain (`backend/services/facilityos_service/alembic`),
//! so a database upgraded by either tool is read correctly by the other and by `/readyz`.
//! Each revision is the frozen SQL that Alembic emitted for it (`schema/chain/*.sql`) plus,
//! for the two revisions that carried data forward in Python, the same backfill here.
//!
//! Rules kept from the original chain:
//! - the store is chosen explicitly; a tenant revision never runs on the control store;
//! - an upgrade is all or nothing (one transaction) and there is no automatic downgrade;
//! - a state that cannot be recognised is refused rather than guessed;
//! - no revision grants a privilege or configures a clinical limit.
//!
//! New schema changes are added as the next revision in this file with a new frozen SQL
//! file, and the head snapshot is regenerated; existing revisions are never edited.

use sqlx::postgres::PgConnection;
use sqlx::{Connection, Row};
use uuid::Uuid;

use crate::domain::frontdoor::name_key;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Store {
    Control,
    Tenant,
}

/// Records carried forward by a revision, after its frozen SQL has run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DataStep {
    /// `fos_tenant_0002`: every facility already referenced by a membership or patient
    /// receives an imported facility, a general unit and its existing service codes.
    ImportFacilities,
    /// `fos_tenant_0004`: existing patients receive their name comparison key.
    BackfillNameKeys,
}

pub struct Revision {
    pub id: &'static str,
    pub sql: &'static str,
    pub data: Option<DataStep>,
}

macro_rules! revision {
    ($id:literal) => {
        Revision {
            id: $id,
            sql: include_str!(concat!("../../schema/chain/", $id, ".sql")),
            data: None,
        }
    };
    ($id:literal, $data:ident) => {
        Revision {
            id: $id,
            sql: include_str!(concat!("../../schema/chain/", $id, ".sql")),
            data: Some(DataStep::$data),
        }
    };
}

const CONTROL_CHAIN: &[Revision] = &[
    revision!("fos_control_0001"),
    revision!("fos_control_0002"),
    revision!("fos_control_0003"),
];

const TENANT_CHAIN: &[Revision] = &[
    revision!("fos_tenant_0001"),
    revision!("fos_tenant_0002", ImportFacilities),
    revision!("fos_tenant_0003"),
    revision!("fos_tenant_0004", BackfillNameKeys),
    revision!("fos_tenant_0005"),
    revision!("fos_tenant_0006"),
    revision!("fos_tenant_0007"),
    revision!("fos_tenant_0008"),
    revision!("fos_tenant_0009"),
    revision!("fos_tenant_0010"),
    revision!("fos_tenant_0011"),
    revision!("fos_tenant_0012"),
    revision!("fos_tenant_0013"),
    revision!("fos_tenant_0014"),
];

const CONTROL_SNAPSHOT: &str = include_str!("../../schema/control_fos_control_0003.sql");
const TENANT_SNAPSHOT: &str = include_str!("../../schema/tenant_fos_tenant_0014.sql");

impl Store {
    pub fn chain(self) -> &'static [Revision] {
        match self {
            Store::Control => CONTROL_CHAIN,
            Store::Tenant => TENANT_CHAIN,
        }
    }

    pub fn head(self) -> &'static str {
        self.chain().last().map(|r| r.id).unwrap_or_default()
    }

    /// The whole schema at the head, applied only to an empty database.
    pub fn snapshot(self) -> &'static str {
        match self {
            Store::Control => CONTROL_SNAPSHOT,
            Store::Tenant => TENANT_SNAPSHOT,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// An empty database received (or, with `check`, would receive) the head.
    Fresh { head: &'static str },
    /// Already at the head; nothing changed.
    Current { head: &'static str },
    /// The listed revisions were applied (or, with `check`, are pending).
    Upgraded {
        from: String,
        revisions: Vec<&'static str>,
    },
}

/// Bring one store to its head, or with `check` only report what would happen.
pub async fn migrate(
    conn: &mut PgConnection,
    store: Store,
    check: bool,
) -> Result<Outcome, String> {
    let mut tx = conn.begin().await.map_err(text)?;
    // One migrator at a time per database; released with the transaction.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('facilityos.migrate'))")
        .execute(&mut *tx)
        .await
        .map_err(text)?;
    let versioned: Option<String> =
        sqlx::query_scalar("SELECT to_regclass('public.alembic_version')::text")
            .fetch_one(&mut *tx)
            .await
            .map_err(text)?;
    let head = store.head();
    if versioned.is_none() {
        let tables: i64 =
            sqlx::query_scalar("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
                .fetch_one(&mut *tx)
                .await
                .map_err(text)?;
        if tables > 0 {
            return Err(
                "The database has tables but no schema revision; refusing to guess its state"
                    .into(),
            );
        }
        if !check {
            sqlx::raw_sql(store.snapshot())
                .execute(&mut *tx)
                .await
                .map_err(|e| format!("schema: {e}"))?;
            tx.commit().await.map_err(text)?;
        }
        return Ok(Outcome::Fresh { head });
    }
    let recorded: Vec<String> =
        sqlx::query_scalar("SELECT version_num FROM public.alembic_version")
            .fetch_all(&mut *tx)
            .await
            .map_err(text)?;
    let current = match recorded.as_slice() {
        [one] => one.clone(),
        [] => {
            return Err(
                "The database records no schema revision; refusing to guess its state".into(),
            )
        }
        _ => {
            return Err(
                "The database records more than one schema revision; it needs operator review"
                    .into(),
            )
        }
    };
    let chain = store.chain();
    let position = chain.iter().position(|r| r.id == current).ok_or_else(|| {
        format!(
            "Database is at {current}, which is not a revision of this store known to this \
             release (head {head}); nothing was changed"
        )
    })?;
    let pending = &chain[position + 1..];
    if pending.is_empty() {
        return Ok(Outcome::Current { head });
    }
    let revisions: Vec<&'static str> = pending.iter().map(|r| r.id).collect();
    if check {
        return Ok(Outcome::Upgraded {
            from: current,
            revisions,
        });
    }
    let mut previous = current.clone();
    for revision in pending {
        sqlx::raw_sql(revision.sql)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("{}: {e}; nothing was changed", revision.id))?;
        if let Some(step) = revision.data {
            carry_forward(&mut tx, step)
                .await
                .map_err(|e| format!("{}: {e}; nothing was changed", revision.id))?;
        }
        let moved = sqlx::query(
            "UPDATE public.alembic_version SET version_num = $1 WHERE version_num = $2",
        )
        .bind(revision.id)
        .bind(&previous)
        .execute(&mut *tx)
        .await
        .map_err(text)?;
        if moved.rows_affected() != 1 {
            return Err(format!(
                "{}: the recorded revision changed during the upgrade; nothing was changed",
                revision.id
            ));
        }
        previous = revision.id.to_string();
    }
    tx.commit().await.map_err(text)?;
    Ok(Outcome::Upgraded {
        from: current,
        revisions,
    })
}

async fn carry_forward(conn: &mut PgConnection, step: DataStep) -> Result<(), sqlx::Error> {
    match step {
        DataStep::ImportFacilities => import_facilities(conn).await,
        DataStep::BackfillNameKeys => backfill_name_keys(conn).await,
    }
}

/// Deterministic identifiers of imported rows: `uuid5(NAMESPACE_URL, name)` as the
/// original revision computed them, so both tools produce the same rows.
fn imported(name: &str) -> String {
    Uuid::new_v5(&Uuid::NAMESPACE_URL, name.as_bytes()).to_string()
}

/// Existing authority/membership identities and service codes are preserved. The
/// administration workspace asks the operator to complete the imported details.
async fn import_facilities(conn: &mut PgConnection) -> Result<(), sqlx::Error> {
    let facilities: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT facility_id FROM fos_membership \
         UNION SELECT DISTINCT facility_id FROM fos_patient",
    )
    .fetch_all(&mut *conn)
    .await?;
    for id in facilities {
        sqlx::query(
            "INSERT INTO fos_facility (display_name, organization_name, country, timezone, \
             registration_reference, id, version, facility_id) \
             VALUES ('Imported facility', 'Needs configuration', 'ZZ', 'UTC', \
             'Needs operator review', $1, 1, $1)",
        )
        .bind(&id)
        .execute(&mut *conn)
        .await?;
        let unit = imported(&format!("facilityos/import/unit/{id}"));
        sqlx::query(
            "INSERT INTO fos_unit (code, display_name, active, id, version, facility_id) \
             VALUES ('general', 'General unit', TRUE, $1, 1, $2)",
        )
        .bind(&unit)
        .bind(&id)
        .execute(&mut *conn)
        .await?;
        let codes: Vec<String> = sqlx::query_scalar(
            "SELECT service FROM fos_membership WHERE facility_id = $1 \
             UNION SELECT service FROM fos_visit WHERE facility_id = $1",
        )
        .bind(&id)
        .fetch_all(&mut *conn)
        .await?;
        for code in codes {
            sqlx::query(
                "INSERT INTO fos_service (code, display_name, unit_id, active, id, version, \
                 facility_id) VALUES ($1, $1, $2, TRUE, $3, 1, $4)",
            )
            .bind(&code)
            .bind(&unit)
            .bind(imported(&format!("facilityos/import/service/{id}/{code}")))
            .bind(&id)
            .execute(&mut *conn)
            .await?;
        }
    }
    Ok(())
}

/// Existing patients become searchable and comparable; no duplicate is decided here.
async fn backfill_name_keys(conn: &mut PgConnection) -> Result<(), sqlx::Error> {
    let patients = sqlx::query("SELECT id, display_name FROM fos_patient")
        .fetch_all(&mut *conn)
        .await?;
    for row in patients {
        let (id, display_name): (String, String) = (row.try_get(0)?, row.try_get(1)?);
        sqlx::query("UPDATE fos_patient SET name_key = $1 WHERE id = $2")
            .bind(name_key(&display_name))
            .bind(&id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

fn text(error: sqlx::Error) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{CONTROL_HEAD, TENANT_HEAD};

    #[test]
    fn chains_end_at_the_heads_the_api_requires() {
        assert_eq!(Store::Control.head(), CONTROL_HEAD);
        assert_eq!(Store::Tenant.head(), TENANT_HEAD);
    }

    #[test]
    fn revisions_are_consecutive_and_never_cross_stores() {
        for (store, prefix) in [
            (Store::Control, "fos_control_"),
            (Store::Tenant, "fos_tenant_"),
        ] {
            for (index, revision) in store.chain().iter().enumerate() {
                assert_eq!(revision.id, format!("{prefix}{:04}", index + 1));
                assert!(revision.sql.contains(revision.id), "{} header", revision.id);
                assert!(!revision.sql.contains("alembic_version"));
                assert!(
                    !revision
                        .sql
                        .lines()
                        .any(|line| line.trim_start().to_uppercase().starts_with("GRANT ")),
                    "{} grants a database privilege",
                    revision.id
                );
            }
        }
    }

    #[test]
    fn imported_identifiers_match_the_original_revision() {
        // Values produced by the Python revision (uuid5(NAMESPACE_URL, ...)).
        assert_eq!(
            imported("facilityos/import/unit/aaaaaaaa-0000-4000-8000-000000000001"),
            "05e8fe97-7228-5f43-81d3-002a3b90cd73"
        );
        assert_eq!(
            imported("facilityos/import/service/aaaaaaaa-0000-4000-8000-000000000001/dental"),
            "f60eb845-1a72-5586-a69a-4a1c9be1931f"
        );
    }
}
