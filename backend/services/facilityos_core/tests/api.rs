//! Ports `test_api.py`, `test_tenancy.py` and `test_outbox.py`, plus HTTP-layer checks
//! that matter for the web and tablet clients (compression, request ids, probes).

mod common;

use std::collections::BTreeMap;

use axum::http::{Method, StatusCode};
use common::*;
use facilityos::config::Settings;
use facilityos::infrastructure::outbox::publish_one;
use facilityos::infrastructure::security::issue_access_token;
use facilityos::infrastructure::tenants::TenantPools;
use serde_json::json;

#[tokio::test]
async fn api_local_walkin_and_headers() {
    let h = Harness::new().await;
    let unauthenticated = h
        .send(Method::GET, &format!("{ROOT}/patients"), &[], None)
        .await;
    assert_eq!(unauthenticated.status, StatusCode::UNAUTHORIZED);
    let patient = h
        .mutate(
            Method::POST,
            "registrar",
            "/patients",
            "walkin",
            None,
            json!({"mrn": "API-1", "display_name": "Synthetic API"}),
        )
        .await;
    assert_eq!(patient.status, StatusCode::CREATED, "{patient:?}");
    assert_eq!(patient.headers["cache-control"], "no-store");
    let patient_id = patient.id();
    let visit = h
        .mutate(
            Method::POST,
            "registrar",
            "/visits",
            "visit",
            None,
            json!({"patient_id": patient_id, "service": "outpatient", "reason": "Synthetic"}),
        )
        .await;
    assert_eq!(visit.status, StatusCode::CREATED, "{visit:?}");
    let visit_id = visit.id();
    let receiver = json!({"receiver_id": h.id("clinician")});
    let missing = h
        .mutate(
            Method::POST,
            "registrar",
            &format!("/visits/{visit_id}/assign"),
            "assign",
            None,
            receiver.clone(),
        )
        .await;
    assert_eq!(missing.status, StatusCode::PRECONDITION_REQUIRED);
    let assign = h
        .mutate(
            Method::POST,
            "registrar",
            &format!("/visits/{visit_id}/assign"),
            "assign",
            Some(1),
            receiver,
        )
        .await;
    assert_eq!(assign.status, StatusCode::OK, "{assign:?}");
    let outsider = h
        .get("cover", &format!("/patients/{patient_id}/chart"))
        .await;
    assert_eq!(outsider.status, StatusCode::NOT_FOUND);
    let mut forged = h.headers("cover");
    forged[1].1 = h.handles["clinician"].clone();
    let forged = h
        .send(Method::GET, &format!("{ROOT}/patients"), &forged, None)
        .await;
    assert_eq!(forged.status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn api_invalid_unit_extra_fields_and_context_expiry() {
    let h = Harness::new().await;
    let extra = h
        .post(
            "registrar",
            "/patients",
            None,
            json!({"mrn": "X", "display_name": "Synthetic", "role": "doctor"}),
        )
        .await;
    assert_eq!(extra.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(extra.body["detail"].is_array(), "{extra:?}");
    let (_, visit, _) = h.assigned_visit("UNIT").await;
    let wrong_unit = h
        .post(
            "clinician",
            &format!("/visits/{visit}/observations"),
            Some(2),
            json!({"concept": "temperature", "value": "36.8", "unit": "kg", "effective_at": iso_now_minus(1)}),
        )
        .await;
    assert_eq!(wrong_unit.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(
        wrong_unit.body.to_string().contains("Unit does not match"),
        "{wrong_unit:?}"
    );
    h.control_sql("UPDATE fos_facility_context SET expires_at = now() - interval '1 second'")
        .await;
    assert_eq!(
        h.get("registrar", "/patients").await.status,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn context_requires_a_platform_session_identity() {
    let h = Harness::new().await;
    let token = issue_access_token(
        &h.member("clinician").subject,
        "patient",
        SECRET,
        "medapp.platform",
        "medapp",
        None,
        15,
    );
    let auth = vec![("Authorization".to_string(), format!("Bearer {token}"))];
    let grants = h
        .send(Method::GET, &format!("{ROOT}/contexts"), &auth, None)
        .await;
    let grant = grants.body["items"][0]["id"].as_str().unwrap().to_string();
    let response = h
        .send(
            Method::POST,
            &format!("{ROOT}/contexts"),
            &auth,
            Some(json!({"grant_id": grant})),
        )
        .await;
    assert_eq!(response.status, StatusCode::FORBIDDEN);
    assert_eq!(response.code(), Some("facility_session_required"));
}

#[tokio::test]
async fn idempotent_replay_conflict_and_stale_version() {
    let h = Harness::new().await;
    let body = json!({"mrn": "IDEM", "display_name": "Synthetic"});
    let first = h
        .mutate(
            Method::POST,
            "registrar",
            "/patients",
            "same-key",
            None,
            body.clone(),
        )
        .await;
    let replay = h
        .mutate(
            Method::POST,
            "registrar",
            "/patients",
            "same-key",
            None,
            body,
        )
        .await;
    assert_eq!(first.status, StatusCode::CREATED);
    assert_eq!(first.body, replay.body, "the original receipt is returned");
    let changed = h
        .mutate(
            Method::POST,
            "registrar",
            "/patients",
            "same-key",
            None,
            json!({"mrn": "IDEM", "display_name": "Other"}),
        )
        .await;
    assert_eq!(changed.status, StatusCode::CONFLICT);
    assert_eq!(changed.code(), Some("idempotency_payload_conflict"));
    let visit = h
        .post(
            "registrar",
            "/visits",
            None,
            json!({"patient_id": first.id(), "service": "outpatient", "reason": "x"}),
        )
        .await;
    let stale = h
        .post(
            "registrar",
            &format!("/visits/{}/assign", visit.id()),
            Some(7),
            json!({"receiver_id": h.id("clinician")}),
        )
        .await;
    assert_eq!(stale.status, StatusCode::PRECONDITION_FAILED);
    assert_eq!(stale.code(), Some("version_conflict"));
    let bad_key = h
        .mutate(
            Method::POST,
            "registrar",
            "/patients",
            "has space",
            None,
            json!({"mrn": "K", "display_name": "K"}),
        )
        .await;
    assert_eq!(bad_key.code(), Some("invalid_idempotency_key"));
    let bad_version = h
        .mutate(
            Method::POST,
            "registrar",
            &format!("/visits/{}/assign", visit.id()),
            "v",
            None,
            json!({"receiver_id": h.id("clinician")}),
        )
        .await;
    assert_eq!(bad_version.code(), Some("resource_version_required"));
    let mut headers = h.headers("registrar");
    headers.push(("Idempotency-Key".into(), "quoted".into()));
    headers.push(("If-Match".into(), "\"1\"".into()));
    let quoted = h
        .send(
            Method::POST,
            &format!("{ROOT}/visits/{}/assign", visit.id()),
            &headers,
            Some(json!({"receiver_id": h.id("clinician")})),
        )
        .await;
    assert_eq!(
        quoted.status,
        StatusCode::OK,
        "a quoted ETag-style revision is accepted"
    );
}

#[tokio::test]
async fn operation_lookup_reauthorizes_the_resource() {
    let h = Harness::new().await;
    let patient = h
        .post(
            "registrar",
            "/patients",
            None,
            json!({"mrn": "OP", "display_name": "Synthetic"}),
        )
        .await;
    let operation = patient.body["operation_id"].as_str().unwrap().to_string();
    let found = h
        .get("registrar", &format!("/operations/{operation}"))
        .await;
    assert_eq!(found.status, StatusCode::OK);
    assert_eq!(found.body, patient.body);
    assert_eq!(
        h.get("clinician", &format!("/operations/{operation}"))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn web_and_tablet_transport() {
    let h = Harness::new().await;
    for index in 0..12 {
        h.register(
            &format!("GZ-{index}"),
            &format!("Synthetic compressed patient {index}"),
        )
        .await;
    }
    let mut headers = h.headers("registrar");
    headers.push(("Accept-Encoding".into(), "gzip".into()));
    headers.push(("X-Request-Id".into(), "tablet-7.request_1".into()));
    let request = axum::http::Request::builder()
        .method(Method::GET)
        .uri(format!("{ROOT}/patients?limit=100"));
    let request = headers
        .iter()
        .fold(request, |r, (k, v)| r.header(k.as_str(), v.as_str()));
    use tower::ServiceExt;
    let response = h
        .app
        .clone()
        .oneshot(request.body(axum::body::Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-encoding"], "gzip");
    assert_eq!(response.headers()["x-request-id"], "tablet-7.request_1");
    assert_eq!(response.headers()["cache-control"], "no-store");
    let injected = h
        .send(
            Method::GET,
            "/healthz",
            &[("X-Request-Id".into(), "bad id; drop".into())],
            None,
        )
        .await;
    assert_ne!(injected.headers["x-request-id"], "bad id; drop");
    assert_eq!(
        injected.body,
        json!({"status": "ok", "service": "facilityos_service"})
    );
    let ready = h.send(Method::GET, "/readyz", &[], None).await;
    assert_eq!(ready.status, StatusCode::OK, "{ready:?}");
    assert_eq!(ready.body["checks"]["database"], "ok");
    let stale = h.send(Method::GET, "/workerz", &[], None).await;
    assert_eq!(
        stale.status,
        StatusCode::SERVICE_UNAVAILABLE,
        "no worker heartbeat yet"
    );
    let invalid_limit = h.get("registrar", "/patients?limit=500").await;
    assert_eq!(invalid_limit.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        invalid_limit.body["detail"][0]["loc"],
        json!(["query", "limit"])
    );
    let unknown = h.get("registrar", "/no-such-route").await;
    assert_eq!(unknown.status, StatusCode::NOT_FOUND);
}

#[test]
fn duplicate_database_routes_and_shared_production_credentials_fail() {
    let mut tenants = BTreeMap::new();
    tenants.insert(
        "one".to_string(),
        "postgresql+asyncpg://a:x@localhost/db".to_string(),
    );
    tenants.insert(
        "two".to_string(),
        "postgresql+asyncpg://b:y@localhost/db".to_string(),
    );
    let shared = Settings::for_test(
        "postgresql+asyncpg://c:z@localhost/control",
        tenants,
        SECRET,
    );
    assert!(shared
        .validate()
        .unwrap_err()
        .contains("separate tenant database"));
    let mut production = Settings::for_test(
        "postgresql+asyncpg://same:x@localhost/control",
        [(
            "one".to_string(),
            "postgresql+asyncpg://same:y@localhost/clinical".to_string(),
        )]
        .into(),
        SECRET,
    );
    production.env = "production".into();
    production.signing_approval_reference = "INSTITUTION-1".into();
    assert!(production
        .validate()
        .unwrap_err()
        .contains("distinct database credentials"));
}

#[tokio::test]
async fn pool_routing_bounded_and_active_leases_not_evicted() {
    let pools = TenantPools::new(
        [
            (
                "one".to_string(),
                "postgres://u:p@127.0.0.1:1/one".to_string(),
            ),
            (
                "two".to_string(),
                "postgres://u:p@127.0.0.1:1/two".to_string(),
            ),
        ]
        .into(),
        1,
        300,
        2,
    );
    let held = pools.lease("one").unwrap();
    assert_eq!(
        pools.lease("two").err().and_then(|e| e.code()),
        Some("tenant_pool_busy")
    );
    assert_eq!(
        pools
            .lease("header-controlled-tenant")
            .err()
            .and_then(|e| e.code()),
        Some("required_authority_unavailable")
    );
    drop(held);
    let two = pools.lease("two").unwrap();
    assert_eq!(two.authority_id, "two");
    drop(two);
    pools.close().await;
}

#[tokio::test]
async fn outbox_retries_keep_envelope_id_and_do_not_hold_locks() {
    let h = Harness::new().await;
    h.register("EVENT", "Synthetic").await;
    let pool = h.tenant_pool();
    let sent = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let seen = sent.clone();
    let probe = pool.clone();
    assert!(publish_one(&pool, |envelope| async move {
        seen.lock().unwrap().push(envelope);
        // The claim is committed: another connection sees the lease while publishing.
        let leased: Option<String> = sqlx::query_scalar("SELECT lease_token FROM fos_outbox")
            .fetch_one(&probe)
            .await
            .unwrap();
        assert!(leased.is_some());
        Err("synthetic unavailable broker".to_string())
    })
    .await
    .unwrap());
    h.tenant_sql("UPDATE fos_outbox SET next_attempt_at = now() - interval '1 second'")
        .await;
    let seen = sent.clone();
    assert!(publish_one(&pool, |envelope| async move {
        seen.lock().unwrap().push(envelope);
        Ok(())
    })
    .await
    .unwrap());
    let sent = sent.lock().unwrap().clone();
    assert_eq!(sent[0], sent[1]);
    assert!(!sent[0].to_string().contains("display_name"));
    let (published, attempts): (Option<facilityos::Timestamp>, i32) =
        sqlx::query_as("SELECT published_at, attempts FROM fos_outbox")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert!(published.is_some() && attempts == 2);
    let (kind, body) = facilityos::infrastructure::outbox::domain_event_body(&sent[0]).unwrap();
    assert_eq!(kind, "medapp.facilityos.patient.register.v1");
    let event: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert!(event["time"].as_str().unwrap().ends_with('Z'));
}
