//! Shared integration-test harness (the Rust counterpart of the Python `conftest.py`).
//!
//! Requires `FACILITYOS_TEST_DATABASE_URL`: a disposable PostgreSQL server URL whose role
//! may CREATE DATABASE. Each test gets its own control and tenant databases cloned from
//! templates built from the frozen schema snapshots, so tests run in parallel. Never point
//! this at a clinical database.
//!
//! The synthetic facility matches the Python harness: authority `synthetic-authority`,
//! services `outpatient` and `laboratory`, and the members `registrar`, `nurse`,
//! `clinician`, `cover` (a second clinician), `administrator`, `credential_reviewer` and
//! `lab_technician`, each with every privilege of the role, eligible for one hour, and a
//! facility context handle obtained through `/contexts`.

#![allow(dead_code)]

use std::collections::BTreeMap;
use std::sync::Arc;

use axum::body::Body as HttpBody;
use axum::http::{Method, Request, StatusCode};
use axum::Router;
use facilityos::application::catalog;
use facilityos::application::commands::run;
use facilityos::application::inputs::FacilityInput;
use facilityos::config::Settings;
use facilityos::domain::administration::{Service, Unit};
use facilityos::domain::policies::{role_actions, Actor};
use facilityos::domain::records::{identifier, Membership, ToSql};
use facilityos::infrastructure::db::Uow;
use facilityos::infrastructure::security::{issue_access_token, Signer};
use facilityos::services::{Services, Workspace};
use facilityos::time::now;
use facilityos::AppResult;
use http_body_util::BodyExt;
use serde_json::{json, Value};
use sqlx::postgres::PgConnectOptions;
use sqlx::{ConnectOptions, Executor};
use tokio::sync::{Mutex, OnceCell};
use tower::ServiceExt;

pub const SECRET: &str = "facilityos_test_only_32_byte_secret_for_auth";
pub const AUTHORITY: &str = "synthetic-authority";
pub const ROOT: &str = "/v1/facilityos";
pub const NAMES: &[&str] = &[
    "registrar",
    "nurse",
    "clinician",
    "cover",
    "administrator",
    "credential_reviewer",
    "lab_technician",
];

const CONTROL_SCHEMA: &str = include_str!("../../schema/control_fos_control_0003.sql");
const TENANT_SCHEMA: &str = include_str!("../../schema/tenant_fos_tenant_0013.sql");

static TEMPLATES: OnceCell<(String, String)> = OnceCell::const_new();
static CLONE: Mutex<()> = Mutex::const_new(());

pub fn admin_url() -> String {
    std::env::var("FACILITYOS_TEST_DATABASE_URL")
        .expect(
            "Set FACILITYOS_TEST_DATABASE_URL to a disposable PostgreSQL server (CREATEDB role)",
        )
        .replace("postgresql+asyncpg://", "postgres://")
        .replace("postgresql://", "postgres://")
}

pub fn database_url(name: &str) -> String {
    let mut url = url::Url::parse(&admin_url()).expect("database url");
    url.set_path(&format!("/{name}"));
    url.to_string()
}

async fn admin() -> sqlx::PgConnection {
    admin_url()
        .parse::<PgConnectOptions>()
        .expect("admin url")
        .disable_statement_logging()
        .connect()
        .await
        .expect("connect to the test PostgreSQL server")
}

async fn templates() -> &'static (String, String) {
    TEMPLATES
        .get_or_init(|| async {
            let tag = format!("{}_{}", std::process::id(), &identifier()[..8]);
            let names = (
                format!("fos_rs_tpl_control_{tag}"),
                format!("fos_rs_tpl_tenant_{tag}"),
            );
            let mut conn = admin().await;
            for (name, schema) in [(&names.0, CONTROL_SCHEMA), (&names.1, TENANT_SCHEMA)] {
                conn.execute(format!("CREATE DATABASE \"{name}\"").as_str())
                    .await
                    .expect("create template");
                let mut db = database_url(name)
                    .parse::<PgConnectOptions>()
                    .unwrap()
                    .connect()
                    .await
                    .unwrap();
                sqlx::raw_sql(schema)
                    .execute(&mut db)
                    .await
                    .expect("apply schema snapshot");
                drop(db);
            }
            names
        })
        .await
}

