//! `facilityos-migrate`: fresh databases receive the frozen head, databases at the head
//! are left alone, older revisions are upgraded through the preserved history exactly as
//! the Alembic chain did, and unknown or inconsistent states are refused unchanged.

mod common;

use std::process::Command;

use common::{admin_url, database_url};
use facilityos::infrastructure::migrations::Store;
use sqlx::{ConnectOptions, Executor};

const LEGACY_ROWS: &str = include_str!("fixtures/legacy_fos_tenant_0001.sql");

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
    assert!(ok && out.contains("Applied fos_tenant_0014"), "{out}");
    let (ok, out) = migrate(
        &control,
        &tenant,
        &["--store", "tenant", "--authority", "clinic-a"],
    );
    assert!(ok && out.contains("Already at fos_tenant_0014"), "{out}");

    // The immutability triggers came with the snapshot.
    let pool = sqlx::PgPool::connect(&database_url(&tenant)).await.unwrap();
    let triggers: i64 = sqlx::query_scalar("SELECT count(*) FROM pg_trigger WHERE tgname IN ('immutable_evidence', 'immutable_truncate')")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(triggers, 30);
    // A recorded revision that does not describe the schema is not guessed at: the
    // upgrade fails as a whole and the database, including its revision, is unchanged.
    sqlx::query("UPDATE alembic_version SET version_num = 'fos_tenant_0012'")
        .execute(&pool)
        .await
        .unwrap();
    let before = fingerprint(&pool).await;
    pool.close().await;
    let (ok, out) = migrate(
        &control,
        &tenant,
        &["--store", "tenant", "--authority", "clinic-a"],
    );
    assert!(
        !ok && out.contains("fos_tenant_0013") && out.contains("nothing was changed"),
        "{out}"
    );
    let pool = sqlx::PgPool::connect(&database_url(&tenant)).await.unwrap();
    assert_eq!(version(&pool).await, "fos_tenant_0012");
    assert_eq!(fingerprint(&pool).await, before);

    // A revision of another store, or one this release does not know, is refused.
    for foreign in ["fos_control_0003", "fos_tenant_0099"] {
        sqlx::query("UPDATE alembic_version SET version_num = $1")
            .bind(foreign)
            .execute(&pool)
            .await
            .unwrap();
        let (ok, out) = migrate(
            &control,
            &tenant,
            &["--store", "tenant", "--authority", "clinic-a"],
        );
        assert!(!ok && out.contains(foreign), "{out}");
        assert_eq!(version(&pool).await, foreign);
    }
    pool.close().await;

    drop_database(&control).await;
    drop_database(&tenant).await;
}

async fn version(pool: &sqlx::PgPool) -> String {
    sqlx::query_scalar("SELECT version_num FROM alembic_version")
        .fetch_one(pool)
        .await
        .unwrap()
}

/// Columns, indexes, constraints, triggers and functions as PostgreSQL describes them.
async fn fingerprint(pool: &sqlx::PgPool) -> Vec<String> {
    sqlx::query_scalar(
        "SELECT line FROM (
           SELECT 'col ' || table_name || '.' || column_name || ' #' || ordinal_position || ' '
                  || data_type || '(' || coalesce(character_maximum_length::text, '') || ') null='
                  || is_nullable || ' default=' || coalesce(column_default, '') AS line
             FROM information_schema.columns WHERE table_schema = 'public'
           UNION ALL SELECT 'idx ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
           UNION ALL SELECT 'con ' || conrelid::regclass || ' ' || conname || ' '
                  || pg_get_constraintdef(oid)
             FROM pg_constraint WHERE connamespace = 'public'::regnamespace
           UNION ALL SELECT 'trg ' || pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
           UNION ALL SELECT 'fn ' || proname || ' ' || prosrc
             FROM pg_proc WHERE pronamespace = 'public'::regnamespace
         ) all_lines ORDER BY line COLLATE \"C\"",
    )
    .fetch_all(pool)
    .await
    .unwrap()
    .into_iter()
    .map(|line: String| {
        // PostgreSQL renders `x IN ('a', 'b')` differently once a dump has been reloaded:
        // ARRAY[('a'::varchar)::text] instead of (ARRAY['a'::varchar])::text[]. The two
        // are the same constraint (noted in decision 0002); compare them without casts.
        if line.starts_with("con ") && line.contains(" = ANY (") {
            ["::character varying", "::text[]", "::text", "(", ")"]
                .iter()
                .fold(line, |text, noise| text.replace(noise, ""))
        } else {
            line
        }
    })
    .collect()
}

