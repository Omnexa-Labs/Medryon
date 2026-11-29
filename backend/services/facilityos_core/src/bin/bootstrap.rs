//! `facilityos-bootstrap`: the first facility and administrator of an operator-provisioned
//! authority. No token or credential minting; idempotent for the same administrator.

use clap::Parser;
use facilityos::application::bootstrap::{bootstrap, BootstrapRequest, Bootstrapped};
use facilityos::application::inputs::FacilityInput;
use facilityos::application::validate::{Input, Validator};
use facilityos::config::Settings;
use facilityos::infrastructure::tenants::TenantPools;

#[derive(Parser)]
#[command(about = "Operator bootstrap: first facility and administrator")]
struct Args {
    #[arg(long)]
    authority: String,
    #[arg(long)]
    facility: String,
    #[arg(long)]
    admin_subject: String,
    #[arg(long)]
    admin_name: String,
    #[arg(long)]
    name: String,
    #[arg(long)]
    organization: String,
    #[arg(long)]
    country: String,
    #[arg(long)]
    timezone: String,
    #[arg(long)]
    registration_reference: String,
    #[arg(long)]
    operator: String,
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let args = Args::parse();
    let facility = uuid::Uuid::parse_str(&args.facility)
        .map_err(|_| "--facility must be a UUID")?
        .to_string();
    let admin_subject = uuid::Uuid::parse_str(&args.admin_subject)
        .map_err(|_| "--admin-subject must be a UUID")?
        .to_string();
    let mut config = FacilityInput {
        display_name: args.name,
        organization_name: args.organization,
        country: args.country,
        timezone: args.timezone,
        registration_reference: args.registration_reference,
    };
    let mut validator = Validator::default();
    config.validate(&mut validator);
    if !validator.errors.is_empty() {
        return Err(format!(
            "invalid facility configuration: {:?}",
            validator.errors
        ));
    }
    let settings = Settings::from_env()?;
    if !settings.tenant_databases.contains_key(&args.authority) {
        return Err("Authority must be provisioned in the operator tenant map".into());
    }
    let pools = TenantPools::new(settings.tenant_databases.clone(), 1, 300, 2);
    let lease = pools.lease(&args.authority).map_err(|e| e.to_string())?;
    let request = BootstrapRequest {
        authority: args.authority,
        facility,
        admin_subject,
        admin_name: args.admin_name,
        operator: args.operator,
        config,
    };
    match bootstrap(&lease.pool, &request)
        .await
        .map_err(|e| e.to_string())?
    {
        Bootstrapped::Created => {
            println!("Facility created. The nominated account can sign in and invite staff.")
        }
        Bootstrapped::AlreadyExists => {
            println!("Facility and initial administrator already exist; no access was changed.")
        }
    }
    drop(lease);
    pools.close().await;
    Ok(())
}