async fn clone_database(template: &str) -> String {
    let name = format!("fos_rs_test_{}", identifier().replace('-', ""));
    let _guard = CLONE.lock().await;
    let mut conn = admin().await;
    conn.execute(format!("CREATE DATABASE \"{name}\" TEMPLATE \"{template}\"").as_str())
        .await
        .expect("clone test database");
    name
}

pub struct Harness {
    pub services: Arc<Services>,
    pub app: Router,
    pub facility: String,
    pub members: BTreeMap<String, Membership>,
    pub actors: BTreeMap<String, Actor>,
    pub tokens: BTreeMap<String, String>,
    pub handles: BTreeMap<String, String>,
    databases: Vec<String>,
}

impl Drop for Harness {
    fn drop(&mut self) {
        let databases = std::mem::take(&mut self.databases);
        let services = Arc::clone(&self.services);
        // Drop the per-test databases on a separate runtime (Drop cannot await).
        let _ = std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            runtime.block_on(async move {
                // Bounded: the test runtime is blocked in `join()` below, so a pooled
                // connection still being returned by a task on that runtime would make an
                // unbounded close wait forever (an intermittent full-suite hang). FORCE
                // below terminates any remaining server connections.
                let _ =
                    tokio::time::timeout(std::time::Duration::from_secs(2), services.close()).await;
                let mut conn = admin().await;
                for name in databases {
                    let _ = conn
                        .execute(
                            format!("DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)").as_str(),
                        )
                        .await;
                }
            });
        })
        .join();
    }
}

pub struct Response {
    pub status: StatusCode,
    pub headers: axum::http::HeaderMap,
    pub body: Value,
}

impl Response {
    pub fn code(&self) -> Option<&str> {
        self.body.pointer("/error/code").and_then(Value::as_str)
    }
    pub fn resource(&self) -> &Value {
        &self.body["resource"]
    }
    pub fn id(&self) -> String {
        self.body["resource"]["id"]
            .as_str()
            .unwrap_or_default()
            .to_string()
    }
    pub fn version(&self) -> i64 {
        self.body["resource"]["version"]
            .as_i64()
            .unwrap_or_default()
    }
}

impl std::fmt::Debug for Response {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} {}", self.status, self.body)
    }
}

impl Harness {
    pub async fn new() -> Harness {
        Self::with_signer(Signer::Synthetic).await
    }

    pub async fn with_signer(signer: Signer) -> Harness {
        Self::build(signer, |_| {}).await
    }

    /// A harness whose settings can be adjusted before services are built.
    pub async fn build(signer: Signer, configure: impl FnOnce(&mut Settings)) -> Harness {
        let (control_template, tenant_template) = templates().await;
        let control = clone_database(control_template).await;
        let tenant = clone_database(tenant_template).await;
        let mut settings = Settings::for_test(
            &database_url(&control),
            [(AUTHORITY.to_string(), database_url(&tenant))].into(),
            SECRET,
        );
        configure(&mut settings);
        let services = Services::with_signer(settings, signer).expect("services");
        let facility = identifier();
        let mut members = BTreeMap::new();
        let mut actors = BTreeMap::new();
        {
            let lease = services.tenants.lease(AUTHORITY).unwrap();
            let mut uow = Uow::begin(&lease.pool, None).await.unwrap();
            sqlx::query("INSERT INTO fos_authority (id, epoch, active) VALUES ($1, 1, TRUE)")
                .bind(AUTHORITY)
                .execute(uow.conn())
                .await
                .unwrap();
            let config = FacilityInput {
                display_name: "Synthetic clinic".into(),
                organization_name: "Training".into(),
                country: "GH".into(),
                timezone: "Africa/Accra".into(),
                registration_reference: "SYNTHETIC".into(),
            };
            facilityos::application::bootstrap::initial_configuration(&mut uow, &facility, &config)
                .await
                .unwrap();
            let units: Vec<Unit> = uow
                .find(&[("facility_id", facility.to_sql())])
                .await
                .unwrap();
            uow.insert(&Service {
                facility_id: facility.clone(),
                code: "laboratory".into(),
                display_name: "Laboratory".into(),
                unit_id: units[0].id.clone(),
                ..Default::default()
            })
            .await
            .unwrap();
            for name in NAMES {
                let role = if *name == "cover" { "clinician" } else { name };
                let mut privileges: Vec<String> =
                    role_actions(role).iter().map(|a| a.to_string()).collect();
                privileges.sort();
                let member = Membership {
                    facility_id: facility.clone(),
                    subject: identifier(),
                    role: role.into(),
                    service: if role == "lab_technician" {
                        "laboratory"
                    } else {
                        "outpatient"
                    }
                    .into(),
                    practitioner_id: Some(identifier()),
                    credential_reference: Some("synthetic-credential-not-for-care".into()),
                    credential_version: Some("synthetic-v1".into()),
                    eligible_until: Some(now().plus_minutes(60)),
                    privileges,
                    ..Default::default()
                };
                uow.insert(&member).await.unwrap();
                actors.insert(
                    name.to_string(),
                    Actor::new(&member.subject, &member.id, &facility, AUTHORITY, 1),
                );
                members.insert(name.to_string(), member);
            }
            uow.commit().await.unwrap();
        }
        let app = facilityos::api::app(Arc::clone(&services));
        let mut harness = Harness {
            services,
            app,
            facility,
            members,
            actors,
            tokens: BTreeMap::new(),
            handles: BTreeMap::new(),
            databases: vec![control, tenant],
        };
        for name in NAMES {
            let subject = harness.members[*name].subject.clone();
            let token = issue_access_token(
                &subject,
                "patient",
                SECRET,
                "medapp.platform",
                "medapp",
                Some(&format!("synthetic-{name}")),
                15,
            );
            harness.tokens.insert(name.to_string(), token);
            let handle = harness.select_context(name).await;
            harness.handles.insert(name.to_string(), handle);
        }
        harness
    }