/// A database as the first revision left it, stamped the way Alembic stamps it.
async fn at_first_revision(name: &str, store: Store) -> sqlx::PgPool {
    create(name).await;
    let pool = sqlx::PgPool::connect(&database_url(name)).await.unwrap();
    let first = &store.chain()[0];
    sqlx::raw_sql(first.sql).execute(&pool).await.unwrap();
    sqlx::raw_sql(
        "CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL, \
         CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num))",
    )
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO alembic_version (version_num) VALUES ($1)")
        .bind(first.id)
        .execute(&pool)
        .await
        .unwrap();
    pool
}

#[tokio::test]
async fn upgrades_legacy_databases_like_the_alembic_chain() {
    let tag = uuid::Uuid::new_v4().simple().to_string();
    let names = [
        format!("fos_rs_mig_lc_{tag}"),
        format!("fos_rs_mig_lt_{tag}"),
        format!("fos_rs_mig_fc_{tag}"),
        format!("fos_rs_mig_ft_{tag}"),
    ];
    let [legacy_control, legacy_tenant, fresh_control, fresh_tenant] = &names;

    // Synthetic records in the first tenant revision, before any Rust upgrade.
    let control = at_first_revision(legacy_control, Store::Control).await;
    let tenant = at_first_revision(legacy_tenant, Store::Tenant).await;
    sqlx::raw_sql(LEGACY_ROWS).execute(&tenant).await.unwrap();

    // --check reports the pending history and changes nothing.
    let args = ["--store", "tenant", "--authority", "clinic-a"];
    let (ok, out) = migrate(
        legacy_control,
        legacy_tenant,
        &[&args[..], &["--check"]].concat(),
    );
    assert!(
        ok && out.contains("At fos_tenant_0001; 13 pending")
            && out.contains("fos_tenant_0002, ")
            && out.contains("Nothing changed"),
        "{out}"
    );
    assert_eq!(version(&tenant).await, "fos_tenant_0001");

    let (ok, out) = migrate(legacy_control, legacy_tenant, &args);
    assert!(
        ok && out.contains("Upgraded from fos_tenant_0001 to fos_tenant_0014"),
        "{out}"
    );
    let (ok, out) = migrate(legacy_control, legacy_tenant, &["--store", "control"]);
    assert!(
        ok && out.contains("Upgraded from fos_control_0001 to fos_control_0003")
            && out.contains("applied fos_control_0002, fos_control_0003"),
        "{out}"
    );
    let (ok, out) = migrate(legacy_control, legacy_tenant, &args);
    assert!(ok && out.contains("Already at fos_tenant_0014"), "{out}");

    // The upgraded schemas equal the head snapshots given to new databases.
    create(fresh_control).await;
    create(fresh_tenant).await;
    let (ok, out) = migrate(fresh_control, fresh_tenant, &["--store", "control"]);
    assert!(ok, "{out}");
    let (ok, out) = migrate(fresh_control, fresh_tenant, &args);
    assert!(ok, "{out}");
    let fresh_c = sqlx::PgPool::connect(&database_url(fresh_control))
        .await
        .unwrap();
    let fresh_t = sqlx::PgPool::connect(&database_url(fresh_tenant))
        .await
        .unwrap();
    assert_eq!(fingerprint(&control).await, fingerprint(&fresh_c).await);
    let upgraded = fingerprint(&tenant).await;
    assert!(upgraded.len() > 500, "{} schema facts", upgraded.len());
    assert_eq!(upgraded, fingerprint(&fresh_t).await);
    assert_eq!(version(&control).await, "fos_control_0003");
    assert_eq!(version(&tenant).await, "fos_tenant_0014");

    // Existing records were carried forward with the values Alembic produced for the
    // same rows (recorded from the Python chain on 29 November 2026).
    let rows = |sql: &'static str| {
        let tenant = tenant.clone();
        async move {
            sqlx::query_scalar::<_, String>(sql)
                .fetch_all(&tenant)
                .await
                .unwrap()
        }
    };
    assert_eq!(
        rows(
            "SELECT id || '|' || name_key || '|' || sex || '|' || record_status || '|' \
              || chart_revision FROM fos_patient ORDER BY id"
        )
        .await,
        [
            "40000000-0000-4000-8000-000000000001|ama demo test x|unknown|active|4",
            "40000000-0000-4000-8000-000000000002|kofi strasse|unknown|active|1",
            "40000000-0000-4000-8000-000000000003|brien o sile|unknown|active|1",
        ]
    );
    assert_eq!(
        rows("SELECT id || '|' || status || '|' || on_duty || '|' || credential_status || '|' \
              || credential_actions::text || '|' || privileges::text FROM fos_membership ORDER BY id")
        .await,
        [
            "10000000-0000-4000-8000-000000000001|active|true|legacy|[]|[\"note.sign\", \"visit.claim\"]",
            "10000000-0000-4000-8000-000000000002|suspended|false|legacy|[]|[]",
        ]
    );
    assert_eq!(
        rows("SELECT id || '|' || display_name || '|' || organization_name || '|' || country \
              || '|' || timezone || '|' || registration_reference || '|' || version \
              FROM fos_facility ORDER BY id")
        .await,
        [
            "aaaaaaaa-0000-4000-8000-000000000001|Imported facility|Needs configuration|ZZ|UTC|Needs operator review|1",
            "bbbbbbbb-0000-4000-8000-000000000002|Imported facility|Needs configuration|ZZ|UTC|Needs operator review|1",
        ]
    );
    assert_eq!(
        rows("SELECT id || '|' || facility_id || '|' || code || '|' || active FROM fos_unit ORDER BY id")
            .await,
        [
            "05e8fe97-7228-5f43-81d3-002a3b90cd73|aaaaaaaa-0000-4000-8000-000000000001|general|true",
            "2450950a-2cdb-5bbb-9e92-67b9884abffd|bbbbbbbb-0000-4000-8000-000000000002|general|true",
        ]
    );
    assert_eq!(
        rows("SELECT id || '|' || code || '|' || display_name || '|' || unit_id || '|' \
              || waiting_limits::text || '|' || coalesce(queue_capacity::text, 'none') \
              FROM fos_service ORDER BY id")
        .await,
        [
            "8d133ec1-7b96-55d3-992a-af1358140c0b|outpatient|outpatient|2450950a-2cdb-5bbb-9e92-67b9884abffd|{}|none",
            "a6fffc72-f328-585a-91bb-a8c5f6086707|outpatient|outpatient|05e8fe97-7228-5f43-81d3-002a3b90cd73|{}|none",
            "eb3b432c-50db-5e4a-be52-1ae2cc9c7ff9|maternity|maternity|05e8fe97-7228-5f43-81d3-002a3b90cd73|{}|none",
            "f60eb845-1a72-5586-a69a-4a1c9be1931f|dental|dental|05e8fe97-7228-5f43-81d3-002a3b90cd73|{}|none",
        ]
    );
    // Nothing was granted or configured by the upgrade, and no record was lost.
    assert_eq!(
        rows(
            "SELECT id || '|' || arrival_mode || '|' || queue_priority || '|' \
              || coalesce(acuity, 'none') || '|' || status FROM fos_visit ORDER BY id"
        )
        .await,
        [
            "50000000-0000-4000-8000-000000000001|walk_in|2|none|active",
            "50000000-0000-4000-8000-000000000002|walk_in|2|none|registered",
        ]
    );
    assert_eq!(
        rows("SELECT id || '|' || epoch || '|' || active FROM fos_authority").await,
        ["legacy-synthetic-authority|3|true"]
    );

    for pool in [control, tenant, fresh_c, fresh_t] {
        pool.close().await;
    }
    for name in &names {
        drop_database(name).await;
    }
}

