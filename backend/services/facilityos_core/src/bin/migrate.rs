//! `facilityos-migrate`: explicit control/tenant schema selection; never guess a database.
//!
//!   facilityos-migrate --store control
//!   facilityos-migrate --store tenant --authority <operator-configured authority>
//!   facilityos-migrate --store tenant --authority <authority> --check
//!
//! An empty database receives the frozen schema snapshot of the head and is stamped with
//! it. A database already at the head is left alone. A database at an older revision of
//! the same store is upgraded revision by revision in one transaction (the history that
//! the Alembic chain recorded, now applied by the Rust core; see
//! `infrastructure::migrations`). Any other state is refused. There is no downgrade.

use clap::{Parser, ValueEnum};
use facilityos::config::Settings;
use facilityos::infrastructure::migrations::{self, Outcome};
use facilityos::infrastructure::tenants::connect_options;
use sqlx::ConnectOptions;

#[derive(Clone, Copy, ValueEnum)]
enum Store {
    Control,
    Tenant,
}

#[derive(Parser)]
#[command(about = "Apply, upgrade or verify the FacilityOS control/tenant schema")]
struct Args {
    #[arg(long, value_enum)]
    store: Store,
    /// The clinical authority whose tenant database to migrate (tenant store only).
    #[arg(long)]
    authority: Option<String>,
    /// Only report the current state and what would be applied.
    #[arg(long)]
    check: bool,
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let args = Args::parse();
    let settings = Settings::from_env()?;
    let (url, store) = match args.store {
        Store::Control => (settings.database_url.clone(), migrations::Store::Control),
        Store::Tenant => {
            let authority = args
                .authority
                .ok_or("Pass --authority <operator-configured clinical authority>")?;
            let url = settings
                .tenant_databases
                .get(&authority)
                .cloned()
                .ok_or("Pass --authority <operator-configured clinical authority>")?;
            (url, migrations::Store::Tenant)
        }
    };
    let mut conn = connect_options(&url)
        .map_err(|e| e.to_string())?
        .connect()
        .await
        .map_err(|e| format!("connect: {e}"))?;
    match migrations::migrate(&mut conn, store, args.check).await? {
        Outcome::Fresh { head } if args.check => {
            println!("Empty database; {head} would be applied.")
        }
        Outcome::Fresh { head } => println!("Applied {head}."),
        Outcome::Current { head } => println!("Already at {head}; nothing changed."),
        Outcome::Upgraded { from, revisions } if args.check => println!(
            "At {from}; {} pending: {}. Nothing changed.",
            revisions.len(),
            revisions.join(", ")
        ),
        Outcome::Upgraded { from, revisions } => println!(
            "Upgraded from {from} to {}: applied {}.",
            revisions.last().copied().unwrap_or_default(),
            revisions.join(", ")
        ),
    }
    Ok(())
}
