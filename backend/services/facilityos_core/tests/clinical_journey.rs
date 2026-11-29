//! Ports `test_clinical_journey.py` and `test_history_pagination.py`.
//!
//! Python monkeypatches (signer, clock) have no injection point in the Rust crate, so the
//! affected tests emulate them with the closest public seams (documented per test).

mod common;
use common::*;

use std::collections::BTreeSet;
use std::sync::Arc;

use axum::http::StatusCode;
use ed25519_dalek::SigningKey;
use facilityos::application::commands::{execute, run};
use facilityos::application::{catalog, queries};
use facilityos::domain::records::identifier;
use facilityos::infrastructure::security::Signer;
use facilityos::services::{Services, Workspace};
use facilityos::time::now;
use facilityos::AppResult;
use serde_json::{json, Value};

// --- helpers (the Python module-level helpers) -------------------------------------------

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

fn ids(items: &Value) -> Vec<String> {
    items
        .as_array()
        .expect("array")
        .iter()
        .map(|v| s(&v["id"]))
        .collect()
}

fn len(items: &Value) -> usize {
    items
        .as_array()
        .unwrap_or_else(|| panic!("expected an array, got {items}"))
        .len()
}

async fn count(h: &Harness, sql: &str) -> i64 {
    sqlx::query_scalar::<_, i64>(sql)
        .fetch_one(&h.tenant_pool())
        .await
        .unwrap()
}

async fn text(h: &Harness, sql: &str, id: &str) -> String {
    sqlx::query_scalar::<_, String>(sql)
        .bind(id)
        .fetch_one(&h.tenant_pool())
        .await
        .unwrap()
}

/// `(patient, visit, scope, encounter, draft)` resources.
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

fn sign_payload(frozen: &Value) -> Value {
    json!({"challenge": frozen["challenge"], "professional_confirmation": true})
}

async fn sign(h: &Harness, frozen: &Value, key: Option<&str>) -> AppResult<Value> {
    let key = key.map(str::to_string).unwrap_or_else(identifier);
    h.command_with_key(
        "clinician",
        "note.sign",
        sign_payload(frozen),
        Some(&s(&frozen["id"])),
        frozen["version"].as_i64(),
        &key,
    )
    .await
}

/// A command for `name` run against another composition of services (a swapped signer).
#[allow(clippy::too_many_arguments)]
async fn command_on(
    services: &Arc<Services>,
    h: &Harness,
    name: &str,
    action: &str,
    payload: Value,
    target: Option<&str>,
    version: Option<i64>,
    key: &str,
) -> AppResult<Value> {
    let command = catalog::build(action, key, &payload, target, version.map(|v| v as i32))?;
    let ws = Workspace::new(Arc::clone(services), h.actors[name].clone())?;
    run(&ws, command).await
}

fn iso_now() -> String {
    now().isoformat()
}

fn synthetic_institutional(approval: &str) -> Signer {
    Signer::Institutional {
        key: Box::new(SigningKey::from_bytes(&[7u8; 32])),
        key_id: "synthetic-test-key".into(),
        approval_reference: approval.into(),
    }
}

// --- test_clinical_journey.py ----------------------------------------------------------

