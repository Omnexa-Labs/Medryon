//! `facilityos-migrate`: fresh databases receive the frozen head, databases at the head
//! are left alone, and unknown or older states are refused.

mod common;

use std::process::Command;

use common::{admin_url, database_url};
use sqlx::{ConnectOptions, Executor};

async fn create(name: &str) {
    let mut conn = admin_url()
        .parse::<sqlx::postgres::PgConnectOptions>()
        .unwrap()
        .connect()
        .await
        .unwrap();
    conn.execute(format!("CREATE DATABASE \"{name}\"").as_str())
        .await
        .unwrap();
}

async fn drop_database(name: &str) {
    let mut conn = admin_url()
        .parse::<sqlx::postgres::PgConnectOptions>()
        .unwrap()
        .connect()
        .await
        .unwrap();
    let _ = conn
        .execute(format!("DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)").as_str())
        .await;
}

fn migrate(control: &str, tenant: &str, args: &[&str]) -> (bool, String) {
    let output = Command::new(env!("CARGO_BIN_EXE_facilityos-migrate"))
        .args(args)
        .env("FACILITYOS_DATABASE_URL", database_url(control))
        .env(
            "FACILITYOS_TENANT_DATABASES",
            format!("{{\"clinic-a\": \"{}\"}}", database_url(tenant)),
        )
        .env("FACILITYOS_ENV", "test")
        .output()
        .unwrap();
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    (output.status.success(), text)
}

#[tokio::test]
async fn applies_heads_once_and_refuses_unknown_states() {
    let tag = uuid::Uuid::new_v4().simple().to_string();
    let (control, tenant) = (format!("fos_rs_mig_c_{tag}"), format!("fos_rs_mig_t_{tag}"));
    create(&control).await;
    create(&tenant).await;

    let (ok, out) = migrate(&control, &tenant, &["--store", "control"]);
    assert!(ok && out.contains("Applied fos_control_0003"), "{out}");
    let (ok, out) = migrate(&control, &tenant, &["--store", "tenant"]);
    assert!(
        !ok && out.contains("--authority"),
        "the tenant store needs an explicit authority: {out}"
    );
    let (ok, out) = migrate(
        &control,
        &tenant,
        &["--store", "tenant", "--authority", "header-chosen"],
    );
    assert!(!ok, "{out}");
    let (ok, out) = migrate(
        &control,
        &tenant,
        &["--store", "tenant", "--authority", "clinic-a"],
    );
    assert!(ok && out.contains("Applied fos_tenant_0013"), "{out}");
    let (ok, out) = migrate(
        &control,
        &tenant,
        &["--store", "tenant", "--authority", "clinic-a"],
    );
    assert!(ok && out.contains("Already at fos_tenant_0013"), "{out}");

    // The immutability triggers came with the snapshot.
    let pool = sqlx::PgPool::connect(&database_url(&tenant)).await.unwrap();
    let triggers: i64 = sqlx::query_scalar("SELECT count(*) FROM pg_trigger WHERE tgname IN ('immutable_evidence', 'immutable_truncate')")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(triggers, 30);
    sqlx::query("UPDATE alembic_version SET version_num = 'fos_tenant_0012'")
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;
    let (ok, out) = migrate(
        &control,
        &tenant,
        &["--store", "tenant", "--authority", "clinic-a"],
    );
    assert!(
        !ok && out.contains("fos_tenant_0012"),
        "older revisions go through the Alembic chain: {out}"
    );

    drop_database(&control).await;
    drop_database(&tenant).await;
}
