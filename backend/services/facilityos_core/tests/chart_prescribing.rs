//! Ports `test_structured_chart.py`, `test_prescribing.py` and `test_medication_knowledge.py`.

mod common;
use common::*;

use std::sync::{Arc, Mutex};

use axum::http::{HeaderMap, Method, StatusCode};
use facilityos::application::{catalog, chart as chart_app, queries};
use facilityos::domain::chart::Allergy;
use facilityos::domain::prescribing::{name_matches, words, IssuedPrescription};
use facilityos::domain::records::{identifier, ToSql};
use facilityos::infrastructure::medication_knowledge::MedicationKnowledge;
use facilityos::time::now;
use facilityos::AppResult;
use serde_json::{json, Map, Value};

// --- shared journey (test_clinical_journey.py) ------------------------------------------

struct Journey {
    patient: Value,
    visit: Value,
    scope: Value,
    encounter: Value,
    draft: Value,
}

async fn journey(h: &Harness) -> Journey {
    let patient = h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "TEST-1", "display_name": "Synthetic Patient"}),
            None,
            None,
        )
        .await
        .unwrap()["resource"]
        .clone();
    let visit = h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": patient["id"], "service": "outpatient", "reason": "Synthetic"}),
            None,
            None,
        )
        .await
        .unwrap()["resource"]
        .clone();
    let scope = h
        .command(
            "registrar",
            "visit.assign",
            json!({"receiver_id": h.id("clinician")}),
            Some(sid(&visit)),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    let encounter = h
        .command(
            "clinician",
            "encounter.start",
            json!({}),
            Some(sid(&visit)),
            Some(2),
        )
        .await
        .unwrap()["resource"]
        .clone();
    let draft = h
        .command(
            "clinician",
            "note.edit",
            json!({"content": "Synthetic reviewed documentation"}),
            Some(sid(&encounter)),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    Journey {
        patient,
        visit,
        scope,
        encounter,
        draft,
    }
}

fn sid(v: &Value) -> &str {
    v["id"].as_str().expect("id")
}

async fn intent(h: &Harness, draft: &Value) -> Value {
    h.command(
        "clinician",
        "note.freeze",
        json!({}),
        Some(sid(draft)),
        draft["version"].as_i64(),
    )
    .await
    .unwrap()["resource"]
        .clone()
}

async fn sign(h: &Harness, frozen: &Value) -> AppResult<Value> {
    h.command(
        "clinician",
        "note.sign",
        json!({"challenge": frozen["challenge"], "professional_confirmation": true}),
        Some(sid(frozen)),
        frozen["version"].as_i64(),
    )
    .await
}

#[track_caller]
fn expect_code(result: &AppResult<Value>, expected: &str) {
    assert_eq!(
        code(result),
        Some(expected),
        "expected {expected}, got {:?}",
        result.as_ref().map(|_| "Ok").map_err(|e| e.to_string())
    );
}

// --- structured chart helpers -------------------------------------------------------------

fn extra(kind: &str) -> Value {
    match kind {
        "allergy" => json!({"reaction": "Synthetic reported rash", "severity": "unknown"}),
        "medication" => json!({"dose": "Unknown", "route": "Unknown", "frequency": "Unknown"}),
        "history" => json!({"category": "medical", "detail": "Synthetic patient account"}),
        "condition" => json!({"classification": "problem"}),
        _ => unreachable!(),
    }
}

fn merge(base: Value, changes: Value) -> Value {
    let mut base: Map<String, Value> = base.as_object().unwrap().clone();
    for (k, v) in changes.as_object().unwrap() {
        base.insert(k.clone(), v.clone());
    }
    Value::Object(base)
}

fn payload(kind: &str, changes: Value) -> Value {
    let base = json!({
        "label": format!("Synthetic {kind}"),
        "source": "patient",
        "source_detail": "Patient interview",
        "effective_at": iso_now_minus(1),
    });
    merge(merge(base, extra(kind)), changes)
}

async fn record(
    h: &Harness,
    visit: &Value,
    kind: &str,
    role: &str,
    data: Option<Value>,
    key: Option<&str>,
) -> AppResult<Value> {
    let data = data.unwrap_or_else(|| payload(kind, json!({})));
    let key = key.map(str::to_string).unwrap_or_else(identifier);
    h.command_with_key(
        role,
        &format!("{kind}.record"),
        data,
        Some(sid(visit)),
        Some(2),
        &key,
    )
    .await
}

async fn chart(h: &Harness, patient: &Value, role: &str) -> Value {
    queries::chart(&h.workspace(role), sid(patient), None)
        .await
        .unwrap()
}

async fn review(
    h: &Harness,
    visit: &Value,
    section: &str,
    facts_hash: &Value,
    decision: &str,
    key: Option<&str>,
) -> AppResult<Value> {
    let key = key.map(str::to_string).unwrap_or_else(identifier);
    h.command_with_key(
        "clinician",
        "chart.review",
        json!({
            "section": section,
            "facts_hash": facts_hash,
            "decision": decision,
            "source": "patient",
            "source_detail": "Reviewed with patient",
        }),
        Some(sid(visit)),
        Some(2),
        &key,
    )
    .await
}

fn ids(items: &Value) -> Vec<Value> {
    items
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].clone())
        .collect()
}

// --- test_structured_chart.py ---------------------------------------------------------------