#[tokio::test]
async fn unlinked_walkin_to_signed_outcome_and_owned_followup() {
    let h = Harness::new().await;
    let (patient, visit, _scope, _encounter, draft) = journey(&h).await;
    let visit_id = s(&visit["id"]);
    ok(h.command(
        "nurse",
        "observation.record",
        json!({"concept": "temperature", "value": "36.8", "unit": "Cel", "effective_at": iso_now()}),
        Some(&visit_id),
        Some(2),
    )
    .await);
    let frozen = intent(&h, &draft).await;
    let response = ok(sign(&h, &frozen, Some("signed-once")).await);
    assert_eq!(response, ok(sign(&h, &frozen, Some("signed-once")).await));
    assert_eq!(response["resource"]["content"], draft["content"]);
    assert_eq!(
        response["resource"]["signing_scheme"],
        "synthetic_test_attestation"
    );
    let task = ok(h
        .command(
            "clinician",
            "task.create",
            json!({"title": "Review continuing care", "due_at": iso_now_plus(24 * 60)}),
            Some(&visit_id),
            Some(2),
        )
        .await);
    let completed = ok(h
        .command(
            "clinician",
            "visit.complete",
            json!({"disposition": "Synthetic completed care with owned follow-up"}),
            Some(&visit_id),
            Some(2),
        )
        .await);
    assert_eq!(completed["resource"]["status"], "completed");
    assert_eq!(s(&task["resource"]["owner_id"]), h.id("clinician"));
    let chart = ok(queries::chart(&h.workspace("clinician"), &s(&patient["id"]), None).await);
    assert_eq!(len(&chart["signed_notes"]), 1);
    assert_eq!(len(&chart["observations"]), 1);
    let work = ok(queries::work(&h.workspace("clinician"), None, 20).await);
    assert_eq!(work["items"][0]["id"], task["resource"]["id"]);
    let receipts = count(&h, "SELECT count(*) FROM fos_receipt").await;
    assert_eq!(
        receipts,
        count(
            &h,
            "SELECT count(*) FROM fos_audit WHERE NOT action LIKE 'query.%'"
        )
        .await
    );
    assert_eq!(receipts, count(&h, "SELECT count(*) FROM fos_outbox").await);
}

#[tokio::test]
async fn scope_filters_direct_chart_and_operation_replay() {
    let h = Harness::new().await;
    let (patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let patient_id = s(&patient["id"]);
    assert_eq!(
        ok(queries::patients(&h.workspace("cover"), None, 20).await)["items"],
        json!([])
    );
    assert_eq!(
        code(&queries::chart(&h.workspace("cover"), &patient_id, None).await),
        Some("resource_unavailable")
    );
    assert_eq!(
        code(&queries::chart(&h.workspace("administrator"), &patient_id, None).await),
        Some("action_disallowed")
    );
    let nurse_chart = ok(queries::chart(&h.workspace("nurse"), &patient_id, None).await);
    assert_eq!(nurse_chart["drafts"], json!([]));
    let frozen = intent(&h, &draft).await;
    let receipt = ok(sign(&h, &frozen, Some("replay-revoked")).await);
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET active = FALSE, version = 2 WHERE id = '{}'",
        h.id("clinician")
    ))
    .await;
    assert_eq!(
        code(&sign(&h, &frozen, Some("replay-revoked")).await),
        Some("membership_inactive")
    );
    assert_eq!(
        code(&queries::operation(&h.workspace("clinician"), &s(&receipt["operation_id"])).await),
        Some("membership_inactive")
    );
}

