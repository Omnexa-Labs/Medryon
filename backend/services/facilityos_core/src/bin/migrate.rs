//! `facilityos-migrate`: explicit control/tenant schema selection; never guess a database.
//!
//!   facilityos-migrate --store control
//!   facilityos-migrate --store tenant --authority <operator-configured authority>
//!
//! An empty database receives the frozen schema snapshot of the Alembic head and is
//! stamped with that head. A database already at the head is verified and left alone.
//! A database at an older revision is refused: upgrade it with the frozen Alembic chain
//! (the clinical evidence history) first. There is no automatic downgrade.

use clap::{Parser, ValueEnum};
use facilityos::api::{CONTROL_HEAD, TENANT_HEAD};
use facilityos::config::Settings;
use facilityos::infrastructure::tenants::connect_options;
use sqlx::postgres::PgPoolOptions;

const CONTROL_SCHEMA: &str = include_str!("../../schema/control_fos_control_0003.sql");
const TENANT_SCHEMA: &str = include_str!("../../schema/tenant_fos_tenant_0013.sql");

#[derive(Clone, Copy, ValueEnum)]
enum Store {
    Control,
    Tenant,
}

#[derive(Parser)]
#[command(about = "Apply or verify the FacilityOS control/tenant schema head")]
struct Args {
    #[arg(long, value_enum)]
    store: Store,
    /// The clinical authority whose tenant database to migrate (tenant store only).
    #[arg(long)]
    authority: Option<String>,
    /// Only report the current state.
    #[arg(long)]
    check: bool,
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let args = Args::parse();
    let settings = Settings::from_env()?;
    let (url, head, schema) = match args.store {
        Store::Control => (settings.database_url.clone(), CONTROL_HEAD, CONTROL_SCHEMA),
        Store::Tenant => {
            let authority = args
                .authority
                .ok_or("Pass --authority <operator-configured clinical authority>")?;
            let url = settings
                .tenant_databases
                .get(&authority)
                .cloned()
                .ok_or("Pass --authority <operator-configured clinical authority>")?;
            (url, TENANT_HEAD, TENANT_SCHEMA)
        }
    };
    let options = connect_options(&url).map_err(|e| e.to_string())?;
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect_with(options)
        .await
        .map_err(|e| format!("connect: {e}"))?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('facilityos.migrate'))")
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    let versioned: Option<String> =
        sqlx::query_scalar("SELECT to_regclass('public.alembic_version')::text")
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    if versioned.is_some() {
        let current: Option<String> =
            sqlx::query_scalar("SELECT version_num FROM public.alembic_version")
                .fetch_optional(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        return match current.as_deref() {
            Some(found) if found == head => {
                println!("Already at {head}; nothing changed.");
                Ok(())
            }
            other => Err(format!(
                "Database is at {}; upgrade it with the frozen Alembic chain to {head} first",
                other.unwrap_or("no revision")
            )),
        };
    }
    let tables: i64 =
        sqlx::query_scalar("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    if tables > 0 {
        return Err(
            "The database has tables but no Alembic revision; refusing to guess its state".into(),
        );
    }
    if args.check {
        println!("Empty database; {head} would be applied.");
        return Ok(());
    }
    sqlx::raw_sql(schema)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("schema: {e}"))?;
    tx.commit().await.map_err(|e| e.to_string())?;
    println!("Applied {head}.");
    Ok(())
}