async fn typed_fact_provenance_correction_and_signing_staleness(kind: &str) {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let frozen = intent(&h, &j.draft).await;
    let data = payload(kind, json!({}));
    let first = record(
        &h,
        &j.visit,
        kind,
        "clinician",
        Some(data.clone()),
        Some("first"),
    )
    .await
    .unwrap();
    assert_eq!(
        first,
        record(
            &h,
            &j.visit,
            kind,
            "clinician",
            Some(data.clone()),
            Some("first")
        )
        .await
        .unwrap()
    );
    let fact = first["resource"].clone();
    assert_eq!(fact["performer_id"], json!(h.id("clinician")));
    assert!(
        fact["certainty"] == "unconfirmed" && fact["revision"] == 1,
        "{fact}"
    );
    expect_code(&sign(&h, &frozen).await, "sign_context_changed");
    let corrected = record(
        &h,
        &j.visit,
        kind,
        "clinician",
        Some(merge(data.clone(), json!({"label": "Corrected report", "amends_id": fact["id"], "correction_reason": "Patient clarified label"}))),
        None,
    )
    .await
    .unwrap();
    expect_code(
        &record(
            &h,
            &j.visit,
            kind,
            "clinician",
            Some(merge(
                data.clone(),
                json!({"amends_id": fact["id"], "correction_reason": "Stale correction"}),
            )),
            None,
        )
        .await,
        "fact_already_superseded",
    );
    let current = chart(&h, &j.patient, "clinician").await["structured"][kind]["items"].clone();
    assert_eq!(ids(&current), vec![corrected["resource"]["id"].clone()]);
    let ws = h.workspace("clinician");
    let history = chart_app::history(&ws, kind, sid(&fact), 0, 1)
        .await
        .unwrap();
    assert!(
        history["items"][0]["label"] == data["label"] && history["next_cursor"] == "1",
        "{history}"
    );
    let tail = chart_app::history(&ws, kind, sid(&fact), 1, 1)
        .await
        .unwrap();
    assert!(
        tail["items"][0]["revision"] == 2 && tail["next_cursor"].is_null(),
        "{tail}"
    );
}

#[tokio::test]
async fn typed_fact_provenance_correction_and_signing_staleness_allergy() {
    typed_fact_provenance_correction_and_signing_staleness("allergy").await;
}

#[tokio::test]
async fn typed_fact_provenance_correction_and_signing_staleness_medication() {
    typed_fact_provenance_correction_and_signing_staleness("medication").await;
}

#[tokio::test]
async fn typed_fact_provenance_correction_and_signing_staleness_history() {
    typed_fact_provenance_correction_and_signing_staleness("history").await;
}

#[tokio::test]
async fn typed_fact_provenance_correction_and_signing_staleness_condition() {
    typed_fact_provenance_correction_and_signing_staleness("condition").await;
}

#[tokio::test]
async fn negative_unknown_and_stale_section_review() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let before = chart(&h, &j.patient, "clinician").await["structured"]["allergy"].clone();
    assert!(
        before["items"] == json!([]) && before["reviews"] == json!([]),
        "{before}"
    );
    let negative = review(
        &h,
        &j.visit,
        "allergy",
        &before["facts_hash"],
        "none_reported",
        None,
    )
    .await
    .unwrap();
    assert_eq!(negative["resource"]["fact_ids"], json!([]));
    let frozen = intent(&h, &j.draft).await;
    record(&h, &j.visit, "allergy", "clinician", None, None)
        .await
        .unwrap();
    let after = chart(&h, &j.patient, "clinician").await["structured"]["allergy"].clone();
    assert_eq!(after["reviews"][0]["stale"], json!(true));
    expect_code(
        &review(
            &h,
            &j.visit,
            "allergy",
            &before["facts_hash"],
            "reviewed",
            None,
        )
        .await,
        "chart_review_stale",
    );
    expect_code(
        &review(
            &h,
            &j.visit,
            "allergy",
            &after["facts_hash"],
            "none_reported",
            None,
        )
        .await,
        "current_facts_require_resolution",
    );
    review(
        &h,
        &j.visit,
        "allergy",
        &after["facts_hash"],
        "unable_to_review",
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        chart(&h, &j.patient, "clinician").await["structured"]["allergy"]["reviews"][0]["decision"],
        "unable_to_review"
    );
    expect_code(&sign(&h, &frozen).await, "sign_context_changed");
}