async fn sign_finalization_rejects_changed_review_context(change: &str) {
    let h = Harness::new().await;
    let (_patient, visit, _scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    match change {
        "draft" => {
            ok(h.command(
                "clinician",
                "note.update",
                json!({"content": "Changed after review"}),
                Some(&s(&draft["id"])),
                Some(1),
            )
            .await);
        }
        "observation" => {
            ok(h.command(
                "nurse",
                "observation.record",
                json!({"concept": "temperature", "value": "37", "unit": "Cel", "effective_at": iso_now()}),
                Some(&s(&visit["id"])),
                Some(2),
            )
            .await);
        }
        _ => {
            h.tenant_sql(&format!(
                "UPDATE fos_membership SET version = 2, credential_version = 'synthetic-v2' WHERE id = '{}'",
                h.id("clinician")
            ))
            .await;
        }
    }
    assert_eq!(
        code(&sign(&h, &frozen, None).await),
        Some("sign_context_changed")
    );
    assert_eq!(count(&h, "SELECT count(*) FROM fos_signed_note").await, 0);
    assert_eq!(
        text(
            &h,
            "SELECT status FROM fos_draft WHERE id = $1",
            &s(&draft["id"])
        )
        .await,
        "draft"
    );
}

#[tokio::test]
async fn sign_finalization_rejects_changed_review_context_draft() {
    sign_finalization_rejects_changed_review_context("draft").await;
}

#[tokio::test]
async fn sign_finalization_rejects_changed_review_context_observation() {
    sign_finalization_rejects_changed_review_context("observation").await;
}

#[tokio::test]
async fn sign_finalization_rejects_changed_review_context_credential() {
    sign_finalization_rejects_changed_review_context("credential").await;
}

/// Python wraps `signer.sign` to revoke the membership (in its own transaction) during
/// key I/O. The Rust `Signer` is a closed enum with no hook, so this replays the steps of
/// `commands::run` with the revocation at the signer call.
#[tokio::test]
async fn signer_io_outside_transaction_and_final_revocation() {
    let h = Harness::new().await;
    let (_patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    let ws = h.workspace("clinician");
    let target = s(&frozen["id"]);
    let mut command = catalog::build(
        "note.sign",
        &identifier(),
        &sign_payload(&frozen),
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
    // signing_then_revoke: revoke in a separate transaction, then the original signer.
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET active = FALSE WHERE id = '{}'",
        h.id("clinician")
    ))
    .await;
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
async fn handoff_atomic_owner_change_and_stale_offer() {
    let h = Harness::new().await;
    let (patient, visit, scope, _encounter, draft) = journey(&h).await;
    let patient_id = s(&patient["id"]);
    let frozen = intent(&h, &draft).await;
    ok(sign(&h, &frozen, None).await);
    let task = ok(h
        .command(
            "clinician",
            "task.create",
            json!({"title": "Owned follow-up", "due_at": iso_now()}),
            Some(&s(&visit["id"])),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let offered = ok(h
        .command(
            "clinician",
            "handoff.offer",
            json!({"receiver_id": h.id("cover"), "summary": "Synthetic summary"}),
            Some(&s(&scope["id"])),
            Some(1),
        )
        .await)["resource"]
        .clone();
    assert_eq!(
        ok(queries::patients(&h.workspace("cover"), None, 20).await)["items"],
        json!([])
    );
    let accepted = ok(h
        .command_with_key(
            "cover",
            "handoff.accept",
            json!({}),
            Some(&s(&offered["id"])),
            Some(1),
            "accept-once",
        )
        .await);
    assert_eq!(
        accepted,
        ok(h.command_with_key(
            "cover",
            "handoff.accept",
            json!({}),
            Some(&s(&offered["id"])),
            Some(1),
            "accept-once"
        )
        .await)
    );
    assert_eq!(
        text(
            &h,
            "SELECT holder_id FROM fos_scope WHERE id = $1",
            &s(&scope["id"])
        )
        .await,
        h.id("cover")
    );
    assert_eq!(
        text(
            &h,
            "SELECT owner_id FROM fos_task WHERE id = $1",
            &s(&task["id"])
        )
        .await,
        h.id("cover")
    );
    assert_eq!(
        code(&queries::chart(&h.workspace("clinician"), &patient_id, None).await),
        Some("resource_unavailable")
    );
    assert_eq!(
        ok(queries::chart(&h.workspace("cover"), &patient_id, None).await)["patient"]["id"],
        patient["id"]
    );
}

#[tokio::test]
async fn exact_payload_idempotency_and_version_conflict() {
    let h = Harness::new().await;
    let first = ok(h
        .command_with_key(
            "registrar",
            "patient.register",
            json!({"mrn": "SAME", "display_name": "Synthetic"}),
            None,
            None,
            "same",
        )
        .await);
    assert_eq!(
        first,
        ok(h.command_with_key(
            "registrar",
            "patient.register",
            json!({"mrn": "SAME", "display_name": "Synthetic"}),
            None,
            None,
            "same"
        )
        .await)
    );
    let changed = h
        .command_with_key(
            "registrar",
            "patient.register",
            json!({"mrn": "SAME", "display_name": "Changed"}),
            None,
            None,
            "same",
        )
        .await;
    assert_eq!(code(&changed), Some("idempotency_payload_conflict"));
    let (_patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let stale = h
        .command(
            "clinician",
            "note.update",
            json!({"content": "Changed"}),
            Some(&s(&draft["id"])),
            Some(99),
        )
        .await;
    assert_eq!(code(&stale), Some("version_conflict"));
}

#[tokio::test]
async fn receipt_requires_original_visit_scope_even_with_another_visit() {
    let h = Harness::new().await;
    let (patient, _visit, scope, _encounter, draft) = journey(&h).await;
    let patient_id = s(&patient["id"]);
    let frozen = intent(&h, &draft).await;
    let signed = ok(sign(&h, &frozen, Some("original-sign")).await);
    let other_visit = ok(h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": patient_id, "service": "outpatient", "reason": "Later visit"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    ok(h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("clinician")}),
        Some(&s(&other_visit["id"])),
        Some(1),
    )
    .await);
    let offered = ok(h
        .command(
            "clinician",
            "handoff.offer",
            json!({"receiver_id": h.id("cover"), "summary": "Transfer first visit"}),
            Some(&s(&scope["id"])),
            Some(1),
        )
        .await)["resource"]
        .clone();
    ok(h.command(
        "cover",
        "handoff.accept",
        json!({}),
        Some(&s(&offered["id"])),
        Some(1),
    )
    .await);
    let chart = ok(queries::chart(&h.workspace("clinician"), &patient_id, None).await);
    assert_eq!(ids(&chart["visits"]), vec![s(&other_visit["id"])]);
    assert_eq!(chart["signed_notes"], json!([]));
    assert_eq!(
        code(&queries::operation(&h.workspace("clinician"), &s(&signed["operation_id"])).await),
        Some("resource_unavailable")
    );
}

#[tokio::test]
async fn task_retry_and_receipt_follow_current_owner() {
    let h = Harness::new().await;
    let (_patient, visit, _scope, _encounter, _draft) = journey(&h).await;
    let task = ok(h
        .command(
            "clinician",
            "task.create",
            json!({"title": "Owned task", "due_at": iso_now()}),
            Some(&s(&visit["id"])),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let task_id = s(&task["id"]);
    let result = ok(h
        .command_with_key(
            "clinician",
            "task.complete",
            json!({"evidence": "Synthetic evidence"}),
            Some(&task_id),
            Some(1),
            "complete-once",
        )
        .await);
    // Administrative reassignment must revoke access to the old evidence receipt.
    h.tenant_sql(&format!(
        "UPDATE fos_task SET owner_id = '{}' WHERE id = '{}'",
        h.id("cover"),
        task_id
    ))
    .await;
    let retry = h
        .command_with_key(
            "clinician",
            "task.complete",
            json!({"evidence": "Synthetic evidence"}),
            Some(&task_id),
            Some(1),
            "complete-once",
        )
        .await;
    assert_eq!(code(&retry), Some("resource_unavailable"));
    assert_eq!(
        code(&queries::operation(&h.workspace("clinician"), &s(&result["operation_id"])).await),
        Some("resource_unavailable")
    );
}

/// Python mutates `signer.approval_reference` in place. The Rust synthetic signer has a
/// fixed approval, so the harness uses an institutional signer (synthetic key id and
/// approval) and the "mutated" signer is a second composition over the same databases
/// with only the approval reference changed.
#[tokio::test]
async fn signing_review_binds_institutional_approval_and_key() {
    let h = Harness::with_signer(synthetic_institutional("SYNTHETIC_TEST_ONLY")).await;
    let (_patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    let changed = Services::with_signer(
        h.services.settings.clone(),
        synthetic_institutional("SYNTHETIC_CHANGED_APPROVAL"),
    )
    .unwrap();
    let stale = command_on(
        &changed,
        &h,
        "clinician",
        "note.sign",
        sign_payload(&frozen),
        Some(&s(&frozen["id"])),
        frozen["version"].as_i64(),
        &identifier(),
    )
    .await;
    assert_eq!(code(&stale), Some("signing_authority_changed"));
    let fresh = ok(command_on(
        &changed,
        &h,
        "clinician",
        "note.freeze",
        json!({}),
        Some(&s(&draft["id"])),
        draft["version"].as_i64(),
        &identifier(),
    )
    .await)["resource"]
        .clone();
    let note = ok(command_on(
        &changed,
        &h,
        "clinician",
        "note.sign",
        sign_payload(&fresh),
        Some(&s(&fresh["id"])),
        fresh["version"].as_i64(),
        &identifier(),
    )
    .await)["resource"]
        .clone();
    assert_eq!(
        note["signing_approval_reference"],
        "SYNTHETIC_CHANGED_APPROVAL"
    );
    assert_eq!(note["signing_key_id"], frozen["signing_key_id"]);
    changed.close().await;
}

/// Python replaces `signer.sign` with a raising stub; here the retry runs against a
/// composition whose signer is the fail-closed `Signer::Unavailable`.
#[tokio::test]
async fn signed_receipt_recovers_when_the_signer_is_unavailable() {
    let h = Harness::new().await;
    let (_patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    let committed = ok(sign(&h, &frozen, Some("recover-without-key-service")).await);
    let unavailable =
        Services::with_signer(h.services.settings.clone(), Signer::Unavailable).unwrap();
    let replay = command_on(
        &unavailable,
        &h,
        "clinician",
        "note.sign",
        sign_payload(&frozen),
        Some(&s(&frozen["id"])),
        frozen["version"].as_i64(),
        "recover-without-key-service",
    )
    .await;
    assert_eq!(committed, ok(replay));
    unavailable.close().await;
}

#[tokio::test]
async fn handoff_does_not_orphan_unfinished_documentation() {
    let h = Harness::new().await;
    let (_patient, _visit, scope, _encounter, _draft) = journey(&h).await;
    let offer = h
        .command(
            "clinician",
            "handoff.offer",
            json!({"receiver_id": h.id("cover"), "summary": "Premature transfer"}),
            Some(&s(&scope["id"])),
            Some(1),
        )
        .await;
    assert_eq!(code(&offer), Some("handoff_documentation_required"));
    assert_eq!(
        text(
            &h,
            "SELECT holder_id FROM fos_scope WHERE id = $1",
            &s(&scope["id"])
        )
        .await,
        h.id("clinician")
    );
}

#[tokio::test]
async fn completed_tasks_do_not_keep_a_transferred_chart_or_receipt_visible() {
    let h = Harness::new().await;
    let (patient, visit, scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    ok(sign(&h, &frozen, None).await);
    let task = ok(h
        .command(
            "clinician",
            "task.create",
            json!({"title": "Already completed work", "due_at": iso_now()}),
            Some(&s(&visit["id"])),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let completed = ok(h
        .command_with_key(
            "clinician",
            "task.complete",
            json!({"evidence": "Synthetic completion"}),
            Some(&s(&task["id"])),
            Some(1),
            "complete-before-transfer",
        )
        .await);
    let offered = ok(h
        .command(
            "clinician",
            "handoff.offer",
            json!({"receiver_id": h.id("cover"), "summary": "Completed documentation"}),
            Some(&s(&scope["id"])),
            Some(1),
        )
        .await)["resource"]
        .clone();
    ok(h.command(
        "cover",
        "handoff.accept",
        json!({}),
        Some(&s(&offered["id"])),
        Some(1),
    )
    .await);
    assert_eq!(
        code(&queries::chart(&h.workspace("clinician"), &s(&patient["id"]), None).await),
        Some("resource_unavailable")
    );
    assert_eq!(
        code(&queries::operation(&h.workspace("clinician"), &s(&completed["operation_id"])).await),
        Some("resource_unavailable")
    );
}

/// Python monkeypatches the command boundary's clock (first read: now, second read after
/// the locks: now + 2h). Rust's clock is not injectable, so this produces a real lock
/// wait instead: another transaction holds the patient row lock while the clinician's
/// eligibility lapses, and the command must recheck eligibility after acquiring it.
#[tokio::test]
async fn eligibility_is_rechecked_after_lock_wait_before_effect() {
    let h = Harness::new().await;
    let (patient, visit, _scope, _encounter, _draft) = journey(&h).await;
    let pool = h.tenant_pool();
    let mut blocker = pool.begin().await.unwrap();
    sqlx::query("SELECT id FROM fos_patient WHERE id = $1 FOR UPDATE")
        .bind(s(&patient["id"]))
        .execute(&mut *blocker)
        .await
        .unwrap();
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET eligible_until = now() + interval '2 seconds' WHERE id = '{}'",
        h.id("clinician")
    ))
    .await;
    let visit_id = s(&visit["id"]);
    let started = std::time::Instant::now();
    let (result, _) = tokio::join!(
        async {
            let result = h
                .command(
                    "clinician",
                    "task.create",
                    json!({"title": "Past eligibility", "due_at": iso_now()}),
                    Some(&visit_id),
                    Some(2),
                )
                .await;
            // Not vacuous: the first (pre-lock) eligibility check passed and the command waited.
            assert!(
                started.elapsed() >= std::time::Duration::from_secs(3),
                "the command did not wait on the patient lock"
            );
            result
        },
        async {
            tokio::time::sleep(std::time::Duration::from_secs(4)).await;
            blocker.rollback().await.unwrap();
        }
    );
    assert_eq!(
        code(&result),
        Some("professional_eligibility_unavailable"),
        "{:?}",
        result.as_ref().ok()
    );
    assert_eq!(count(&h, "SELECT count(*) FROM fos_task").await, 0);
}

#[tokio::test]
async fn complete_requires_signed_docs_and_preserves_amendment() {
    let h = Harness::new().await;
    let (patient, visit, _scope, encounter, draft) = journey(&h).await;
    let early = h
        .command(
            "clinician",
            "visit.complete",
            json!({"disposition": "Done"}),
            Some(&s(&visit["id"])),
            Some(2),
        )
        .await;
    assert_eq!(code(&early), Some("signed_documentation_required"));
    let frozen = intent(&h, &draft).await;
    let first = ok(sign(&h, &frozen, None).await)["resource"].clone();
    let amendment = ok(h
        .command(
            "clinician",
            "note.edit",
            json!({"content": "Linked correction", "amends_id": first["id"]}),
            Some(&s(&encounter["id"])),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let frozen = intent(&h, &amendment).await;
    let second = ok(sign(&h, &frozen, None).await)["resource"].clone();
    assert_eq!(second["amends_id"], first["id"]);
    let chart = ok(queries::chart(&h.workspace("clinician"), &s(&patient["id"]), None).await);
    assert_eq!(len(&chart["signed_notes"]), 2);
}

#[tokio::test]
async fn cross_patient_amendment_cannot_create_chart_record() {
    let h = Harness::new().await;
    let (_patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    let first = ok(sign(&h, &frozen, None).await)["resource"].clone();
    let other = ok(h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "OTHER", "display_name": "Other synthetic"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let v = ok(h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": other["id"], "service": "outpatient", "reason": "Other"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    ok(h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("clinician")}),
        Some(&s(&v["id"])),
        Some(1),
    )
    .await);
    let e = ok(h
        .command(
            "clinician",
            "encounter.start",
            json!({}),
            Some(&s(&v["id"])),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let wrong = h
        .command(
            "clinician",
            "note.edit",
            json!({"content": "Wrong chart", "amends_id": first["id"]}),
            Some(&s(&e["id"])),
            Some(1),
        )
        .await;
    assert_eq!(code(&wrong), Some("patient_context_mismatch"));
}

#[tokio::test]
async fn postgres_concurrent_duplicate_patient_has_one_effect() {
    let h = Harness::new().await;
    let submit = || {
        h.command_with_key(
            "registrar",
            "patient.register",
            json!({"mrn": "CONCURRENT", "display_name": "Synthetic"}),
            None,
            None,
            "concurrent",
        )
    };
    let (a, b) = tokio::join!(submit(), submit());
    assert_eq!(ok(a), ok(b));
    assert_eq!(count(&h, "SELECT count(*) FROM fos_receipt").await, 1);
}

#[tokio::test]
async fn postgres_sign_intent_race_issues_once() {
    let h = Harness::new().await;
    let (_patient, _visit, _scope, _encounter, draft) = journey(&h).await;
    let frozen = intent(&h, &draft).await;
    let (a, b) = tokio::join!(
        sign(&h, &frozen, Some("race-a")),
        sign(&h, &frozen, Some("race-b"))
    );
    let rule_violations = [&a, &b].iter().filter(|r| code(r).is_some()).count();
    assert_eq!(rule_violations, 1, "{:?} {:?}", code(&a), code(&b));
    assert_eq!(count(&h, "SELECT count(*) FROM fos_signed_note").await, 1);
}

// --- test_history_pagination.py --------------------------------------------------------

async fn owned_visits(h: &Harness, count: usize) -> (Value, Vec<String>) {
    let patient = ok(h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "HIST-1", "display_name": "History Person"}),
            None,
            None,
        )
        .await)["resource"]
        .clone();
    let mut visits = Vec::new();
    for _ in 0..count {
        let visit = ok(h
            .command(
                "registrar",
                "visit.create",
                json!({"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic arrival"}),
                None,
                None,
            )
            .await)["resource"]
            .clone();
        ok(h.command(
            "registrar",
            "visit.assign",
            json!({"receiver_id": h.id("clinician")}),
            Some(&s(&visit["id"])),
            Some(1),
        )
        .await);
        visits.push(s(&visit["id"]));
    }
    (patient, visits)
}

async fn observe(h: &Harness, visit_id: &str, value: &str) {
    ok(h.command(
        "clinician",
        "observation.record",
        json!({"concept": "heart_rate", "value": value, "unit": "/min", "effective_at": iso_now()}),
        Some(visit_id),
        Some(2),
    )
    .await);
}

fn values(items: &Value) -> Vec<String> {
    items
        .as_array()
        .expect("array")
        .iter()
        .map(|o| s(&o["value"]))
        .collect()
}

#[tokio::test]
async fn chart_loads_one_visit_and_pages_older_visits() {
    let h = Harness::new().await;
    let page = queries::VISIT_PAGE;
    let (patient, visits) = owned_visits(&h, page + 3).await;
    let patient_id = s(&patient["id"]);
    let (oldest, newest) = (visits[0].clone(), visits[visits.len() - 1].clone());
    observe(&h, &oldest, "61").await;
    observe(&h, &newest, "99").await;
    let ws = h.workspace("clinician");
    let chart = ok(queries::chart(&ws, &patient_id, None).await);
    assert_eq!(s(&chart["visit_id"]), newest);
    let reversed: Vec<String> = visits.iter().rev().cloned().collect();
    assert_eq!(ids(&chart["visits"]), reversed[..page].to_vec());
    assert_eq!(values(&chart["observations"]), vec!["99"]);
    let scope_visits: BTreeSet<String> = chart["scopes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|sc| s(&sc["visit_id"]))
        .collect();
    assert_eq!(scope_visits, BTreeSet::from([newest.clone()]));
    let cursor = chart["visits_next_cursor"].as_str().map(str::to_string);
    let earlier = ok(queries::visits(&ws, &patient_id, cursor.as_deref(), 10).await);
    let first_three: Vec<String> = visits[..3].iter().rev().cloned().collect();
    assert_eq!(ids(&earlier["items"]), first_three);
    assert!(earlier["next_cursor"].is_null());
    // An older visit beyond the first page stays selectable and brings only its own records.
    let old = ok(queries::chart(&ws, &patient_id, Some(&oldest)).await);
    assert!(
        s(&old["visit_id"]) == oldest && values(&old["observations"]) == vec!["61"],
        "{old}"
    );
    let old_ids = ids(&old["visits"]);
    assert!(
        old_ids.last() == Some(&oldest) && old_ids.len() == page + 1,
        "{old_ids:?}"
    );
    assert_eq!(
        code(&queries::visits(&ws, &patient_id, Some("bad"), 10).await),
        Some("invalid_cursor")
    );
}

#[tokio::test]
async fn selected_visit_must_be_authorized_for_the_same_patient() {
    let h = Harness::new().await;
    let (patient, visit, _scope, _encounter, _draft) = journey(&h).await;
    let (patient_id, visit_id) = (s(&patient["id"]), s(&visit["id"]));
    let (_other, other_visits) = owned_visits(&h, 1).await;
    let ws = h.workspace("clinician");
    assert_eq!(
        s(&ok(queries::chart(&ws, &patient_id, Some(&visit_id)).await)["visit_id"]),
        visit_id
    );
    // Another patient's visit, or a visit outside the reader's scope, selects nothing.
    assert_eq!(
        code(&queries::chart(&ws, &patient_id, Some(&other_visits[0])).await),
        Some("resource_unavailable")
    );
    assert_eq!(
        code(&queries::chart(&h.workspace("cover"), &patient_id, Some(&visit_id)).await),
        Some("resource_unavailable")
    );
    let response = h
        .get(
            "clinician",
            &format!("/patients/{patient_id}/chart?visit=not-a-visit"),
        )
        .await;
    assert_eq!(
        response.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "{response:?}"
    );
    let response = h
        .get(
            "clinician",
            &format!("/patients/{patient_id}/chart?visit={visit_id}"),
        )
        .await;
    assert!(
        response.status == StatusCode::OK && response.body["visits_next_cursor"].is_null(),
        "{response:?}"
    );
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(t) => !t.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(o) => !o.is_empty(),
    }
}

#[tokio::test]
async fn roster_pages_and_filters_by_service() {
    let h = Harness::new().await;
    let ws = h.workspace("registrar");
    let both = BTreeSet::from([h.id("clinician"), h.id("cover")]);
    let first = ok(queries::roster(&ws, None, None, 1).await);
    let after = first["next_cursor"].as_str().map(str::to_string);
    let second = ok(queries::roster(&ws, None, after.as_deref(), 1).await);
    let mut seen: BTreeSet<String> = ids(&first["items"]).into_iter().collect();
    seen.extend(ids(&second["items"]));
    assert_eq!(seen, both);
    assert!(
        second["next_cursor"].is_null() && truthy(&first["services"]),
        "{first} {second}"
    );
    assert_eq!(
        ok(queries::roster(&ws, Some("dental"), None, 100).await)["items"],
        json!([])
    );
    let outpatient: BTreeSet<String> =
        ids(&ok(queries::roster(&ws, Some("outpatient"), None, 100).await)["items"])
            .into_iter()
            .collect();
    assert_eq!(outpatient, both);
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET on_duty = FALSE WHERE id = '{}'",
        h.id("cover")
    ))
    .await;
    let response = h.get("registrar", "/workforce?limit=5").await;
    assert_eq!(
        ids(&response.body["items"]),
        vec![h.id("clinician")],
        "{response:?}"
    );
    assert_eq!(
        h.get("registrar", "/workforce?limit=500").await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}
