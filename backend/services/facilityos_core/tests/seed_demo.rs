//! `facilityos-seed-demo`: the synthetic fixture is confined to development/test settings
//! and `fos_demo_*` databases, never overwrites a key or an existing authority, and the
//! records it creates carry ordinary receipts and audit evidence.

mod common;

use std::os::unix::fs::PermissionsExt;
use std::process::Command;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use common::{admin_url, database_url, SECRET};
use facilityos::config::Settings;
use facilityos::infrastructure::migrations::{migrate, Store};
use facilityos::infrastructure::security::Signer;
use facilityos::seed_demo::{stable, AUTHORITY, NAMES};
use facilityos::services::Services;
use http_body_util::BodyExt;
use serde_json::Value;
use sqlx::{ConnectOptions, Connection, Executor};
use tower::ServiceExt;

async fn admin() -> sqlx::PgConnection {
    admin_url()
        .parse::<sqlx::postgres::PgConnectOptions>()
        .unwrap()
        .connect()
        .await
        .unwrap()
}

async fn fresh(name: &str, store: Store) {
    admin()
        .await
        .execute(format!("CREATE DATABASE \"{name}\"").as_str())
        .await
        .unwrap();
    let mut conn = sqlx::PgConnection::connect(&database_url(name))
        .await
        .unwrap();
    migrate(&mut conn, store, false).await.unwrap();
}

fn seed(control: &str, tenant: &str, env: &str, key: &str, web: &str) -> (bool, String) {
    let output = Command::new(env!("CARGO_BIN_EXE_facilityos-seed-demo"))
        .args(["--key-file", key, "--web-env", web])
        .env("FACILITYOS_ENV", env)
        .env("FACILITYOS_DATABASE_URL", database_url(control))
        .env(
            "FACILITYOS_TENANT_DATABASES",
            format!("{{\"{AUTHORITY}\": \"{}\"}}", database_url(tenant)),
        )
        .env("FACILITYOS_JWT_SECRET", SECRET)
        .env_remove("FACILITYOS_SIGNING_PRIVATE_KEY_FILE")
        .output()
        .unwrap();
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    (output.status.success(), text)
}