#[tokio::test]
async fn nursing_reports_cannot_overwrite_clinical_confirmation() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let data = payload("allergy", json!({"certainty": "confirmed"}));
    let confirmed = record(
        &h,
        &j.visit,
        "allergy",
        "clinician",
        Some(data.clone()),
        None,
    )
    .await
    .unwrap()["resource"]
        .clone();
    for data2 in [
        data.clone(),
        payload("allergy", json!({"source": "clinician"})),
    ] {
        expect_code(
            &record(&h, &j.visit, "allergy", "nurse", Some(data2), None).await,
            "clinical_confirmation_required",
        );
    }
    expect_code(
        &record(
            &h,
            &j.visit,
            "allergy",
            "nurse",
            Some(payload(
                "allergy",
                json!({"amends_id": confirmed["id"], "correction_reason": "Overwrite"}),
            )),
            None,
        )
        .await,
        "clinical_confirmation_required",
    );
    expect_code(
        &record(&h, &j.visit, "condition", "nurse", None, None).await,
        "action_disallowed",
    );
    let reported = record(&h, &j.visit, "allergy", "nurse", None, None)
        .await
        .unwrap()["resource"]
        .clone();
    record(
        &h,
        &j.visit,
        "allergy",
        "nurse",
        Some(payload(
            "allergy",
            json!({"amends_id": reported["id"], "correction_reason": "Clarified report"}),
        )),
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        chart(&h, &j.patient, "nurse").await["structured"]["allergy"]["items"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test]
async fn entered_in_error_preserves_content_and_rejects_forged_tombstone() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let data = payload("allergy", json!({}));
    let first = record(
        &h,
        &j.visit,
        "allergy",
        "clinician",
        Some(data.clone()),
        None,
    )
    .await
    .unwrap()["resource"]
        .clone();
    let tombstone = merge(
        data.clone(),
        json!({"amends_id": first["id"], "correction_reason": "Wrong patient report", "status": "entered_in_error"}),
    );
    expect_code(
        &record(
            &h,
            &j.visit,
            "allergy",
            "clinician",
            Some(merge(
                tombstone.clone(),
                json!({"label": "Silently replaced"}),
            )),
            None,
        )
        .await,
        "error_marker_content_changed",
    );
    record(&h, &j.visit, "allergy", "clinician", Some(tombstone), None)
        .await
        .unwrap();
    let current = chart(&h, &j.patient, "clinician").await["structured"]["allergy"].clone();
    assert_eq!(current["items"][0]["status"], "entered_in_error");
    review(
        &h,
        &j.visit,
        "allergy",
        &current["facts_hash"],
        "none_reported",
        None,
    )
    .await
    .unwrap();
    let mut uow = h.uow().await;
    assert_eq!(
        uow.get::<Allergy>(sid(&first)).await.unwrap().status,
        "active"
    );
}

#[tokio::test]
async fn diagnosis_requires_own_open_encounter_but_allows_later_correction() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let data = payload(
        "condition",
        json!({"classification": "encounter_diagnosis", "encounter_id": j.encounter["id"]}),
    );
    let diagnosis = record(
        &h,
        &j.visit,
        "condition",
        "clinician",
        Some(data.clone()),
        None,
    )
    .await
    .unwrap()["resource"]
        .clone();
    sign(&h, &intent(&h, &j.draft).await).await.unwrap();
    expect_code(
        &record(
            &h,
            &j.visit,
            "condition",
            "clinician",
            Some(data.clone()),
            None,
        )
        .await,
        "open_encounter_required",
    );
    record(
        &h,
        &j.visit,
        "condition",
        "clinician",
        Some(merge(
            data,
            json!({"amends_id": diagnosis["id"], "correction_reason": "Later clarification", "certainty": "refuted"}),
        )),
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        chart(&h, &j.patient, "clinician").await["structured"]["condition"]["items"][0]
            ["certainty"],
        "refuted"
    );
}

#[tokio::test]
async fn summary_across_visits_keeps_old_notes_scoped() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let first = record(&h, &j.visit, "allergy", "clinician", None, None)
        .await
        .unwrap()["resource"]
        .clone();
    sign(&h, &intent(&h, &j.draft).await).await.unwrap();
    // Another encounter is assigned to cover: longitudinal facts, not the old visit notes.
    let other = h
        .command("registrar", "visit.create", json!({"patient_id": j.patient["id"], "service": "outpatient", "reason": "Return visit"}), None, None)
        .await
        .unwrap()["resource"]
        .clone();
    h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("cover")}),
        Some(sid(&other)),
        Some(1),
    )
    .await
    .unwrap();
    let covered = chart(&h, &j.patient, "cover").await;
    assert_eq!(
        covered["structured"]["allergy"]["items"][0]["id"],
        first["id"]
    );
    assert_eq!(covered["signed_notes"], json!([]));
    assert_eq!(ids(&covered["visits"]), vec![other["id"].clone()]);
    record(
        &h,
        &other,
        "allergy",
        "cover",
        Some(payload(
            "allergy",
            json!({"amends_id": first["id"], "correction_reason": "Return visit update"}),
        )),
        None,
    )
    .await
    .unwrap();
    h.tenant_sql(&format!(
        "UPDATE fos_scope SET ended_at = now() WHERE visit_id = '{}'",
        sid(&other)
    ))
    .await;
    expect_code(
        &chart_app::history(&h.workspace("cover"), "allergy", sid(&first), 0, 30).await,
        "resource_unavailable",
    );
}

#[tokio::test]
async fn privilege_revocation_blocks_review_retry_and_receipt() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let summary = chart(&h, &j.patient, "clinician").await["structured"]["allergy"].clone();
    let receipt = review(
        &h,
        &j.visit,
        "allergy",
        &summary["facts_hash"],
        "none_reported",
        Some("review"),
    )
    .await
    .unwrap();
    let privileges: Vec<&String> = h
        .member("clinician")
        .privileges
        .iter()
        .filter(|p| *p != "allergy.record")
        .collect();
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET privileges = '{}'::json WHERE id = '{}'",
        serde_json::to_string(&privileges).unwrap(),
        h.id("clinician")
    ))
    .await;
    expect_code(
        &review(
            &h,
            &j.visit,
            "allergy",
            &summary["facts_hash"],
            "none_reported",
            Some("review"),
        )
        .await,
        "privilege_disallowed",
    );
    expect_code(
        &queries::operation(
            &h.workspace("clinician"),
            receipt["operation_id"].as_str().unwrap(),
        )
        .await,
        "privilege_disallowed",
    );
}

