//! Ports `test_administration.py` and `test_account_erasure.py`.
//!
//! Python monkeypatches with no Rust injection point are emulated with the closest public
//! seams (documented per test).

mod common;
use common::*;

use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::Duration;

use axum::http::{Method, StatusCode};
use ed25519_dalek::pkcs8::{EncodePrivateKey, EncodePublicKey};
use ed25519_dalek::SigningKey;
use facilityos::application::commands::execute;
use facilityos::application::erasure::{erased_subject, DELETED_NAME, ERASURE_ACTOR};
use facilityos::application::{administration, catalog, frontdoor, queries};
use facilityos::domain::administration::{CredentialReview, Unit};
use facilityos::domain::escalation::Notification;
use facilityos::domain::policies::role_actions;
use facilityos::domain::records::{identifier, Membership};
use facilityos::infrastructure::security::{issue_access_token, issue_service_token, Signer};
use facilityos::infrastructure::timers::expire_due_members;
use facilityos::services::Services;
use facilityos::time::now;
use facilityos::AppResult;
use hmac::{Hmac, Mac};
use jsonwebtoken::{Algorithm, EncodingKey, Header};
use serde_json::{json, Value};
use sha2::Sha256;

// --- helpers -------------------------------------------------------------------------

fn s(v: &Value) -> String {
    v.as_str()
        .unwrap_or_else(|| panic!("expected a string, got {v}"))
        .to_string()
}

fn ok(result: AppResult<Value>) -> Value {
    match result {
        Ok(v) => v,
        Err(e) => panic!("unexpected error: {:?} {:?}", e.code(), e),
    }
}

fn sorted_actions(role: &str) -> Vec<String> {
    let mut actions: Vec<String> = role_actions(role).iter().map(|a| a.to_string()).collect();
    actions.sort();
    actions
}

fn unix(offset_seconds: i64) -> i64 {
    chrono::Utc::now().timestamp() + offset_seconds
}

/// The `issuer` fixture: a pinned Ed25519 eligibility issuer with kid `test`.
struct Issuer {
    key: EncodingKey,
    public_pem: String,
}

impl Issuer {
    fn new() -> Issuer {
        let signing = SigningKey::from_bytes(&rand::random::<[u8; 32]>());
        let der = signing.to_pkcs8_der().expect("pkcs8");
        let public_pem = signing
            .verifying_key()
            .to_public_key_pem(ed25519_dalek::pkcs8::spki::der::pem::LineEnding::LF)
            .expect("public pem");
        Issuer {
            key: EncodingKey::from_ed_der(der.as_bytes()),
            public_pem,
        }
    }

    /// `issuer.assertion(member, **override)`: `member` is a membership JSON object.
    fn assertion(&self, member: &Value, overrides: Value) -> String {
        let role = s(&member["role"]);
        let mut claims = json!({
            "iss": "medapp.provider-network",
            "aud": "medapp.facilityos.eligibility",
            "iat": unix(0),
            "nbf": unix(0),
            "exp": unix(3600),
            "sub": member["subject"],
            "facility_id": member["facility_id"],
            "role": role,
            "service": member["service"],
            "practitioner_id": identifier(),
            "reference": "SYNTHETIC-EVIDENCE",
            "sequence": 1,
            "status": "active",
            "actions": sorted_actions(&role),
        });
        for (k, v) in overrides.as_object().cloned().unwrap_or_default() {
            claims[k] = v;
        }
        let mut header = Header::new(Algorithm::EdDSA);
        header.kid = Some("test".into());
        jsonwebtoken::encode(&header, &claims, &self.key).expect("encode assertion")
    }
}

async fn issuer_harness() -> (Harness, Issuer) {
    let issuer = Issuer::new();
    let pem = issuer.public_pem.clone();
    let h = Harness::build(Signer::Synthetic, move |s| {
        s.eligibility_public_keys = [("test".to_string(), pem)].into();
    })
    .await;
    (h, issuer)
}

fn member_json(m: &Membership) -> Value {
    serde_json::to_value(m).unwrap()
}

async fn invite(h: &Harness, role: &str) -> Value {
    ok(h.command(
        "administrator",
        "member.invite",
        json!({
            "subject": identifier(),
            "display_name": "Synthetic invitee",
            "role": role,
            "service": "outpatient",
            "expires_at": now().plus_minutes(2 * 24 * 60).isoformat(),
        }),
        None,
        None,
    )
    .await)["resource"]
        .clone()
}

fn bearer(token: &str) -> Vec<(String, String)> {
    vec![("Authorization".to_string(), format!("Bearer {token}"))]
}

async fn invited_session(h: &Harness, member: &Value) -> Vec<(String, String)> {
    let token = issue_access_token(
        &s(&member["subject"]),
        "patient",
        SECRET,
        "medapp.platform",
        "medapp",
        Some(&identifier()),
        15,
    );
    let mut auth = bearer(&token);
    let grants = h
        .send(Method::GET, &format!("{ROOT}/contexts"), &auth, None)
        .await;
    assert_eq!(grants.status, StatusCode::OK, "{grants:?}");
    let grant = s(&grants.body["items"][0]["id"]);
    let choice = h
        .send(
            Method::POST,
            &format!("{ROOT}/contexts"),
            &auth,
            Some(json!({"grant_id": grant})),
        )
        .await;
    assert_eq!(choice.status, StatusCode::OK, "{choice:?}");
    auth.push(("X-Facility-Context".into(), s(&choice.body["handle"])));
    auth
}

