//! `facilityos-seed-demo`: operator-only synthetic fixture for an isolated demo stack.
//!
//!   facilityos-seed-demo --key-file <new key path> --web-env <new env file path>
//!
//! Restricted to development/test settings and `fos_demo_*` databases; see
//! `facilityos::seed_demo`. It mints synthetic demo tokens only into the private
//! environment file and prints none of them.

use clap::Parser;
use facilityos::config::Settings;

#[derive(Parser)]
#[command(about = "Seed the synthetic demonstration clinic (development/test only)")]
struct Args {
    /// Where to create the synthetic attestation key (must not exist).
    #[arg(long)]
    key_file: String,
    /// Where to create the web workspace's private demo environment file (must not exist).
    #[arg(long)]
    web_env: String,
}

#[tokio::main]
async fn main() -> Result<(), String> {
    let args = Args::parse();
    facilityos::seed_demo::seed(Settings::from_env()?, &args.key_file, &args.web_env).await
}
