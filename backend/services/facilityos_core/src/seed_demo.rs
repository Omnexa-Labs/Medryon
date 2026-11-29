//! Operator-only synthetic fixture (the Rust port of the Python `app.cli.seed_demo`).
//!
//! No HTTP endpoint can mint demo identities. The fixture is restricted to
//! development/test settings and to explicitly named `fos_demo_*` databases, refuses an
//! authority that already exists and never overwrites a key or environment file.
//! Records are created through the ordinary command boundary, so every seeded record has
//! the same authorization, receipt, audit and outbox evidence as one made by a workspace.
//!
//! The synthetic tokens and eligibility dates are fixtures. They do not establish
//! independent workforce authentication or professional eligibility.

use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use ed25519_dalek::pkcs8::spki::der::pem::LineEnding;
use ed25519_dalek::pkcs8::EncodePrivateKey;
use ed25519_dalek::SigningKey;
use rand::RngCore;
use serde_json::{json, Map, Value};
use uuid::Uuid;

use crate::application::bootstrap::initial_configuration;
use crate::application::commands::{run, Command};
use crate::application::inputs::*;
use crate::application::validate::{parse_body, Input};
use crate::config::{sqlx_url, Settings};
use crate::domain::administration::{Service, Unit};
use crate::domain::policies::{role_actions, Actor};
use crate::domain::records::{Membership, ToSql};
use crate::infrastructure::db::Uow;
use crate::infrastructure::security::issue_access_token;
use crate::infrastructure::timers::escalate_overdue;
use crate::services::{Services, Workspace};
use crate::time::now;

pub const AUTHORITY: &str = "synthetic-demo-clinic";
pub const SIGNING_KEY_ID: &str = "synthetic-demo-key";
pub const SIGNING_APPROVAL: &str = "SYNTHETIC-TRAINING-ONLY-NO-CLINICAL-APPROVAL";
pub const NAMES: &[&str] = &[
    "registrar",
    "nurse",
    "clinician",
    "cover",
    "administrator",
    "credential_reviewer",
    "lab_technician",
];

/// Stable identifiers, equal to those of the Python fixture.
pub fn stable(name: &str) -> String {
    Uuid::new_v5(
        &Uuid::NAMESPACE_URL,
        format!("medapp/facilityos/synthetic-demo/{name}").as_bytes(),
    )
    .to_string()
}

fn database_name(url: &str) -> String {
    url::Url::parse(&sqlx_url(url))
        .map(|u| u.path().trim_start_matches('/').to_string())
        .unwrap_or_default()
}

fn absolute(path: &str) -> Result<PathBuf, String> {
    std::path::absolute(path).map_err(|e| format!("invalid path {path}: {e}"))
}

/// Created exclusively and private to the operator (0600); never overwritten.
fn write_private(path: &Path, content: &[u8]) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| format!("cannot create {}: {e}", path.display()))?;
    file.write_all(content)
        .map_err(|e| format!("cannot write {}: {e}", path.display()))
}

struct Seeder {
    services: Arc<Services>,
    actors: BTreeMap<&'static str, Actor>,
}

impl Seeder {
    async fn run(&self, role: &str, command: Command) -> Result<Value, String> {
        let action = command.action;
        let ws = Workspace::new(Arc::clone(&self.services), self.actors[role].clone())
            .map_err(|e| format!("{action}: {e}"))?;
        let mut receipt = run(&ws, command)
            .await
            .map_err(|e| format!("{action}: {e}"))?;
        Ok(receipt["resource"].take())
    }

    /// The same idempotency keys as the Python fixture: action plus target, MRN or patient.
    fn key(action: &str, payload: &Value, target: Option<&str>) -> String {
        let subject = target
            .or_else(|| payload.get("mrn").and_then(Value::as_str))
            .or_else(|| payload.get("patient_id").and_then(Value::as_str))
            .unwrap_or_default();
        format!("seed-{action}-{subject}")
    }

    async fn command<T: Input>(
        &self,
        role: &str,
        action: &'static str,
        payload: Value,
        target: Option<(&str, i32)>,
    ) -> Result<Value, String> {
        let key = Self::key(action, &payload, target.map(|t| t.0));
        self.keyed::<T>(role, action, key, payload, target).await
    }

    async fn keyed<T: Input>(
        &self,
        role: &str,
        action: &'static str,
        key: String,
        payload: Value,
        target: Option<(&str, i32)>,
    ) -> Result<Value, String> {
        let bytes = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
        let (input, dump) = parse_body::<T>(&bytes).map_err(|e| format!("{action}: {e}"))?;
        let mut command = Command::new(action, key).with_input(input, dump);
        if let Some((id, version)) = target {
            command = command.targeting(id, Some(version));
        }
        self.run(role, command).await
    }
}