    /// `GET /contexts` then `POST /contexts` with the first grant; returns the handle.
    pub async fn select_context(&self, name: &str) -> String {
        let auth = vec![(
            "Authorization".to_string(),
            format!("Bearer {}", self.tokens[name]),
        )];
        let grants = self
            .send(Method::GET, &format!("{ROOT}/contexts"), &auth, None)
            .await;
        assert_eq!(grants.status, StatusCode::OK, "{grants:?}");
        let grant = grants.body["items"][0]["id"]
            .as_str()
            .expect("a grant")
            .to_string();
        let selected = self
            .send(
                Method::POST,
                &format!("{ROOT}/contexts"),
                &auth,
                Some(json!({"grant_id": grant})),
            )
            .await;
        assert_eq!(selected.status, StatusCode::OK, "{selected:?}");
        selected.body["handle"].as_str().unwrap().to_string()
    }

    pub fn member(&self, name: &str) -> &Membership {
        &self.members[name]
    }

    pub fn id(&self, name: &str) -> String {
        self.members[name].id.clone()
    }

    /// Bearer token and facility context of a synthetic member.
    pub fn headers(&self, name: &str) -> Vec<(String, String)> {
        vec![
            (
                "Authorization".into(),
                format!("Bearer {}", self.tokens[name]),
            ),
            ("X-Facility-Context".into(), self.handles[name].clone()),
        ]
    }