async fn respond(
    h: &Harness,
    member: &Value,
    headers: &[(String, String)],
    accept: bool,
    key: &str,
) -> Response {
    let mut headers = headers.to_vec();
    headers.push(("Idempotency-Key".into(), key.into()));
    headers.push((
        "If-Match".into(),
        member["version"].as_i64().unwrap().to_string(),
    ));
    h.send(
        Method::POST,
        &format!("{ROOT}/members/{}/respond", s(&member["id"])),
        &headers,
        Some(json!({"accept": accept})),
    )
    .await
}

async fn get_with(h: &Harness, headers: &[(String, String)], path: &str) -> Response {
    h.send(Method::GET, &format!("{ROOT}{path}"), headers, None)
        .await
}

async fn tenant_count(h: &Harness, sql: &str, bind: &str) -> i64 {
    sqlx::query_scalar::<_, i64>(sql)
        .bind(bind)
        .fetch_one(&h.tenant_pool())
        .await
        .unwrap()
}

async fn control_count(h: &Harness, sql: &str, bind: &str) -> i64 {
    sqlx::query_scalar::<_, i64>(sql)
        .bind(bind)
        .fetch_one(&h.services.control)
        .await
        .unwrap()
}

async fn membership(h: &Harness, id: &str) -> Membership {
    let mut uow = h.uow().await;
    let m: Membership = uow.get(id).await.unwrap();
    uow.commit().await.unwrap();
    m
}