#[tokio::test]
async fn cross_patient_correction_and_closed_visit_and_service_denial() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let original = record(&h, &j.visit, "allergy", "clinician", None, None)
        .await
        .unwrap()["resource"]
        .clone();
    let other = h
        .command(
            "registrar",
            "patient.register",
            json!({"mrn": "OTHER", "display_name": "Other synthetic"}),
            None,
            None,
        )
        .await
        .unwrap()["resource"]
        .clone();
    let v = h
        .command(
            "registrar",
            "visit.create",
            json!({"patient_id": other["id"], "service": "outpatient", "reason": "Other"}),
            None,
            None,
        )
        .await
        .unwrap()["resource"]
        .clone();
    h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("clinician")}),
        Some(sid(&v)),
        Some(1),
    )
    .await
    .unwrap();
    expect_code(
        &record(
            &h,
            &v,
            "allergy",
            "clinician",
            Some(payload(
                "allergy",
                json!({"amends_id": original["id"], "correction_reason": "Wrong patient"}),
            )),
            None,
        )
        .await,
        "patient_context_mismatch",
    );
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET service = 'different' WHERE id = '{}'",
        h.id("nurse")
    ))
    .await;
    expect_code(
        &record(&h, &j.visit, "allergy", "nurse", None, None).await,
        "resource_unavailable",
    );
    h.tenant_sql(&format!(
        "UPDATE fos_visit SET status = 'completed' WHERE id = '{}'",
        sid(&j.visit)
    ))
    .await;
    expect_code(
        &record(&h, &j.visit, "allergy", "clinician", None, None).await,
        "visit_closed",
    );
}

#[tokio::test]
async fn api_rejects_untrusted_fields_partial_codes_and_naive_time() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    // `AllergyInput(**payload()).model_dump(mode="json")`: every field, defaults included.
    let data = payload(
        "allergy",
        json!({
            "certainty": "unconfirmed", "amends_id": null, "correction_reason": "",
            "code_system": null, "code": null, "code_version": null, "status": "active",
        }),
    );
    let path = format!("/visits/{}/allergies", sid(&j.visit));
    for changes in [
        json!({"performer_id": identifier()}),
        json!({"code": "NO_SYSTEM"}),
        json!({"effective_at": "2026-01-01T00:00:00"}),
        json!({"status": "entered_in_error"}),
        json!({"correction_reason": "No predecessor"}),
    ] {
        let r = h
            .mutate(
                Method::POST,
                "clinician",
                &path,
                "fact",
                Some(2),
                merge(data.clone(), changes.clone()),
            )
            .await;
        assert_eq!(
            r.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{changes}: {r:?}"
        );
    }
    let r = h
        .mutate(
            Method::POST,
            "clinician",
            &path,
            "fact",
            Some(2),
            data.clone(),
        )
        .await;
    assert_eq!(r.status, StatusCode::CREATED, "{r:?}");
    let fact = r.resource().clone();
    let history_path = format!("/chart-facts/allergy/{}/history", sid(&fact));
    assert_eq!(h.get("nurse", &history_path).await.status, StatusCode::OK);
    for (role, status) in [("cover", 404), ("registrar", 403), ("administrator", 403)] {
        assert_eq!(
            h.get(role, &history_path).await.status.as_u16(),
            status,
            "{role}"
        );
    }
    let future = merge(data, json!({"effective_at": iso_now_plus(24 * 60)}));
    let r = h
        .mutate(Method::POST, "clinician", &path, "future", Some(2), future)
        .await;
    assert_eq!(r.status, StatusCode::UNPROCESSABLE_ENTITY, "{r:?}");
}

#[tokio::test]
async fn concurrent_corrections_do_not_branch() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let first = record(&h, &j.visit, "allergy", "clinician", None, None)
        .await
        .unwrap()["resource"]
        .clone();
    let data = payload(
        "allergy",
        json!({"amends_id": first["id"], "correction_reason": "Concurrent clarification"}),
    );
    let (a, b) = tokio::join!(
        record(
            &h,
            &j.visit,
            "allergy",
            "clinician",
            Some(data.clone()),
            None
        ),
        record(&h, &j.visit, "allergy", "nurse", Some(data.clone()), None),
    );
    // The nurse cannot amend clinical authorship; clinician remains the only successor.
    assert_eq!(
        [&a, &b].iter().filter(|r| code(r).is_some()).count(),
        1,
        "{:?} {:?}",
        code(&a),
        code(&b)
    );
    let initial = record(&h, &j.visit, "allergy", "nurse", None, None)
        .await
        .unwrap()["resource"]
        .clone();
    let data = payload(
        "allergy",
        json!({"amends_id": initial["id"], "correction_reason": "Concurrent permitted edit"}),
    );
    let (a, b) = tokio::join!(
        record(
            &h,
            &j.visit,
            "allergy",
            "clinician",
            Some(data.clone()),
            None
        ),
        record(&h, &j.visit, "allergy", "nurse", Some(data.clone()), None),
    );
    assert_eq!(
        [&a, &b]
            .iter()
            .filter(|r| code(r) == Some("fact_already_superseded"))
            .count(),
        1,
        "{:?} {:?}",
        code(&a),
        code(&b)
    );
    let mut uow = h.uow().await;
    let rows: Vec<Allergy> = uow
        .find(&[(
            "root_id",
            initial["id"].as_str().unwrap().to_string().to_sql(),
        )])
        .await
        .unwrap();
    assert_eq!(rows.len(), 2);
}

// --- test_prescribing.py --------------------------------------------------------------------

fn tomorrow() -> String {
    now().plus_minutes(30 * 24 * 60).date().to_string()
}