async fn get(app: &axum::Router, path: &str, headers: &[(&str, &str)]) -> (StatusCode, Value) {
    let mut request = Request::builder().uri(path);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let response = app
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

#[tokio::test]
async fn seeds_only_an_isolated_demo_once_with_ordinary_evidence() {
    let tag = uuid::Uuid::new_v4().simple().to_string();
    let control = format!("fos_demo_control_{tag}");
    let tenant = format!("fos_demo_tenant_{tag}");
    let unnamed = format!("fos_rs_seed_{tag}");
    fresh(&control, Store::Control).await;
    fresh(&tenant, Store::Tenant).await;
    fresh(&unnamed, Store::Tenant).await;
    let scratch = std::env::temp_dir().join(format!("fos-seed-{tag}"));
    std::fs::create_dir(&scratch).unwrap();
    let path = |name: &str| scratch.join(name).to_string_lossy().into_owned();
    let (key, web) = (path("keys/attestation.pem"), path("web.env"));

    // Never outside development/test, and never against a database not named for a demo.
    let (ok, out) = seed(&control, &tenant, "production", &key, &web);
    assert!(!ok, "{out}");
    let (ok, out) = seed(&control, &unnamed, "development", &key, &web);
    assert!(!ok && out.contains("fos_demo_"), "{out}");
    assert!(!std::path::Path::new(&key).exists() && !std::path::Path::new(&web).exists());

    let (ok, out) = seed(&control, &tenant, "development", &key, &web);
    assert!(ok && out.contains("Synthetic records created"), "{out}");
    // No token is printed; the key and the token file are private to the operator.
    let environment = std::fs::read_to_string(&web).unwrap();
    let line = environment
        .lines()
        .find_map(|l| l.strip_prefix("FACILITYOS_WEB_DEMO_ACTORS='"))
        .and_then(|l| l.strip_suffix('\''))
        .expect("demo actors line");
    let actors: Value = serde_json::from_str(line).unwrap();
    assert_eq!(actors.as_object().unwrap().len(), NAMES.len());
    for name in NAMES {
        let token = actors[*name]["access_token"].as_str().unwrap();
        assert!(!out.contains(token));
        assert!(actors[*name]["expires_at"].as_i64().unwrap() > 0);
    }
    for file in [&key, &web] {
        let mode = std::fs::metadata(file).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "{file}");
    }
    assert!(std::fs::read_to_string(&key)
        .unwrap()
        .starts_with("-----BEGIN PRIVATE KEY-----"));

    // A key file is never overwritten, and an existing authority is never re-seeded.
    let (ok, out) = seed(&control, &tenant, "development", &key, &path("other.env"));
    assert!(
        !ok && out.contains("Refusing to overwrite an existing signing key"),
        "{out}"
    );
    let (ok, out) = seed(&control, &tenant, "development", &path("second.pem"), &web);
    assert!(
        !ok && out.contains("Refusing to overwrite a web environment file"),
        "{out}"
    );
    let (ok, out) = seed(
        &control,
        &tenant,
        "development",
        &path("third.pem"),
        &path("third.env"),
    );
    assert!(
        !ok && out.contains("Demo authority already exists"),
        "{out}"
    );

    // The fixture, as the workspace reads it through the API with a seeded token.
    let settings = Settings::for_test(
        &database_url(&control),
        [(AUTHORITY.to_string(), database_url(&tenant))].into(),
        SECRET,
    );
    let services = Services::with_signer(settings, Signer::Synthetic).unwrap();
    let app = facilityos::api::app(Arc::clone(&services));
    let bearer = format!(
        "Bearer {}",
        actors["clinician"]["access_token"].as_str().unwrap()
    );
    let (status, grants) = get(
        &app,
        "/v1/facilityos/contexts",
        &[("Authorization", &bearer)],
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{grants}");
    assert_eq!(grants["items"].as_array().unwrap().len(), 1);
    assert_eq!(grants["items"][0]["id"], stable("clinician/grant"));

    let pool = sqlx::PgPool::connect(&database_url(&tenant)).await.unwrap();
    let count = |sql: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, i64>(sql)
                .fetch_one(&pool)
                .await
                .unwrap()
        }
    };
    assert_eq!(count("SELECT count(*) FROM fos_patient").await, 4);
    assert_eq!(count("SELECT count(*) FROM fos_visit").await, 3);
    assert_eq!(count("SELECT count(*) FROM fos_membership").await, 7);
    assert_eq!(count("SELECT count(*) FROM fos_observation").await, 2);
    assert_eq!(count("SELECT count(*) FROM fos_triage").await, 2);
    assert_eq!(count("SELECT count(*) FROM fos_order").await, 1);
    assert_eq!(count("SELECT count(*) FROM fos_appointment").await, 1);
    assert_eq!(count("SELECT count(*) FROM fos_escalation").await, 1);
    // Every seeded command left a receipt and an audit entry, like any workspace command.
    let receipts = count("SELECT count(*) FROM fos_receipt").await;
    assert_eq!(receipts, 23);
    assert!(count("SELECT count(*) FROM fos_audit").await >= receipts);
    // Synthetic members hold a fixture credential reference, never a licence claim.
    assert_eq!(
        count("SELECT count(*) FROM fos_membership WHERE credential_reference = 'SYNTHETIC-NOT-A-LICENSE'").await,
        7
    );

    pool.close().await;
    services.close().await;
    let mut conn = admin().await;
    for name in [&control, &tenant, &unnamed] {
        conn.execute(format!("DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)").as_str())
            .await
            .unwrap();
    }
    std::fs::remove_dir_all(&scratch).unwrap();
}