fn id(resource: &Value) -> Result<String, String> {
    resource["id"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| "a seeded command returned no resource".to_string())
}

/// Create the synthetic clinic, its seven members and their training records; write the
/// attestation key to `key_file` and the web workspace's demo tokens to `web_env`.
pub async fn seed(mut settings: Settings, key_file: &str, web_env: &str) -> Result<(), String> {
    if !matches!(settings.env.to_lowercase().as_str(), "development" | "test") {
        return Err("Synthetic seed is restricted to development/test".into());
    }
    let tenant_url = settings
        .tenant_databases
        .get(AUTHORITY)
        .cloned()
        .ok_or_else(|| format!("Configure the {AUTHORITY} tenant database"))?;
    if [&settings.database_url, &tenant_url]
        .iter()
        .any(|url| !database_name(url).contains("fos_demo_"))
    {
        return Err("Seed requires explicitly named fos_demo_* databases".into());
    }
    if settings.jwt_secret.is_empty() {
        return Err("Configure a development-only signing secret".into());
    }
    let key_path = absolute(key_file)?;
    let env_path = absolute(web_env)?;
    if key_path.exists() {
        return Err("Refusing to overwrite an existing signing key".into());
    }
    if env_path.exists() {
        return Err("Refusing to overwrite a web environment file".into());
    }
    if let Some(parent) = key_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut secret = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut secret);
    let pem = SigningKey::from_bytes(&secret)
        .to_pkcs8_pem(LineEnding::LF)
        .map_err(|e| format!("cannot encode the synthetic key: {e}"))?;
    secret.fill(0);
    write_private(&key_path, pem.as_bytes())?;

    settings.signing_private_key_file = Some(key_path.to_string_lossy().into_owned());
    settings.signing_key_id = SIGNING_KEY_ID.into();
    settings.signing_approval_reference = SIGNING_APPROVAL.into();
    let services = Services::new(settings)?;
    let result = records(&services, &env_path).await;
    services.close().await;
    result?;
    println!(
        "Synthetic records created. Web credentials saved to the private env file; no tokens printed."
    );
    println!(
        "Set FACILITYOS_SIGNING_PRIVATE_KEY_FILE to the generated key file, FACILITYOS_SIGNING_KEY_ID={SIGNING_KEY_ID},"
    );
    println!(
        "and FACILITYOS_SIGNING_APPROVAL_REFERENCE={SIGNING_APPROVAL} for the isolated demo API."
    );
    Ok(())
}