/// `(patient, visit, scope, encounter, draft)` resources (test_clinical_journey.journey).
async fn journey(h: &Harness) -> (Value, Value, Value, Value, Value) {
    let patient = ok(h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "TEST-1", "display_name": "Synthetic Patient"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let visit = ok(h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let visit_id = s(&visit["id"]);
    let scope = ok(h
        .command(
            "registrar",
            "visit.assign",
            json!({"receiver_id": h.id("clinician")}),
            Some(&visit_id),
            Some(1),
        )
        .await)["resource"]
        .clone();
    let encounter = ok(h
        .command(
            "clinician",
            "encounter.start",
            json!({}),
            Some(&visit_id),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let draft = ok(h
        .command(
            "clinician",
            "note.edit",
            json!({"content": "Synthetic reviewed documentation"}),
            Some(&s(&encounter["id"])),
            Some(1),
        )
        .await)["resource"]
        .clone();
    (patient, visit, scope, encounter, draft)
}

async fn intent(h: &Harness, draft: &Value) -> Value {
    ok(h.command(
        "clinician",
        "note.freeze",
        json!({}),
        Some(&s(&draft["id"])),
        draft["version"].as_i64(),
    )
    .await)["resource"]
        .clone()
}

// --- test_administration.py ------------------------------------------------------------

#[tokio::test]
async fn invitation_acceptance_subject_binding_and_no_implicit_clinical_access() {
    let (h, _issuer) = issuer_harness().await;
    let member = invite(&h, "clinician").await;
    let headers = invited_session(&h, &member).await;
    assert_eq!(
        get_with(&h, &headers, "/patients").await.status,
        StatusCode::FORBIDDEN
    );
    let wrong = respond(&h, &member, &h.headers("registrar"), true, "accept").await;
    assert_eq!(wrong.status, StatusCode::NOT_FOUND, "{wrong:?}");
    let accepted = respond(&h, &member, &headers, true, "accept").await;
    assert_eq!(accepted.status, StatusCode::OK, "{accepted:?}");
    assert_eq!(accepted.body["resource"]["on_duty"], json!(false));
    assert_eq!(accepted.body["resource"]["privileges"], json!([]));
    assert_eq!(
        respond(&h, &member, &headers, true, "accept").await.body,
        accepted.body
    );
    assert_eq!(
        respond(&h, &member, &headers, false, "accept").await.status,
        StatusCode::CONFLICT
    );
    assert_eq!(
        get_with(&h, &headers, "/patients").await.status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        get_with(&h, &headers, "/administration/members")
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    // Context discovery is retryable and never duplicates a membership/grant.
    assert_eq!(
        get_with(&h, &headers, "/contexts").await.status,
        StatusCode::OK
    );
}

#[tokio::test]
async fn expired_and_declined_invitations_cannot_activate() {
    let (h, _issuer) = issuer_harness().await;
    let member = invite(&h, "clinician").await;
    let headers = invited_session(&h, &member).await;
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET invitation_expires_at = now() - interval '1 second' WHERE id = '{}'",
        s(&member["id"])
    ))
    .await;
    let expired = respond(&h, &member, &headers, true, "accept").await;
    assert_eq!(expired.status, StatusCode::FORBIDDEN, "{expired:?}");
    let contexts = get_with(&h, &headers, "/contexts").await;
    assert_eq!(contexts.body["items"], json!([]), "{contexts:?}");
    let other = invite(&h, "registrar").await;
    let other_headers = invited_session(&h, &other).await;
    let declined = respond(&h, &other, &other_headers, false, "accept").await;
    assert_eq!(declined.status, StatusCode::OK, "{declined:?}");
    assert_eq!(
        get_with(&h, &other_headers, "/patients").await.status,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn independent_credential_review_privilege_ceiling_and_duty() {
    let (h, issuer) = issuer_harness().await;
    let member = invite(&h, "clinician").await;
    let headers = invited_session(&h, &member).await;
    let accepted = respond(&h, &member, &headers, true, "accept").await;
    let member = accepted.body["resource"].clone();
    let id = s(&member["id"]);
    let version = member["version"].as_i64();
    let result = h
        .command(
            "administrator",
            "member.privileges",
            json!({"privileges": ["note.sign"], "reason": "Synthetic"}),
            Some(&id),
            version,
        )
        .await;
    assert_eq!(code(&result), Some("reviewed_credential_required"));
    let body = json!({
        "assertion": issuer.assertion(&member, json!({})),
        "evidence_reference": "private-evidence-reference",
        "decision": "approved",
        "reason": "Independent review",
    });
    assert_eq!(
        code(
            &h.command(
                "administrator",
                "member.review",
                body.clone(),
                Some(&id),
                version
            )
            .await
        ),
        Some("action_disallowed")
    );
    let result = ok(h
        .command(
            "credential_reviewer",
            "member.review",
            body.clone(),
            Some(&id),
            version,
        )
        .await);
    assert!(result["resource"].get("assertion").is_none());
    assert_eq!(
        result["resource"]["eligibility_snapshot"]["key_id"],
        json!("test")
    );
    assert_eq!(
        result["resource"]["eligibility_snapshot"]["subject"],
        member["subject"]
    );
    let updated = membership(&h, &id).await;
    assert!(
        updated.privileges.is_empty() && !updated.on_duty,
        "{updated:?}"
    );
    let stale = h
        .command(
            "credential_reviewer",
            "member.review",
            body.clone(),
            Some(&id),
            Some(updated.version as i64),
        )
        .await;
    assert_eq!(code(&stale), Some("credential_version_stale"));
    let granted = ok(h
        .command(
            "administrator",
            "member.privileges",
            json!({"privileges": sorted_actions("clinician"), "reason": "Approved local scope"}),
            Some(&id),
            Some(updated.version as i64),
        )
        .await)["resource"]
        .clone();
    let long = h
        .command(
            "administrator",
            "member.duty",
            json!({"on_duty": true, "until": iso_now_plus(3 * 24 * 60), "reason": "Duty"}),
            Some(&id),
            granted["version"].as_i64(),
        )
        .await;
    assert_eq!(code(&long), Some("reviewed_credential_required"));
    ok(h.command(
        "administrator",
        "member.duty",
        json!({"on_duty": true, "until": iso_now_plus(30), "reason": "Duty"}),
        Some(&id),
        granted["version"].as_i64(),
    )
    .await);
    let patients = get_with(&h, &headers, "/patients").await;
    assert_eq!(patients.status, StatusCode::OK, "{patients:?}");
    let receipts: Vec<String> = sqlx::query_scalar("SELECT response::text FROM fos_receipt")
        .fetch_all(&h.tenant_pool())
        .await
        .unwrap();
    let assertion = s(&body["assertion"]);
    assert!(receipts.iter().all(|r| !r.contains(&assertion)));
}

#[tokio::test]
async fn assertion_signature_bindings_versions_and_self_review() {
    let (h, issuer) = issuer_harness().await;
    let m = h.member("clinician").clone();
    let member = member_json(&m);
    let base = json!({"evidence_reference": "private-reference", "decision": "approved", "reason": "Review"});
    let with = |assertion: String| {
        let mut body = base.clone();
        body["assertion"] = json!(assertion);
        body
    };
    for claims in [
        json!({"sub": identifier()}),
        json!({"facility_id": identifier()}),
        json!({"service": "another"}),
        json!({"role": "nurse"}),
    ] {
        let result = h
            .command(
                "credential_reviewer",
                "member.review",
                with(issuer.assertion(&member, claims.clone())),
                Some(&m.id),
                Some(m.version as i64),
            )
            .await;
        assert_eq!(
            code(&result),
            Some("credential_binding_mismatch"),
            "{claims}"
        );
    }
    for claims in [
        json!({"exp": unix(-1)}),
        json!({"aud": "wrong"}),
        json!({"iss": "wrong"}),
        json!({"exp": unix(3 * 24 * 3600)}),
    ] {
        let verified = h
            .services
            .eligibility
            .verify(&issuer.assertion(&member, claims.clone()));
        assert!(
            matches!(verified, Err(ref e) if e.code().is_some()),
            "{claims}: {verified:?}"
        );
    }
    let mut header = Header::new(Algorithm::HS256);
    header.kid = Some("test".into());
    let forged = jsonwebtoken::encode(
        &header,
        &json!({"sub": m.subject}),
        &EncodingKey::from_secret(b"untrusted-test-only-key-at-least-32-bytes"),
    )
    .unwrap();
    let verified = h.services.eligibility.verify(&forged);
    assert!(
        matches!(verified, Err(ref e) if e.code().is_some()),
        "{verified:?}"
    );
    let suspended = h
        .command(
            "credential_reviewer",
            "member.review",
            with(issuer.assertion(&member, json!({"status": "suspended"}))),
            Some(&m.id),
            Some(m.version as i64),
        )
        .await;
    assert_eq!(code(&suspended), Some("credential_not_active"));
    // A second membership of the same human must not bypass self-administration.
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET subject = '{}' WHERE id = '{}'",
        h.member("credential_reviewer").subject,
        m.id
    ))
    .await;
    let own = h
        .command(
            "credential_reviewer",
            "member.review",
            with(issuer.assertion(&member, json!({}))),
            Some(&m.id),
            Some(m.version as i64),
        )
        .await;
    assert_eq!(code(&own), Some("self_administration_disallowed"));
}

#[tokio::test]
async fn suspension_revokes_live_context_and_keeps_open_work_until_acceptance() {
    let h = Harness::new().await;
    let (patient, visit, _scope, _encounter, _draft) = journey(&h).await;
    let visit_id = s(&visit["id"]);
    let patient_id = s(&patient["id"]);
    ok(h.command(
        "clinician",
        "task.create",
        json!({"title": "Review result", "due_at": iso_now_plus(60)}),
        Some(&visit_id),
        Some(2),
    )
    .await);
    let member = h.member("clinician").clone();
    ok(h.command(
        "administrator",
        "member.status",
        json!({"status": "suspended", "reason": "Immediate access restriction"}),
        Some(&member.id),
        Some(member.version as i64),
    )
    .await);
    assert_eq!(
        h.get("clinician", &format!("/patients/{patient_id}/chart"))
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    let cases = ok(administration::coverage(&h.workspace("cover"), None, 30).await);
    let case = cases["items"][0].clone();
    assert!(
        case["scope_count"] == json!(1) && case["task_count"] == json!(1),
        "{case}"
    );
    assert!(case.get("patient_id").is_none());
    let case_id = s(&case["id"]);
    let accepted = ok(h
        .command_with_key(
            "cover",
            "coverage.accept",
            json!({}),
            Some(&case_id),
            case["version"].as_i64(),
            "coverage",
        )
        .await);
    assert_eq!(
        ok(h.command_with_key(
            "cover",
            "coverage.accept",
            json!({}),
            Some(&case_id),
            case["version"].as_i64(),
            "coverage"
        )
        .await),
        accepted
    );
    let chart = ok(queries::chart(&h.workspace("cover"), &patient_id, None).await);
    assert_eq!(
        chart["drafts"][0]["status"],
        json!("retained_after_reassignment")
    );
    assert_eq!(chart["encounters"][0]["status"], json!("interrupted"));
    assert_eq!(chart["tasks"][0]["owner_id"], json!(h.id("cover")));
    assert_eq!(chart["scopes"][0]["holder_id"], json!(h.id("cover")));
    let complete = h
        .command(
            "cover",
            "visit.complete",
            json!({"disposition": "Done"}),
            Some(&visit_id),
            Some(2),
        )
        .await;
    assert_eq!(code(&complete), Some("signed_documentation_required"));
    assert_eq!(
        ok(administration::coverage(&h.workspace("cover"), None, 30).await)["items"],
        json!([])
    );
}

#[tokio::test]
async fn status_self_change_termination_and_last_admin_are_guarded() {
    let h = Harness::new().await;
    let admin = h.id("administrator");
    let own = h
        .command(
            "administrator",
            "member.status",
            json!({"status": "terminated", "reason": "Testing"}),
            Some(&admin),
            Some(1),
        )
        .await;
    assert_eq!(code(&own), Some("self_administration_disallowed"));
    let m = h.id("clinician");
    ok(h.command(
        "administrator",
        "member.status",
        json!({"status": "terminated", "reason": "Departure"}),
        Some(&m),
        Some(1),
    )
    .await);
    let restore = h
        .command(
            "administrator",
            "member.status",
            json!({"status": "active", "reason": "Restore"}),
            Some(&m),
            Some(2),
        )
        .await;
    assert_eq!(code(&restore), Some("invalid_membership_transition"));
    assert_eq!(
        h.get("administrator", "/patients").await.status,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn expiry_timer_retains_coverage_once_and_runtime_denies_before_timer() {
    let h = Harness::new().await;
    journey(&h).await;
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET duty_until = now() - interval '1 second' WHERE id = '{}'",
        h.id("clinician")
    ))
    .await;
    assert_eq!(
        h.get("clinician", "/patients").await.status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        expire_due_members(&h.tenant_pool(), AUTHORITY)
            .await
            .unwrap(),
        1
    );
    assert_eq!(
        expire_due_members(&h.tenant_pool(), AUTHORITY)
            .await
            .unwrap(),
        0
    );
    let cases = ok(administration::coverage(&h.workspace("administrator"), None, 30).await);
    assert_eq!(cases["items"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn configuration_versions_service_guards_and_cross_facility_denial() {
    let h = Harness::new().await;
    let config = ok(administration::configuration(&h.workspace("administrator")).await);
    let service = config["services"][0].clone();
    let unit_id = s(&service["unit_id"]);
    // Python's direct command skips the pydantic `ServiceUpdate` model, whose limit fields
    // are required; Rust validates direct commands, so they are sent unchanged here.
    let deactivate = h
        .command(
            "administrator",
            "service.update",
            json!({
                "display_name": "Outpatient", "unit_id": unit_id, "active": false,
                "waiting_limits": service["waiting_limits"], "queue_capacity": service["queue_capacity"],
                "clinician_capacity": service["clinician_capacity"], "escalation_lead_id": service["escalation_lead_id"],
                "escalation_after_minutes": service["escalation_after_minutes"],
                "result_limit_minutes": service["result_limit_minutes"],
            }),
            Some(&s(&service["id"])),
            Some(1),
        )
        .await;
    assert_eq!(
        code(&deactivate),
        Some("service_has_duty_holders"),
        "{deactivate:?}"
    );
    let unit_off = h
        .command(
            "administrator",
            "unit.update",
            json!({"display_name": "General", "active": false}),
            Some(&unit_id),
            Some(1),
        )
        .await;
    assert_eq!(code(&unit_off), Some("unit_has_active_services"));
    let unit = ok(h
        .command(
            "administrator",
            "unit.create",
            json!({"code": "unit2", "display_name": "Second location"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let unit2 = s(&unit["id"]);
    ok(h.command(
        "administrator",
        "unit.update",
        json!({"display_name": "New name", "active": true}),
        Some(&unit2),
        Some(1),
    )
    .await);
    let stale = h
        .command(
            "administrator",
            "unit.update",
            json!({"display_name": "Stale name", "active": true}),
            Some(&unit2),
            Some(1),
        )
        .await;
    assert_eq!(code(&stale), Some("version_conflict"));
    let alien = Unit {
        facility_id: identifier(),
        code: "alien".into(),
        display_name: "Other facility".into(),
        ..Default::default()
    };
    let mut uow = h.uow().await;
    uow.insert(&alien).await.unwrap();
    uow.commit().await.unwrap();
    let cross = h
        .command(
            "administrator",
            "service.create",
            json!({"code": "alien", "display_name": "Cross facility", "unit_id": alien.id}),
            None,
            None,
        )
        .await;
    assert_eq!(code(&cross), Some("resource_unavailable"));
}

/// Python wraps `signer.sign` to pause inside key I/O while an administrator suspends the
/// clinician. The Rust `Signer` is a closed enum with no hook, so this replays the steps of
/// `commands::run` with the suspension at the signer call.
#[tokio::test]
async fn signing_rechecks_suspension_after_external_signer() {
    let h = Harness::new().await;
    let (_, _, _, _, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    let ws = h.workspace("clinician");
    let target = s(&frozen["id"]);
    let mut command = catalog::build(
        "note.sign",
        &identifier(),
        &json!({"challenge": frozen["challenge"], "professional_confirmation": true}),
        Some(&target),
        frozen["version"].as_i64().map(|v| v as i32),
    )
    .unwrap();
    let receipt = execute(
        &ws.services,
        ws.pool(),
        ws.subject.as_deref(),
        &ws.actor,
        &command,
        true,
    )
    .await
    .unwrap();
    assert!(receipt.is_none());
    let hash = queries::signing_material(&ws, "note.sign", "sign_intent", &target)
        .await
        .unwrap();
    // `entered` — the signer is now "in key I/O".
    ok(h.command(
        "administrator",
        "member.status",
        json!({"status": "suspended", "reason": "Immediate restriction"}),
        Some(&h.id("clinician")),
        Some(1),
    )
    .await);
    // `release` — the signer returns.
    command.signature = Some(ws.services.signer.sign(&hash).unwrap());
    let result = execute(
        &ws.services,
        ws.pool(),
        ws.subject.as_deref(),
        &ws.actor,
        &command,
        false,
    )
    .await;
    assert_eq!(
        result.as_ref().err().and_then(|e| e.code()),
        Some("membership_inactive"),
        "{:?}",
        result.ok()
    );
}

#[tokio::test]
async fn administration_http_contract_and_service_scoped_nursing() {
    let h = Harness::new().await;
    let response = h
        .mutate(
            Method::POST,
            "administrator",
            "/administration/units",
            "http-unit",
            None,
            json!({"code": "remote", "display_name": "Remote unit"}),
        )
        .await;
    assert_eq!(response.status, StatusCode::CREATED, "{response:?}");
    let unit = response.body["resource"].clone();
    let patch = h
        .mutate(
            Method::PATCH,
            "administrator",
            &format!("/administration/units/{}", s(&unit["id"])),
            "http-unit",
            None,
            json!({"display_name": "Changed", "active": true}),
        )
        .await;
    assert_eq!(patch.status, StatusCode::PRECONDITION_REQUIRED, "{patch:?}");
    let bad = h
        .mutate(
            Method::POST,
            "administrator",
            "/administration/members",
            "http-unit",
            None,
            json!({
                "subject": identifier(),
                "display_name": "Test",
                "role": "superuser",
                "service": "outpatient",
                "expires_at": iso_now_plus(24 * 60),
            }),
        )
        .await;
    assert_eq!(bad.status, StatusCode::UNPROCESSABLE_ENTITY, "{bad:?}");
    let patient = ok(h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "OTHER", "display_name": "Synthetic other service"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    ok(h.command(
        "administrator",
        "service.create",
        json!({"code": "other", "display_name": "Other service", "unit_id": unit["id"]}),
        None,
        None,
    )
    .await);
    let visit = ok(h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": patient["id"], "service": "other", "reason": "Synthetic"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let listed = h.get("nurse", "/patients").await;
    assert_eq!(listed.body["items"], json!([]), "{listed:?}");
    let response = h
        .mutate(
            Method::POST,
            "nurse",
            &format!("/visits/{}/observations", s(&visit["id"])),
            "wrong-service",
            Some(1),
            json!({"concept": "heart_rate", "unit": "/min", "value": "72", "effective_at": now().isoformat()}),
        )
        .await;
    assert_eq!(response.status, StatusCode::NOT_FOUND, "{response:?}");
    let roster = h.get("registrar", "/workforce").await;
    let codes: BTreeSet<String> = roster.body["services"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s_| s(&s_["code"]))
        .collect();
    assert_eq!(
        codes,
        ["outpatient", "other", "laboratory"]
            .iter()
            .map(|c| c.to_string())
            .collect()
    );
}

#[tokio::test]
async fn revocation_serializes_with_pending_assignment() {
    let h = Harness::new().await;
    let patient = h.register("RACE", "Synthetic").await["resource"].clone();
    let visit = ok(h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let visit_id = s(&visit["id"]);
    let mut uow = h.uow().await;
    uow.check_authority(&h.actors["administrator"])
        .await
        .unwrap();
    uow.lock_facility(&h.actors["administrator"].facility_id, true)
        .await
        .unwrap();
    let assigning = h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("clinician")}),
        Some(&visit_id),
        Some(1),
    );
    tokio::pin!(assigning);
    let early = tokio::time::timeout(Duration::from_millis(50), &mut assigning).await;
    assert!(
        early.is_err(),
        "the assignment waits for the facility lock: {:?}",
        early.ok().map(|r| r.map_err(|e| e.code()))
    );
    let mut member: Membership = uow.get(&h.id("clinician")).await.unwrap();
    member.active = false;
    member.status = "suspended".into();
    uow.change(&mut member).await.unwrap();
    uow.commit().await.unwrap();
    let result = tokio::time::timeout(Duration::from_secs(5), assigning)
        .await
        .expect("assignment finishes");
    assert_eq!(
        code(&result),
        Some("professional_eligibility_unavailable"),
        "{:?}",
        result.ok()
    );
}

#[tokio::test]
async fn credential_renewal_preserves_current_duty_but_restriction_creates_coverage() {
    let (h, issuer) = issuer_harness().await;
    journey(&h).await;
    let original = h.member("clinician").clone();
    let member = member_json(&original);
    let id = original.id.clone();
    let body = json!({
        "assertion": issuer.assertion(&member, json!({})),
        "evidence_reference": "private-reference",
        "decision": "approved",
        "reason": "Credential renewal",
    });
    ok(h.command(
        "credential_reviewer",
        "member.review",
        body.clone(),
        Some(&id),
        Some(1),
    )
    .await);
    let updated = membership(&h, &id).await;
    assert!(updated.on_duty, "{updated:?}");
    assert!(
        updated.duty_until.is_some()
            && original.eligible_until.is_some()
            && updated.duty_until <= original.eligible_until,
        "{:?} vs {:?}",
        updated.duty_until,
        original.eligible_until
    );
    assert_eq!(
        ok(administration::coverage(&h.workspace("administrator"), None, 30).await)["items"],
        json!([])
    );
    let restricted = issuer.assertion(
        &member,
        json!({"sequence": 2, "practitioner_id": updated.practitioner_id, "actions": ["chart.read"]}),
    );
    let mut restricted_body = body.clone();
    restricted_body["assertion"] = json!(restricted);
    ok(h.command(
        "credential_reviewer",
        "member.review",
        restricted_body,
        Some(&id),
        Some(2),
    )
    .await);
    let cases = ok(administration::coverage(&h.workspace("administrator"), None, 30).await);
    assert_eq!(cases["items"].as_array().unwrap().len(), 1, "{cases}");
    assert_eq!(
        h.get("clinician", "/patients").await.status,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn review_history_pages_do_not_repeat_or_drop_evidence() {
    let h = Harness::new().await;
    let member = h.member("clinician").clone();
    let mut uow = h.uow().await;
    for sequence in 0..3 {
        uow.insert(&CredentialReview {
            facility_id: member.facility_id.clone(),
            membership_id: member.id.clone(),
            reviewer_id: h.id("credential_reviewer"),
            evidence_reference: "synthetic".into(),
            decision: "rejected".into(),
            reason: "Synthetic record".into(),
            assertion_hash: "0".repeat(64),
            issuer: "synthetic".into(),
            sequence: sequence + 1,
            reviewed_at: now(),
            ..Default::default()
        })
        .await
        .unwrap();
    }
    uow.commit().await.unwrap();
    let ws = h.workspace("administrator");
    let first = ok(administration::detail(&ws, &member.id, None, 2).await);
    let cursor = first["reviews_next_cursor"].as_str().map(str::to_string);
    let second = ok(administration::detail(&ws, &member.id, cursor.as_deref(), 2).await);
    let ids: Vec<String> = first["reviews"]
        .as_array()
        .unwrap()
        .iter()
        .chain(second["reviews"].as_array().unwrap())
        .map(|r| s(&r["id"]))
        .collect();
    let unique: BTreeSet<&String> = ids.iter().collect();
    assert!(ids.len() == unique.len() && ids.len() == 3, "{ids:?}");
    assert_eq!(second["reviews_next_cursor"], Value::Null);
}

// --- test_account_erasure.py -----------------------------------------------------------

const REQUEST_ID_HEADER: &str = "X-MedApp-Deletion-Request";

fn purge_path(subject: &str) -> String {
    format!("/internal/accounts/{subject}/purge")
}

fn service(name: &str) -> Vec<(String, String)> {
    bearer(&issue_service_token(
        name,
        SECRET,
        "medapp.platform",
        "medapp",
    ))
}

async fn purge(h: &Harness, subject: &str, extra: &[(String, String)]) -> Response {
    h.send(Method::POST, &purge_path(subject), extra, None)
        .await
}

fn normal_id(value: &str) -> String {
    uuid::Uuid::parse_str(value)
        .map(|u| u.to_string())
        .unwrap_or_else(|_| panic!("not a UUID: {value}"))
}

/// `shared.erasure.verify_receipt`: the verified claims, or a panic naming what is wrong.
fn verify_receipt(
    receipt: &Value,
    participant: &str,
    subject_id: &str,
    request_id: &str,
    secret: &str,
) -> Value {
    let claims = receipt
        .get("claims")
        .filter(|c| c.is_object())
        .expect("receipt_malformed");
    let signature = receipt
        .get("signature")
        .and_then(Value::as_str)
        .expect("receipt_malformed");
    let mut key = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    key.update(format!("medapp.deletion-receipt.v1:{participant}").as_bytes());
    let derived = key.finalize().into_bytes();
    let mut mac = Hmac::<Sha256>::new_from_slice(&derived).unwrap();
    mac.update(facilityos::canonical::canonical(claims).as_bytes());
    assert_eq!(
        hex::encode(mac.finalize().into_bytes()),
        signature,
        "receipt_signature_invalid"
    );
    assert!(
        claims["v"] == json!(1) && claims["participant"] == json!(participant),
        "receipt_participant_mismatch"
    );
    assert_eq!(
        claims["subject_id"],
        json!(normal_id(subject_id)),
        "receipt_account_mismatch"
    );
    assert_eq!(
        claims["request_id"],
        json!(normal_id(request_id)),
        "receipt_request_mismatch"
    );
    assert!(
        claims["state"] == json!("completed") && claims["fenced"] == json!(true),
        "receipt_not_completed"
    );
    assert!(claims["deleted"].is_object(), "receipt_malformed");
    claims.clone()
}

#[tokio::test]
async fn purge_deidentifies_the_member_and_answers_a_receipt() {
    let h = Harness::new().await;
    let (_patient, visit, _scope, _encounter, _draft) = journey(&h).await;
    ok(h.command(
        "clinician",
        "task.create",
        json!({"title": "Review result", "due_at": iso_now_plus(60)}),
        Some(&s(&visit["id"])),
        Some(2),
    )
    .await);
    let member = h.member("clinician").clone();
    let mut uow = h.uow().await;
    uow.insert(&Notification {
        facility_id: member.facility_id.clone(),
        recipient_id: member.id.clone(),
        category: "task_overdue".into(),
        service: "outpatient".into(),
        reference_kind: "task".into(),
        reference_id: identifier(),
        created_at: now(),
        ..Default::default()
    })
    .await
    .unwrap();
    uow.commit().await.unwrap();
    // Python's harness shares one database: the link attempt lives in the control store here.
    h.control_sql(&format!(
        "INSERT INTO fos_link_attempt (subject, attempts, window_started_at) VALUES ('{}', 1, now())",
        member.subject
    ))
    .await;
    let audit_by_actor = "SELECT count(*) FROM fos_audit WHERE actor = $1";
    let before_audit = tenant_count(&h, audit_by_actor, &member.subject).await;
    assert!(before_audit > 0);

    let request_id = uuid::Uuid::new_v4().to_string();
    let mut headers = service("user_service");
    headers.push((REQUEST_ID_HEADER.into(), request_id.clone()));
    let response = purge(&h, &member.subject, &headers).await;
    assert_eq!(response.status, StatusCode::OK, "{response:?}");
    let body = response.body.clone();
    assert!(
        body["user_id"] == json!(member.subject) && body["request_id"] == json!(request_id),
        "{body}"
    );
    let claims = verify_receipt(
        &body["receipt"],
        "facilityos_service",
        &member.subject,
        &request_id,
        SECRET,
    );
    assert_eq!(claims["deleted"], body["deleted"]);
    let deleted = &body["deleted"];
    assert_eq!(deleted["memberships_deidentified"], json!(1), "{deleted}");
    assert!(
        deleted["context_grants"] == json!(1)
            && deleted["facility_contexts"].as_i64().unwrap_or(0) >= 1,
        "{deleted}"
    );
    assert!(
        deleted["link_attempts"] == json!(1) && deleted["notifications"] == json!(1),
        "{deleted}"
    );
    let categories: BTreeSet<String> = claims["retained"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| s(&r["category"]))
        .collect();
    assert!(
        categories.contains("erasure_fence") && categories.contains("immutable_clinical_audit"),
        "{categories:?}"
    );

    // `is_fenced`: Python's single store; here both the control and the clinical store.
    let fenced = "SELECT count(*) FROM erasure_fences WHERE subject_id = $1";
    assert_eq!(control_count(&h, fenced, &member.subject).await, 1);
    assert_eq!(tenant_count(&h, fenced, &member.subject).await, 1);
    let row = membership(&h, &member.id).await;
    // Kept for the clinical evidence that points at it, without the person.
    assert!(
        row.subject == erased_subject(&member.id) && row.display_name == DELETED_NAME,
        "{row:?}"
    );
    assert!(
        row.practitioner_id.is_none() && row.credential_reference.is_none(),
        "{row:?}"
    );
    assert!(
        !row.active && !row.on_duty && row.privileges.is_empty(),
        "{row:?}"
    );
    assert_eq!(
        (row.status.as_str(), row.status_reason.as_str()),
        ("terminated", "account_erased")
    );
    for table in [
        "fos_context_grant",
        "fos_facility_context",
        "fos_link_attempt",
    ] {
        let sql = format!("SELECT count(*) FROM {table} WHERE subject = $1");
        assert_eq!(control_count(&h, &sql, &member.subject).await, 0, "{table}");
    }
    assert_eq!(
        tenant_count(
            &h,
            "SELECT count(*) FROM fos_membership WHERE subject = $1",
            &member.subject
        )
        .await,
        0
    );
    // The facility sees the erasure in its audit, by a neutral actor.
    let erased: Vec<(String, String)> = sqlx::query_as(
        "SELECT actor, resource_id FROM fos_audit WHERE action = 'membership.erase'",
    )
    .fetch_all(&h.tenant_pool())
    .await
    .unwrap();
    assert_eq!(erased, vec![(ERASURE_ACTOR.to_string(), member.id.clone())]);
    // The clinical audit of what the member did is immutable evidence: kept as recorded.
    assert_eq!(
        tenant_count(&h, audit_by_actor, &member.subject).await,
        before_audit
    );
    // Open work went to a coverage case, as on any termination.
    let cases = ok(administration::coverage(&h.workspace("cover"), None, 30).await);
    assert!(
        !cases["items"].as_array().unwrap().is_empty()
            && cases["items"][0]["task_count"] == json!(1),
        "{cases}"
    );

    let again = purge(&h, &member.subject, &service("user_service")).await;
    assert_eq!(again.status, StatusCode::OK, "{again:?}");
    let values: BTreeSet<String> = again.body["deleted"]
        .as_object()
        .unwrap()
        .values()
        .map(|v| v.to_string())
        .collect();
    assert_eq!(values, ["0".to_string()].into_iter().collect(), "{again:?}");
}

/// test_front_door.register + test_account_erasure.linked_holder.
async fn linked_holder(h: &Harness) -> (String, Value) {
    let patient = ok(h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "E-1", "display_name": "Linked Person", "date_of_birth": "1990-01-01"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let requested = ok(h
        .command(
            "registrar",
            "link.request",
            json!({}),
            Some(&s(&patient["id"])),
            Some(1),
        )
        .await);
    let code = s(&requested["link_code"]);
    let holder = uuid::Uuid::new_v4().to_string();
    let token = issue_access_token(
        &holder,
        "patient",
        SECRET,
        "medapp.platform",
        "medapp",
        None,
        15,
    );
    let done = h
        .send(
            Method::POST,
            &format!("{ROOT}/me/links/confirm"),
            &bearer(&token),
            Some(json!({"code": code})),
        )
        .await;
    assert_eq!(done.status, StatusCode::OK, "{done:?}");
    (holder, patient)
}

#[tokio::test]
async fn purge_ends_the_holders_patient_link() {
    let h = Harness::new().await;
    let (holder, patient) = linked_holder(&h).await;
    let response = purge(&h, &holder, &service("user_service")).await;
    assert_eq!(response.status, StatusCode::OK, "{response:?}");
    assert_eq!(response.body["deleted"]["patient_links_ended"], json!(1));
    let link: (String, Option<String>, Option<String>) = sqlx::query_as(
        "SELECT status, medapp_subject, ended_by FROM fos_patient_link WHERE patient_id = $1",
    )
    .bind(s(&patient["id"]))
    .fetch_one(&h.tenant_pool())
    .await
    .unwrap();
    assert_eq!(
        link,
        (
            "ended".to_string(),
            None,
            Some("account_erasure".to_string())
        )
    );
    let detail = ok(frontdoor::identity(&h.workspace("registrar"), &s(&patient["id"])).await);
    let statuses: Vec<String> = detail["links"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| s(&e["status"]))
        .collect();
    assert_eq!(statuses, vec!["ended".to_string()]);
}

#[tokio::test]
async fn after_the_purge_the_old_token_and_context_are_refused() {
    let h = Harness::new().await;
    let member = h.member("nurse").clone();
    let old_context = h.headers("nurse");
    assert_eq!(
        get_with(&h, &old_context, "/contexts").await.status,
        StatusCode::OK
    );
    assert_eq!(
        purge(&h, &member.subject, &service("user_service"))
            .await
            .status,
        StatusCode::OK
    );

    // The access token is still unexpired; FacilityOS refuses it everywhere.
    let listed = get_with(&h, &old_context, "/contexts").await;
    assert!(
        listed.status == StatusCode::UNAUTHORIZED
            && listed.body["detail"] == json!("account_erased"),
        "{listed:?}"
    );
    let queue = get_with(&h, &old_context, "/queue").await;
    assert_eq!(queue.status, StatusCode::UNAUTHORIZED, "{queue:?}");
    let linked = get_with(&h, &old_context, "/me/links").await;
    assert_eq!(linked.status, StatusCode::UNAUTHORIZED, "{linked:?}");

    // An administrator cannot invite the erased account back by its old id.
    let invited = h
        .command(
            "administrator",
            "member.invite",
            json!({
                "subject": member.subject,
                "display_name": "Returning nurse",
                "role": "nurse",
                "service": "outpatient",
                "expires_at": now().plus_minutes(2 * 24 * 60).isoformat(),
            }),
            None,
            None,
        )
        .await;
    assert_eq!(
        code(&invited),
        Some("invitee_unavailable"),
        "{:?}",
        invited.ok()
    );
    assert_eq!(
        tenant_count(
            &h,
            "SELECT count(*) FROM fos_membership WHERE subject = $1",
            &member.subject
        )
        .await,
        0
    );
}

#[tokio::test]
async fn only_user_service_may_purge() {
    let h = Harness::new().await;
    let member = h.member("registrar").clone();
    let user = issue_access_token(
        &member.subject,
        "admin",
        SECRET,
        "medapp.platform",
        "medapp",
        None,
        15,
    );
    assert_eq!(
        purge(&h, &member.subject, &[]).await.status,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        purge(&h, &member.subject, &bearer(&user)).await.status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        purge(&h, &member.subject, &service("hms_service"))
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        tenant_count(
            &h,
            "SELECT count(*) FROM fos_membership WHERE subject = $1",
            &member.subject
        )
        .await,
        1
    );
}

/// Python swaps `services.tenants` for a pool whose `lease` raises. `Services.tenants` is not
/// swappable in Rust, so the broken call goes through a second composition (same control
/// store and settings) whose clinical authority routes to an unreachable database.
#[tokio::test]
async fn an_unreachable_clinical_store_is_503_without_receipt() {
    let h = Harness::new().await;
    let mut settings = h.services.settings.clone();
    settings.tenant_databases = [(
        AUTHORITY.to_string(),
        "postgres://nobody:nothing@127.0.0.1:1/unreachable".to_string(),
    )]
    .into();
    let broken = Services::with_signer(settings, Signer::Synthetic).expect("services");
    let broken_app = facilityos::api::app(Arc::clone(&broken));
    let member = h.member("registrar").clone();
    let response = {
        use http_body_util::BodyExt;
        use tower::ServiceExt;
        let mut request = axum::http::Request::builder()
            .method(Method::POST)
            .uri(purge_path(&member.subject));
        for (k, v) in service("user_service") {
            request = request.header(k, v);
        }
        let reply = broken_app
            .oneshot(request.body(axum::body::Body::empty()).unwrap())
            .await
            .unwrap();
        let status = reply.status();
        let bytes = reply.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null),
        )
    };
    broken.close().await;
    assert!(
        response.0 == StatusCode::SERVICE_UNAVAILABLE && response.1.get("receipt").is_none(),
        "{response:?}"
    );
    assert_eq!(response.1["code"], json!("PURGE_INCOMPLETE"));
    // The retry finishes the clinical store.
    let retry = purge(&h, &member.subject, &service("user_service")).await;
    assert!(
        retry.status == StatusCode::OK
            && retry.body["deleted"]["memberships_deidentified"] == json!(1),
        "{retry:?}"
    );
}