    /// Send a request through the full middleware stack.
    pub async fn send(
        &self,
        method: Method,
        path: &str,
        headers: &[(String, String)],
        body: Option<Value>,
    ) -> Response {
        let mut builder = Request::builder().method(method).uri(path);
        for (name, value) in headers {
            builder = builder.header(name.as_str(), value.as_str());
        }
        let request = match body {
            Some(body) => builder
                .header("Content-Type", "application/json")
                .body(HttpBody::from(serde_json::to_vec(&body).unwrap()))
                .unwrap(),
            None => builder.body(HttpBody::empty()).unwrap(),
        };
        let response = self.app.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let headers = response.headers().clone();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let body = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap_or(Value::Null)
        };
        Response {
            status,
            headers,
            body,
        }
    }

    pub async fn get(&self, name: &str, path: &str) -> Response {
        self.send(
            Method::GET,
            &format!("{ROOT}{path}"),
            &self.headers(name),
            None,
        )
        .await
    }

    /// A mutation with a fresh idempotency key and an optional `If-Match`.
    pub async fn post(
        &self,
        name: &str,
        path: &str,
        version: Option<i64>,
        body: Value,
    ) -> Response {
        self.mutate(Method::POST, name, path, &identifier(), version, body)
            .await
    }

    pub async fn patch(
        &self,
        name: &str,
        path: &str,
        version: Option<i64>,
        body: Value,
    ) -> Response {
        self.mutate(Method::PATCH, name, path, &identifier(), version, body)
            .await
    }

    pub async fn mutate(
        &self,
        method: Method,
        name: &str,
        path: &str,
        key: &str,
        version: Option<i64>,
        body: Value,
    ) -> Response {
        let mut headers = self.headers(name);
        headers.push(("Idempotency-Key".into(), key.into()));
        if let Some(version) = version {
            headers.push(("If-Match".into(), version.to_string()));
        }
        self.send(method, &format!("{ROOT}{path}"), &headers, Some(body))
            .await
    }

    /// A workspace for a synthetic member (direct application calls, like the Python harness).
    pub fn workspace(&self, name: &str) -> Workspace {
        Workspace::new(Arc::clone(&self.services), self.actors[name].clone()).unwrap()
    }

    /// `harness.command(role, action, payload, target, version, key)` from the Python suite.
    pub async fn command(
        &self,
        name: &str,
        action: &str,
        payload: Value,
        target: Option<&str>,
        version: Option<i64>,
    ) -> AppResult<Value> {
        self.command_with_key(name, action, payload, target, version, &identifier())
            .await
    }

    pub async fn command_with_key(
        &self,
        name: &str,
        action: &str,
        payload: Value,
        target: Option<&str>,
        version: Option<i64>,
        key: &str,
    ) -> AppResult<Value> {
        let command = catalog::build(action, key, &payload, target, version.map(|v| v as i32))?;
        run(&self.workspace(name), command).await
    }

    /// A unit of work on the tenant store, outside any request (no erasure subject).
    pub async fn uow(&self) -> Uow {
        let lease = self.services.tenants.lease(AUTHORITY).unwrap();
        // The pool outlives the lease's bookkeeping; tests do not exercise eviction.
        let pool = lease.pool.clone();
        drop(lease);
        Uow::begin(&pool, None).await.unwrap()
    }

    pub fn tenant_pool(&self) -> sqlx::PgPool {
        self.services.tenants.lease(AUTHORITY).unwrap().pool.clone()
    }

    /// Run SQL directly against the tenant store (setup that bypasses the domain).
    pub async fn tenant_sql(&self, sql: &str) {
        sqlx::raw_sql(sql)
            .execute(&self.tenant_pool())
            .await
            .unwrap();
    }

    pub async fn control_sql(&self, sql: &str) {
        sqlx::raw_sql(sql)
            .execute(&self.services.control)
            .await
            .unwrap();
    }

    // --- common clinical setup -------------------------------------------------------

    /// Register a patient as the registrar; returns its receipt response.
    pub async fn register(&self, mrn: &str, name: &str) -> Value {
        self.command(
            "registrar",
            "patient.register",
            json!({"mrn": mrn, "display_name": name}),
            None,
            None,
        )
        .await
        .expect("register patient")
    }

    /// A walk-in visit assigned to the clinician: (patient id, visit id, visit version).
    pub async fn assigned_visit(&self, mrn: &str) -> (String, String, i64) {
        let patient = self.register(mrn, &format!("Synthetic {mrn}")).await;
        let patient_id = patient["resource"]["id"].as_str().unwrap().to_string();
        let visit = self
            .command(
                "registrar",
                "visit.create",
                json!({"patient_id": patient_id, "service": "outpatient", "reason": "Synthetic"}),
                None,
                None,
            )
            .await
            .expect("create visit");
        let visit_id = visit["resource"]["id"].as_str().unwrap().to_string();
        self.command(
            "registrar",
            "visit.assign",
            json!({"receiver_id": self.id("clinician")}),
            Some(&visit_id),
            Some(1),
        )
        .await
        .expect("assign visit");
        (patient_id, visit_id, 2)
    }
}

pub fn code(result: &AppResult<Value>) -> Option<&'static str> {
    result.as_ref().err().and_then(|e| e.code())
}

pub fn status(result: &AppResult<Value>) -> Option<u16> {
    result.as_ref().err().map(|e| e.status())
}

pub fn iso_now_minus(minutes: i64) -> String {
    now().plus_minutes(-minutes).isoformat()
}

pub fn iso_now_plus(minutes: i64) -> String {
    now().plus_minutes(minutes).isoformat()
}