async fn records(services: &Arc<Services>, env_path: &Path) -> Result<(), String> {
    let settings = &services.settings;
    let facility = stable("facility");
    let lease = services.tenants.lease(AUTHORITY).map_err(text)?;
    let mut members: BTreeMap<&'static str, Membership> = BTreeMap::new();
    let mut actors = BTreeMap::new();
    let mut tokens = Map::new();
    {
        let mut uow = Uow::begin(&lease.pool, None).await.map_err(text)?;
        let exists: Option<i32> =
            sqlx::query_scalar("SELECT epoch FROM fos_authority WHERE id = $1")
                .bind(AUTHORITY)
                .fetch_optional(uow.conn())
                .await
                .map_err(|e| e.to_string())?;
        if exists.is_some() {
            return Err("Demo authority already exists; use a fresh demo database instead of deleting clinical evidence".into());
        }
        sqlx::query("INSERT INTO fos_authority (id, epoch, active) VALUES ($1, 1, TRUE)")
            .bind(AUTHORITY)
            .execute(uow.conn())
            .await
            .map_err(|e| e.to_string())?;
        let config = FacilityInput {
            display_name: "Demo Outpatient Clinic".into(),
            organization_name: "Synthetic demonstration".into(),
            country: "GH".into(),
            timezone: "Africa/Accra".into(),
            registration_reference: "SYNTHETIC".into(),
        };
        initial_configuration(&mut uow, &facility, &config)
            .await
            .map_err(text)?;
        let units: Vec<Unit> = uow
            .find(&[("facility_id", facility.to_sql())])
            .await
            .map_err(text)?;
        let unit = units.first().ok_or("the initial unit is missing")?;
        uow.insert(&Service {
            facility_id: facility.clone(),
            code: "laboratory".into(),
            display_name: "Laboratory".into(),
            unit_id: unit.id.clone(),
            ..Default::default()
        })
        .await
        .map_err(text)?;
        for name in NAMES {
            let role = if *name == "cover" { "clinician" } else { name };
            let mut privileges: Vec<String> =
                role_actions(role).iter().map(|a| a.to_string()).collect();
            privileges.sort();
            let member = Membership {
                id: stable(&format!("{name}/membership")),
                facility_id: facility.clone(),
                subject: stable(&format!("{name}/account")),
                display_name: format!("Demo {}", name.replace('_', " ")),
                role: role.into(),
                service: if role == "lab_technician" {
                    "laboratory"
                } else {
                    "outpatient"
                }
                .into(),
                practitioner_id: Some(stable(&format!("{name}/practitioner"))),
                // A fixture value, not a licence: eligibility is not established here.
                credential_reference: Some("SYNTHETIC-NOT-A-LICENSE".into()),
                credential_version: Some("demo-v1".into()),
                eligible_until: Some(now().plus_minutes(8 * 60)),
                privileges,
                ..Default::default()
            };
            uow.insert(&member).await.map_err(text)?;
            actors.insert(
                *name,
                Actor::new(&member.subject, &member.id, &facility, AUTHORITY, 1),
            );
            let token = issue_access_token(
                &member.subject,
                "patient",
                &settings.jwt_secret,
                &settings.jwt_audience,
                &settings.jwt_issuer,
                Some(&format!("synthetic-demo-{name}")),
                120,
            );
            let expires_at = now().plus_minutes(120).inner().timestamp_millis();
            tokens.insert(
                name.to_string(),
                json!({"access_token": token, "expires_at": expires_at}),
            );
            members.insert(*name, member);
        }
        uow.commit().await.map_err(text)?;
    }
    {
        let mut tx = services.control.begin().await.map_err(|e| e.to_string())?;
        for name in NAMES {
            let member = &members[name];
            sqlx::query(
                "INSERT INTO fos_context_grant (id, subject, authority_id, epoch, facility_id, \
                 membership_id, label, active) VALUES ($1, $2, $3, 1, $4, $5, $6, TRUE)",
            )
            .bind(stable(&format!("{name}/grant")))
            .bind(&member.subject)
            .bind(AUTHORITY)
            .bind(&facility)
            .bind(&member.id)
            .bind("Demo Outpatient Clinic")
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }
        tx.commit().await.map_err(|e| e.to_string())?;
    }
    let seeder = Seeder {
        services: Arc::clone(services),
        actors,
    };
    let phone = json!([{"system": "phone", "value": "0200000001"}]);
    let patient = id(&seeder
        .command::<PatientInput>(
            "registrar",
            "patient.register",
            json!({"mrn": "DEMO-0001", "display_name": "Ama Demo", "date_of_birth": "1990-01-01",
                   "sex": "female", "identifiers": phone}),
            None,
        )
        .await?)?;
    let visit = id(&seeder
        .command::<VisitInput>(
            "registrar",
            "visit.create",
            json!({"patient_id": patient, "service": "outpatient",
                   "reason": "Synthetic training record."}),
            None,
        )
        .await?)?;
    seeder
        .command::<ReceiverInput>(
            "registrar",
            "visit.assign",
            json!({"receiver_id": members["clinician"].id}),
            Some((&visit, 1)),
        )
        .await?;
    let encounter = id(&seeder
        .run(
            "clinician",
            Command::new(
                "encounter.start",
                Seeder::key("encounter.start", &json!({}), Some(&visit)),
            )
            .targeting(visit.clone(), Some(2)),
        )
        .await?)?;
    seeder
        .command::<NoteInput>(
            "clinician",
            "note.edit",
            json!({"content": "Synthetic training record."}),
            Some((&encounter, 1)),
        )
        .await?;
    for (concept, value, unit) in [("temperature", "36.8", "Cel"), ("heart_rate", "72", "/min")] {
        seeder
            .keyed::<ObservationInput>(
                "nurse",
                "observation.record",
                format!("seed-{concept}"),
                json!({"concept": concept, "value": value, "unit": unit, "effective_at": now()}),
                Some((&visit, 2)),
            )
            .await?;
    }
    // Waiting arrivals for the queue: one untriaged, one already assessed.
    let triage = |acuity: &str| {
        json!({
            "chief_complaint": "Synthetic complaint for training only",
            "duration": "Unknown",
            "consciousness": "alert",
            "acuity_reason": "",
            "pain_score": null,
            "red_flags": "",
            "population_note": "",
            "acuity": acuity,
        })
    };
    for (mrn, name, acuity) in [
        ("DEMO-0002", "Kojo Demo", None),
        ("DEMO-0003", "Esi Demo", Some("very_urgent")),
    ] {
        let waiting = id(&seeder
            .command::<PatientInput>(
                "registrar",
                "patient.register",
                json!({"mrn": mrn, "display_name": name}),
                None,
            )
            .await?)?;
        let arrival = id(&seeder
            .command::<VisitInput>(
                "registrar",
                "visit.create",
                json!({"patient_id": waiting, "service": "outpatient",
                       "reason": "Synthetic training arrival."}),
                None,
            )
            .await?)?;
        if let Some(acuity) = acuity {
            seeder
                .command::<TriageInput>(
                    "nurse",
                    "triage.record",
                    triage(acuity),
                    Some((&arrival, 1)),
                )
                .await?;
        }
    }
    // A similar registration stays flagged until registration staff decide it.
    seeder
        .command::<PatientInput>(
            "registrar",
            "patient.register",
            json!({"mrn": "DEMO-0004", "display_name": "Demo Ama", "identifiers": phone,
                   "acknowledged_candidates": [patient],
                   "duplicate_review_reason": "Synthetic possible duplicate for training"}),
            None,
        )
        .await?;
    // Deliberately fictitious reports demonstrate provenance, not clinical advice.
    let fact = |kind: &str, fields: Value| {
        let mut payload = json!({
            "label": format!("Training {kind}"),
            "certainty": "unconfirmed",
            "source": "patient",
            "source_detail": "Synthetic interview; not a real clinical record",
            "effective_at": now(),
        });
        if let (Some(target), Some(extra)) = (payload.as_object_mut(), fields.as_object()) {
            target.extend(extra.clone());
        }
        payload
    };
    seeder
        .command::<AllergyInput>(
            "nurse",
            "allergy.record",
            fact(
                "allergy",
                json!({"status": "active", "reaction": "Synthetic reported reaction",
                       "severity": "unknown"}),
            ),
            Some((&visit, 2)),
        )
        .await?;
    seeder
        .command::<MedicationInput>(
            "nurse",
            "medication.record",
            fact(
                "medication",
                json!({"status": "unknown", "dose": "Unknown", "route": "Unknown",
                       "frequency": "Unknown"}),
            ),
            Some((&visit, 2)),
        )
        .await?;
    seeder
        .command::<HistoryInput>(
            "nurse",
            "history.record",
            fact(
                "history",
                json!({"status": "active", "category": "medical",
                       "detail": "Synthetic history for training only"}),
            ),
            Some((&visit, 2)),
        )
        .await?;
    seeder
        .command::<ConditionInput>(
            "clinician",
            "condition.record",
            fact(
                "condition",
                json!({"status": "active", "classification": "problem"}),
            ),
            Some((&visit, 2)),
        )
        .await?;
    // An overdue synthetic follow-up appears in the service inbox without the worker.
    seeder
        .command::<TaskInput>(
            "clinician",
            "task.create",
            json!({"title": "Synthetic overdue follow-up for training",
                   "due_at": now().plus_minutes(-5), "required": true}),
            Some((&visit, 2)),
        )
        .await?;
    // One laboratory order awaiting its specimen, for the nurse and the laboratory.
    seeder
        .command::<OrderInput>(
            "clinician",
            "order.create",
            json!({"category": "laboratory", "test_name": "Synthetic training test",
                   "priority": "routine", "clinical_note": "Synthetic; not a clinical request",
                   "specimen_type": "Synthetic specimen", "performing_service": "laboratory",
                   "encounter_id": null, "code_system": null, "code": null,
                   "code_version": null}),
            Some((&visit, 2)),
        )
        .await?;
    seeder
        .command::<TriageInput>(
            "nurse",
            "triage.record",
            triage("routine"),
            Some((&visit, 2)),
        )
        .await?;
    let clinic = id(&seeder
        .keyed::<SessionInput>(
            "registrar",
            "session.create",
            "seed-session".into(),
            json!({"service": "outpatient", "starts_at": now().plus_minutes(60),
                   "ends_at": now().plus_minutes(5 * 60), "capacity": 4,
                   "clinician_id": null, "note": "Synthetic training clinic"}),
            None,
        )
        .await?)?;
    seeder
        .keyed::<BookInput>(
            "registrar",
            "appointment.book",
            "seed-appointment".into(),
            json!({"patient_id": patient, "session_id": clinic,
                   "reason": "Synthetic training appointment"}),
            None,
        )
        .await?;
    escalate_overdue(&lease.pool, AUTHORITY, 100)
        .await
        .map_err(text)?;
    drop(lease);

    let actors = serde_json::to_string(&Value::Object(tokens)).map_err(|e| e.to_string())?;
    write_private(
        env_path,
        format!(
            "FACILITYOS_WEB_ORIGIN=http://127.0.0.1:3005\n\
             FACILITYOS_WEB_API_URL=http://127.0.0.1:8021\n\
             FACILITYOS_WEB_DEMO_ACTORS='{actors}'\n"
        )
        .as_bytes(),
    )
}

fn text(error: crate::AppError) -> String {
    error.to_string()
}
