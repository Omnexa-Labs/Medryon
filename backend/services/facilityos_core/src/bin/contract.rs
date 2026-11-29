//! `facilityos-contract`: check or regenerate the published contract artefacts.
//!
//!   facilityos-contract --root <repository root> --check
//!   facilityos-contract --root <repository root>
//!
//! Replaces `scripts/export_openapi.py` and `scripts/generate_types.py`. It needs no
//! database and no network; type generation uses the locked `openapi-typescript` of
//! `packages/clients/typescript` (run `make install-frontend` first).

use std::path::{Path, PathBuf};
use std::process::Command;

use clap::Parser;
use facilityos::contract::{canonical, differences, documented, merged};
use serde_json::Value;

#[derive(Parser)]
#[command(about = "Check or regenerate the FacilityOS OpenAPI document and TypeScript types")]
struct Args {
    /// The repository root (the directory that contains `packages/`).
    #[arg(long, default_value = ".")]
    root: PathBuf,
    /// Only verify; change nothing and fail on any difference.
    #[arg(long)]
    check: bool,
}

fn read_json(path: &Path) -> Result<(String, Value), String> {
    let text = std::fs::read_to_string(path)
        .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    let value = serde_json::from_str(&text)
        .map_err(|e| format!("{} is not valid JSON: {e}", path.display()))?;
    Ok((text, value))
}

/// Keep one canonical form of a contract document; returns its parsed value.
fn canonical_file(path: &Path, check: bool) -> Result<Value, String> {
    let (text, value) = read_json(path)?;
    let expected = canonical(&value);
    if text != expected {
        if check {
            return Err(format!(
                "{} is not in canonical form; run make contracts",
                path.display()
            ));
        }
        std::fs::write(path, expected).map_err(|e| e.to_string())?;
        println!("Rewrote {} in canonical form.", path.display());
    }
    Ok(value)
}

fn generate_types(root: &Path, document: &Value, merged_input: bool) -> Result<String, String> {
    let package = root.join("packages/clients/typescript");
    let binary = package.join("node_modules/.bin/openapi-typescript");
    if !binary.exists() {
        return Err(
            "Install this project's frontend dependencies first: make install-frontend".into(),
        );
    }
    let scratch = std::env::temp_dir().join(format!(
        "facilityos-contract-{}-{}",
        std::process::id(),
        uuid::Uuid::new_v4().simple()
    ));
    std::fs::create_dir(&scratch).map_err(|e| e.to_string())?;
    let result = (|| {
        // Without extensions the generator reads the committed document itself.
        let input = if merged_input {
            let input = scratch.join("facilityos_service.json");
            std::fs::write(&input, canonical(document)).map_err(|e| e.to_string())?;
            input
        } else {
            root.join("packages/openapi/facilityos_service.json")
        };
        let output = scratch.join("facilityos_service.ts");
        let status = Command::new(&binary)
            .arg(&input)
            .arg("-o")
            .arg(&output)
            .args(["--export-type", "--alphabetize"])
            .current_dir(root)
            .stdout(std::process::Stdio::null())
            .status()
            .map_err(|e| format!("cannot run openapi-typescript: {e}"))?;
        if !status.success() {
            return Err(format!("openapi-typescript failed: {status}"));
        }
        std::fs::read_to_string(&output).map_err(|e| e.to_string())
    })();
    let _ = std::fs::remove_dir_all(&scratch);
    result
}

fn main() -> Result<(), String> {
    let args = Args::parse();
    let root = args
        .root
        .canonicalize()
        .map_err(|e| format!("--root {}: {e}", args.root.display()))?;
    let openapi = root.join("packages/openapi");
    let baseline = canonical_file(&openapi.join("facilityos_service.json"), args.check)?;
    let extension_path = openapi.join("facilityos_core_extensions.json");
    let extensions = extension_path
        .exists()
        .then(|| canonical_file(&extension_path, args.check))
        .transpose()?;
    let document = merged(&baseline, extensions.as_ref())?;

    let problems = differences(&document, &facilityos::api::inventory());
    if !problems.is_empty() {
        return Err(format!(
            "The contract and the Rust route inventory differ:\n  {}",
            problems.join("\n  ")
        ));
    }
    println!(
        "FacilityOS OpenAPI is current: {} operations, all routed by the Rust core.",
        documented(&document).len()
    );

    let types = generate_types(&root, &document, extensions.is_some())?;
    let output = root.join("packages/clients/typescript/src/facilityos_service.ts");
    let current = std::fs::read_to_string(&output).unwrap_or_default();
    if current == types {
        println!("FacilityOS TypeScript types are current.");
    } else if args.check {
        return Err("FacilityOS TypeScript types differ; run make contracts".into());
    } else {
        std::fs::write(&output, types).map_err(|e| e.to_string())?;
        println!("Wrote FacilityOS TypeScript types.");
    }
    Ok(())
}