fn item(changes: Value) -> Value {
    merge(
        json!({
            "medication": "Synthetic medicine",
            "form": "tablet",
            "strength": "500 mg",
            "dose": "1 tablet",
            "route": "oral",
            "frequency": "three times daily",
            "duration": "5 days",
            "quantity": "15",
            "indication": "Synthetic indication",
        }),
        changes,
    )
}

fn content(changes: Value) -> Value {
    merge(
        json!({"items": [item(json!({}))], "valid_until": tomorrow()}),
        changes,
    )
}

async fn try_draft(h: &Harness, visit: &Value, role: &str, changes: Value) -> AppResult<Value> {
    h.command(
        role,
        "prescription.draft",
        content(changes),
        Some(sid(visit)),
        Some(2),
    )
    .await
}

async fn draft(h: &Harness, visit: &Value, role: &str, changes: Value) -> Value {
    try_draft(h, visit, role, changes).await.unwrap()["resource"].clone()
}

async fn try_freeze(h: &Harness, record: &Value, version: i64) -> AppResult<Value> {
    h.command(
        "clinician",
        "prescription.freeze",
        json!({}),
        Some(sid(record)),
        Some(version),
    )
    .await
}

async fn freeze(h: &Harness, record: &Value, version: i64) -> Value {
    try_freeze(h, record, version).await.unwrap()["resource"].clone()
}

async fn issue(h: &Harness, frozen: &Value, key: Option<&str>, changes: Value) -> AppResult<Value> {
    let body = merge(
        json!({"challenge": frozen["challenge"], "professional_confirmation": true, "safety_acknowledged": true}),
        changes,
    );
    let key = key.map(str::to_string).unwrap_or_else(identifier);
    h.command_with_key(
        "clinician",
        "prescription.issue",
        body,
        Some(sid(frozen)),
        Some(1),
        &key,
    )
    .await
}

#[test]
fn literal_name_comparison_ignores_short_words() {
    assert_eq!(
        words("Amoxicillin 500 mg"),
        ["amoxicillin".to_string()].into_iter().collect()
    );
    let allergies = vec![("a".to_string(), "Penicillin (rash)".to_string())];
    assert_eq!(
        name_matches(
            &[item(json!({"medication": "Penicillin V"})), item(json!({}))],
            &allergies
        )[0]["item"],
        0
    );
    assert!(name_matches(&[item(json!({"medication": "Paracetamol"}))], &allergies).is_empty());
}