/// The preserved Alembic history remains an exact prefix; new revisions are Rust-owned.
#[test]
fn the_chain_preserves_the_alembic_revision_history() {
    let versions = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../facilityos_service/alembic/versions");
    for (store, prefix) in [
        (Store::Control, "fos_control_"),
        (Store::Tenant, "fos_tenant_"),
    ] {
        let mut recorded: Vec<(String, Option<String>)> = std::fs::read_dir(&versions)
            .unwrap()
            .filter_map(|entry| {
                let path = entry.unwrap().path();
                let name = path.file_stem()?.to_str()?.to_string();
                if !name.starts_with(prefix) || path.extension()?.to_str()? != "py" {
                    return None;
                }
                let text = std::fs::read_to_string(&path).unwrap();
                let value = |key: &str| {
                    text.lines()
                        .find_map(|line| line.strip_prefix(key))
                        .map(|rest| rest.trim().trim_matches('"').to_string())
                };
                assert_eq!(value("revision = ").as_deref(), Some(name.as_str()));
                Some((name, value("down_revision = ").filter(|v| v != "None")))
            })
            .collect();
        recorded.sort();
        let chain = store.chain();
        assert_eq!(recorded.len(), if store == Store::Tenant { 13 } else { 3 });
        assert_eq!(
            chain.len(),
            recorded.len() + usize::from(store == Store::Tenant)
        );
        for (index, (id, parent)) in recorded.iter().enumerate() {
            assert_eq!(id, chain[index].id);
            let expected = index.checked_sub(1).map(|i| chain[i].id.to_string());
            assert_eq!(parent, &expected, "{id} follows its recorded parent");
        }
    }
}