#[tokio::test]
async fn draft_review_issue_and_what_each_role_sees() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    for role in ["nurse", "registrar", "lab_technician"] {
        expect_code(
            &try_draft(&h, &j.visit, role, json!({})).await,
            "action_disallowed",
        );
    }
    expect_code(
        &try_draft(&h, &j.visit, "cover", json!({})).await,
        "resource_unavailable",
    );
    let record = draft(
        &h,
        &j.visit,
        "clinician",
        json!({"repeats_allowed": 2, "note": "Take with food"}),
    )
    .await;
    assert_eq!(
        (record["status"].clone(), record["prescriber_id"].clone()),
        (json!("draft"), json!(h.id("clinician")))
    );
    let edited = h
        .command(
            "clinician",
            "prescription.update",
            json!({"items": [item(json!({"quantity": "21"}))], "valid_until": tomorrow(), "repeats_allowed": 2, "note": "Take with food"}),
            Some(sid(&record)),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(edited["resource"]["items"][0]["quantity"], "21");
    assert_eq!(
        chart(&h, &j.patient, "nurse").await["prescriptions"],
        json!([])
    );
    let note_review = intent(&h, &j.draft).await;
    let frozen = freeze(&h, &record, 2).await;
    // The review states what was not checked instead of implying a clean result.
    assert_eq!(
        frozen["safety"]["checks"],
        json!({
            "allergy_name_match": "literal_name_comparison",
            "interactions": "unavailable",
            "duplicate_therapy": "unavailable",
            "dose_range": "unavailable",
            "knowledge_source": "none_approved",
            "medication_identity": "unavailable",
        })
    );
    assert_eq!(
        frozen["safety"]["medication_identity"]["reason"],
        "not_configured"
    );
    assert!(
        frozen["safety"]["allergies"] == json!([])
            && frozen["safety"]["allergy_review"] == "not_reviewed",
        "{}",
        frozen["safety"]
    );
    // `IssueInput(challenge=..., professional_confirmation=True)` raises ValueError.
    assert!(catalog::build(
        "prescription.issue",
        "k",
        &json!({"challenge": frozen["challenge"], "professional_confirmation": true}),
        Some(sid(&frozen)),
        Some(1)
    )
    .is_err());
    expect_code(
        &issue(
            &h,
            &merge(frozen.clone(), json!({"challenge": j.visit["id"]})),
            None,
            json!({}),
        )
        .await,
        "sign_challenge_mismatch",
    );
    let issued = issue(&h, &frozen, Some("issue-once"), json!({}))
        .await
        .unwrap();
    assert_eq!(
        issued,
        issue(&h, &frozen, Some("issue-once"), json!({}))
            .await
            .unwrap()
    );
    let issued = issued["resource"].clone();
    assert_eq!(
        issued["signature"],
        json!(format!(
            "synthetic:{}",
            frozen["payload_hash"].as_str().unwrap()
        ))
    );
    assert!(
        issued["items"][0]["quantity"] == "21" && issued["repeats_allowed"] == 2,
        "{issued}"
    );
    assert_eq!(issued["prescriber_id"], json!(h.id("clinician")));
    // Issuing changed the chart the note's signer reviewed.
    expect_code(&sign(&h, &note_review).await, "sign_context_changed");
    for role in ["clinician", "nurse"] {
        let seen = chart(&h, &j.patient, role).await;
        let statuses: Vec<Value> = seen["prescriptions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["status"].clone())
            .collect();
        assert_eq!(statuses, vec![json!("issued")], "{role}");
        assert_eq!(
            ids(&seen["issued_prescriptions"]),
            vec![issued["id"].clone()],
            "{role}"
        );
    }
    expect_code(
        &h.command(
            "clinician",
            "prescription.update",
            json!({"items": [item(json!({}))], "valid_until": tomorrow(), "repeats_allowed": 0, "note": ""}),
            Some(sid(&record)),
            Some(3),
        )
        .await,
        "prescription_not_editable",
    );
    let mut uow = h.uow().await;
    let stored: IssuedPrescription = uow.get(sid(&issued)).await.unwrap();
    let saved = uow.update(&stored).await;
    assert_eq!(
        saved.err().and_then(|e| e.code()),
        Some("immutable_clinical_record")
    );
}

#[tokio::test]
async fn review_binds_recorded_allergies_and_goes_stale_with_the_chart() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let visit = &j.visit;
    let allergy = h
        .command(
            "clinician",
            "allergy.record",
            payload(
                "allergy",
                json!({"label": "Penicillin", "certainty": "confirmed"}),
            ),
            Some(sid(visit)),
            Some(2),
        )
        .await
        .unwrap()["resource"]
        .clone();
    h.command(
        "nurse",
        "medication.record",
        payload("medication", json!({"label": "Reported tablet"})),
        Some(sid(visit)),
        Some(2),
    )
    .await
    .unwrap();
    let record = draft(
        &h,
        visit,
        "clinician",
        json!({"items": [item(json!({"medication": "Penicillin V"})), item(json!({}))]}),
    )
    .await;
    let frozen = freeze(&h, &record, 1).await;
    let safety = &frozen["safety"];
    let labels = |v: &Value| -> Vec<Value> {
        v.as_array()
            .unwrap()
            .iter()
            .map(|a| a["label"].clone())
            .collect()
    };
    assert_eq!(labels(&safety["allergies"]), vec![json!("Penicillin")]);
    assert_eq!(
        labels(&safety["medications"]),
        vec![json!("Reported tablet")]
    );
    assert_eq!(
        safety["name_matches"],
        json!([{"item": 0, "medication": "Penicillin V", "allergy_id": allergy["id"], "allergy": "Penicillin"}])
    );
    expect_code(
        &issue(&h, &frozen, None, json!({})).await,
        "allergy_match_override_required",
    );
    // A new allergy after the review makes the review unusable, with or without a reason.
    h.command(
        "nurse",
        "allergy.record",
        payload("allergy", json!({"label": "Latex"})),
        Some(sid(visit)),
        Some(2),
    )
    .await
    .unwrap();
    expect_code(
        &issue(
            &h,
            &frozen,
            None,
            json!({"override_reason": "Tolerated previously"}),
        )
        .await,
        "sign_context_changed",
    );
    let section = chart(&h, &j.patient, "clinician").await["structured"]["allergy"].clone();
    h.command(
        "clinician",
        "chart.review",
        json!({"section": "allergy", "facts_hash": section["facts_hash"], "decision": "reviewed", "source": "patient", "source_detail": "Asked"}),
        Some(sid(visit)),
        Some(2),
    )
    .await
    .unwrap();
    let again = freeze(&h, &record, 1).await;
    assert_eq!(
        labels(&again["safety"]["allergies"]),
        vec![json!("Penicillin"), json!("Latex")]
    );
    assert_eq!(again["safety"]["allergy_review"], "reviewed");
    // Editing the draft after the review also invalidates it.
    h.command(
        "clinician",
        "prescription.update",
        json!({"items": [item(json!({"medication": "Penicillin V"}))], "valid_until": tomorrow(), "repeats_allowed": 0, "note": ""}),
        Some(sid(&record)),
        Some(1),
    )
    .await
    .unwrap();
    expect_code(
        &issue(
            &h,
            &again,
            None,
            json!({"override_reason": "Tolerated previously"}),
        )
        .await,
        "sign_context_changed",
    );
    let last = freeze(&h, &record, 2).await;
    let issued = issue(
        &h,
        &last,
        None,
        json!({"override_reason": "Tolerated previously; no alternative"}),
    )
    .await
    .unwrap()["resource"]
        .clone();
    assert!(
        issued["safety_override_reason"]
            .as_str()
            .unwrap()
            .starts_with("Tolerated"),
        "{issued}"
    );
    assert_eq!(issued["safety"]["name_matches"][0]["allergy"], "Penicillin");
    // A later fact makes the visit's allergy review out of date for the next prescription.
    h.command(
        "nurse",
        "allergy.record",
        payload("allergy", json!({"label": "Eggs"})),
        Some(sid(visit)),
        Some(2),
    )
    .await
    .unwrap();
    let later = freeze(&h, &draft(&h, visit, "clinician", json!({})).await, 1).await;
    assert_eq!(later["safety"]["allergy_review"], "review_out_of_date");
}

#[tokio::test]
async fn cancel_replace_validity_and_responsibility() {
    let h = Harness::new().await;
    let j = journey(&h).await;
    let visit = &j.visit;
    let past = draft(
        &h,
        visit,
        "clinician",
        json!({"valid_until": now().plus_minutes(-24 * 60).date().to_string()}),
    )
    .await;
    expect_code(
        &try_freeze(&h, &past, 1).await,
        "prescription_validity_past",
    );
    let discarded = h
        .command(
            "clinician",
            "prescription.cancel",
            json!({"reason": "Entered in error"}),
            Some(sid(&past)),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(discarded["resource"]["status"], "cancelled");
    let first = draft(&h, visit, "clinician", json!({})).await;
    issue(&h, &freeze(&h, &first, 1).await, None, json!({}))
        .await
        .unwrap();
    expect_code(
        &try_draft(&h, visit, "clinician", json!({"replaces_id": past["id"]})).await,
        "prescription_not_replaceable",
    );
    let second = draft(
        &h,
        visit,
        "clinician",
        json!({"items": [item(json!({"dose": "2 tablets"}))], "replaces_id": first["id"]}),
    )
    .await;
    let replacement = issue(&h, &freeze(&h, &second, 1).await, None, json!({}))
        .await
        .unwrap()["resource"]
        .clone();
    assert_eq!(replacement["replaces_id"], first["id"]);
    let seen = chart(&h, &j.patient, "clinician").await;
    let status_of = |id: &Value| -> Value {
        seen["prescriptions"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| &p["id"] == id)
            .map(|p| p["status"].clone())
            .unwrap_or(Value::Null)
    };
    assert_eq!(
        (status_of(&first["id"]), status_of(&second["id"])),
        (json!("replaced"), json!("issued"))
    );
    // The replaced prescription's issued record is still there, unchanged.
    assert_eq!(
        chart(&h, &j.patient, "clinician").await["issued_prescriptions"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    expect_code(
        &h.command(
            "clinician",
            "prescription.cancel",
            json!({"reason": "x"}),
            Some(sid(&first)),
            Some(3),
        )
        .await,
        "prescription_not_cancellable",
    );
    // Authority to withdraw follows responsibility for the visit.
    sign(&h, &intent(&h, &j.draft).await).await.unwrap();
    let handoff = h
        .command(
            "clinician",
            "handoff.offer",
            json!({"receiver_id": h.id("cover"), "summary": "Prescription issued"}),
            Some(sid(&j.scope)),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    h.command(
        "cover",
        "handoff.accept",
        json!({}),
        Some(sid(&handoff)),
        Some(1),
    )
    .await
    .unwrap();
    expect_code(
        &h.command(
            "clinician",
            "prescription.cancel",
            json!({"reason": "x"}),
            Some(sid(&second)),
            Some(2),
        )
        .await,
        "resource_unavailable",
    );
    let withdrawn = h
        .command(
            "cover",
            "prescription.cancel",
            json!({"reason": "Adverse reaction reported"}),
            Some(sid(&second)),
            Some(2),
        )
        .await
        .unwrap();
    assert_eq!(withdrawn["resource"]["ended_by"], json!(h.id("cover")));
}

#[tokio::test]
async fn prescribing_api_contract() {
    let h = Harness::new().await;
    let req = |key: &'static str, version: Option<i64>, role: &'static str| {
        let mut headers = h.headers(role);
        headers.push(("Idempotency-Key".into(), key.into()));
        if let Some(v) = version {
            headers.push(("If-Match".into(), v.to_string()));
        }
        headers
    };
    let j = journey(&h).await;
    let path = format!("{ROOT}/visits/{}/prescriptions", sid(&j.visit));
    let body = json!({"items": [item(json!({}))], "valid_until": tomorrow()});
    let mut incomplete = item(json!({}));
    incomplete.as_object_mut().unwrap().remove("dose");
    for invalid in [
        json!({"items": []}),
        json!({"items": [incomplete]}),
        json!({"items": [item(json!({"code": "X"}))]}),
        json!({"repeats_allowed": 12}),
        json!({"valid_until": "soon"}),
        json!({"status": "issued"}),
        json!({"prescriber_id": j.visit["id"]}),
    ] {
        let bad = h
            .send(
                Method::POST,
                &path,
                &req("bad", Some(2), "clinician"),
                Some(merge(body.clone(), invalid.clone())),
            )
            .await;
        assert_eq!(
            bad.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{invalid}: {bad:?}"
        );
    }
    assert_eq!(
        h.send(
            Method::POST,
            &path,
            &req("d", None, "clinician"),
            Some(body.clone())
        )
        .await
        .status,
        StatusCode::PRECONDITION_REQUIRED
    );
    assert_eq!(
        h.send(
            Method::POST,
            &path,
            &req("n", Some(2), "nurse"),
            Some(body.clone())
        )
        .await
        .status,
        StatusCode::FORBIDDEN
    );
    let created = h
        .send(
            Method::POST,
            &path,
            &req("d", Some(2), "clinician"),
            Some(body.clone()),
        )
        .await;
    assert_eq!(created.status, StatusCode::CREATED, "{created:?}");
    let record = created.resource().clone();
    let frozen = h
        .send(
            Method::POST,
            &format!("{ROOT}/prescriptions/{}/issue-intents", sid(&record)),
            &req("f", Some(1), "clinician"),
            None,
        )
        .await;
    assert_eq!(frozen.status, StatusCode::CREATED, "{frozen:?}");
    let review = frozen.resource().clone();
    let finalize = format!("{ROOT}/prescription-intents/{}/issue", sid(&review));
    let confirm = json!({"challenge": review["challenge"], "professional_confirmation": true});
    assert_eq!(
        h.send(
            Method::POST,
            &finalize,
            &req("i", Some(1), "clinician"),
            Some(confirm.clone())
        )
        .await
        .status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let done = h
        .send(
            Method::POST,
            &finalize,
            &req("i", Some(1), "clinician"),
            Some(merge(confirm, json!({"safety_acknowledged": true}))),
        )
        .await;
    assert_eq!(done.status, StatusCode::CREATED, "{done:?}");
    assert_eq!(
        done.resource()["signing_scheme"],
        "synthetic_test_attestation"
    );
    let cancelled = h
        .send(
            Method::POST,
            &format!("{ROOT}/prescriptions/{}/cancel", sid(&record)),
            &req("c", Some(2), "clinician"),
            Some(json!({"reason": "Synthetic"})),
        )
        .await;
    assert!(
        cancelled.status == StatusCode::OK && cancelled.resource()["status"] == "cancelled",
        "{cancelled:?}"
    );
}

// --- test_medication_knowledge.py ------------------------------------------------------------

type Seen = Arc<Mutex<Vec<(HeaderMap, String)>>>;

fn answer(body: &Value) -> Value {
    if body["input"]["name"] == "Metformin 500 mg" {
        json!({
            "capability": "normalize_medication",
            "status": "ok",
            "data": [{
                "rxcui": "861007",
                "name": "metformin hydrochloride 500 MG Oral Tablet",
                "ingredients": [{"name": "metformin"}],
            }],
        })
    } else {
        json!({"capability": "normalize_medication", "status": "no_match", "data": []})
    }
}

/// A local fake MedAPP gateway; `status` other than 200 answers with an empty body.
async fn gateway(status: u16) -> (String, Seen) {
    let seen: Seen = Arc::new(Mutex::new(Vec::new()));
    let recorded = seen.clone();
    let app = axum::Router::new().fallback(move |headers: HeaderMap, body: String| {
        let recorded = recorded.clone();
        async move {
            recorded.lock().unwrap().push((headers, body.clone()));
            if status != 200 {
                return (StatusCode::from_u16(status).unwrap(), String::new());
            }
            let request: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
            (StatusCode::OK, answer(&request).to_string())
        }
    });
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    (url, seen)
}

#[tokio::test]
async fn frozen_review_carries_gateway_identity_and_sends_names_only() {
    let (url, seen) = gateway(200).await;
    let h = Harness::build(
        facilityos::infrastructure::security::Signer::Synthetic,
        |s| {
            s.medical_intelligence_service_url = url;
        },
    )
    .await;
    let j = journey(&h).await;
    let record = draft(
        &h,
        &j.visit,
        "clinician",
        json!({"items": [item(json!({"medication": "Metformin 500 mg"})), item(json!({"medication": "Zzqx"}))]}),
    )
    .await;
    let frozen = freeze(&h, &record, 1).await;
    let identity = &frozen["safety"]["medication_identity"];
    assert_eq!(identity["status"], "checked", "{identity}");
    let statuses: Vec<Value> = identity["medicines"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["status"].clone())
        .collect();
    assert_eq!(statuses, vec![json!("ok"), json!("no_match")]);
    assert_eq!(
        identity["medicines"][0]["ingredients"],
        json!(["metformin"])
    );
    assert_eq!(
        frozen["safety"]["checks"]["medication_identity"],
        "rxnorm_via_medapp_gateway"
    );
    assert_eq!(frozen["safety"]["checks"]["interactions"], "unavailable"); // identity is not interaction checking
    let seen = seen.lock().unwrap().clone();
    assert!(!seen.is_empty());
    for (headers, content) in seen {
        let body: Value = serde_json::from_str(&content).unwrap();
        assert_eq!(
            body,
            json!({"consumer": "facilityos", "input": {"name": body["input"]["name"], "max_candidates": 3}})
        );
        for private in [
            sid(&j.patient),
            sid(&j.visit),
            "Synthetic Patient",
            "TEST-1",
        ] {
            assert!(!content.contains(private), "{private} leaked");
        }
        let token = headers["authorization"]
            .to_str()
            .unwrap()
            .split_whitespace()
            .nth(1)
            .unwrap()
            .to_string();
        let mut validation = jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::HS256);
        validation.set_audience(&["medapp.platform"]);
        validation.set_issuer(&["medapp"]);
        let claims = jsonwebtoken::decode::<Map<String, Value>>(
            &token,
            &jsonwebtoken::DecodingKey::from_secret(SECRET.as_bytes()),
            &validation,
        )
        .unwrap()
        .claims;
        assert_eq!(claims["svc"], "facilityos_service");
    }
}

#[tokio::test]
async fn gateway_outage_is_unavailable_never_clean() {
    let (url, _seen) = gateway(503).await;
    let knowledge = MedicationKnowledge::new(
        &url,
        "facilityos-identity-test-secret-0123456789",
        "medapp.platform",
        "medapp",
        5.0,
    );
    let result = knowledge.identify(&["Metformin 500 mg".to_string()]).await;
    assert!(
        result["status"] == "unavailable" && result["reason"] == "gateway_unavailable",
        "{result}"
    );
    let short = MedicationKnowledge::new("http://mil.test", "short", "a", "i", 5.0);
    assert_eq!(
        short.identify(&["x".to_string()]).await["reason"],
        "not_configured"
    );
}
