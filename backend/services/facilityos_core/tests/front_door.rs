//! Ports `test_front_door.py` and `test_identity_merge_and_links.py`.

mod common;

use std::collections::{BTreeMap, BTreeSet};

use axum::http::{Method, StatusCode};
use common::*;
use facilityos::application::inputs::{
    CorrectInput, MatchInput, PatientInput, ResolveInput, TriageInput,
};
use facilityos::application::validate::{parse_body, Input};
use facilityos::application::{administration, chart as chart_queries, frontdoor, person, queries};
use facilityos::domain::frontdoor::{name_key, normalize_identifier, DemographicChange, Triage};
use facilityos::domain::records::identifier;
use facilityos::infrastructure::security::issue_access_token;
use facilityos::AppResult;
use serde_json::{json, Value};

// --- helpers (the Python module-level helpers) ----------------------------------------

fn merge(base: Value, changes: Value) -> Value {
    let mut base = base;
    if let (Value::Object(target), Value::Object(changes)) = (&mut base, changes) {
        for (k, v) in changes {
            target.insert(k, v);
        }
    }
    base
}

fn model<T: Input>(value: &Value) -> AppResult<(T, Value)> {
    parse_body::<T>(&serde_json::to_vec(value).unwrap())
}

#[track_caller]
fn expect_code(result: &AppResult<Value>, expected: &str) {
    assert_eq!(
        code(result),
        Some(expected),
        "{:?}",
        result
            .as_ref()
            .map(|v| v.to_string())
            .map_err(|e| format!("{e:?}"))
    );
}

#[track_caller]
fn ok(result: AppResult<Value>) -> Value {
    match result {
        Ok(value) => value,
        Err(error) => panic!("unexpected error: {error:?}"),
    }
}

fn s(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

async fn register_full(
    h: &Harness,
    mrn: &str,
    name: &str,
    key: Option<&str>,
    fields: Value,
) -> AppResult<Value> {
    let data = merge(json!({"mrn": mrn, "display_name": name}), fields);
    let (_, dump) = model::<PatientInput>(&data)?;
    match key {
        Some(key) => {
            h.command_with_key("registrar", "patient.register", dump, None, None, key)
                .await
        }
        None => {
            h.command("registrar", "patient.register", dump, None, None)
                .await
        }
    }
}

async fn register(h: &Harness, mrn: &str, name: &str, fields: Value) -> AppResult<Value> {
    register_full(h, mrn, name, None, fields)
        .await
        .map(|r| r["resource"].clone())
}

async fn arrive(h: &Harness, patient: &Value, service: &str, fields: Value) -> AppResult<Value> {
    let data = merge(
        json!({"patient_id": patient["id"], "service": service, "reason": "Synthetic arrival"}),
        fields,
    );
    h.command("registrar", "visit.create", data, None, None)
        .await
        .map(|r| r["resource"].clone())
}

fn assessment(changes: Value) -> Value {
    let data = merge(
        json!({
            "chief_complaint": "Synthetic complaint",
            "duration": "2 days",
            "acuity": "urgent",
            "consciousness": "alert",
        }),
        changes,
    );
    model::<TriageInput>(&data).expect("valid assessment").1
}

async fn triage(
    h: &Harness,
    visit: &Value,
    role: &str,
    version: i64,
    changes: Value,
) -> AppResult<Value> {
    h.command(
        role,
        "triage.record",
        assessment(changes),
        Some(&s(&visit["id"])),
        Some(version),
    )
    .await
    .map(|r| r["resource"].clone())
}

async fn waiting(
    h: &Harness,
    role: &str,
    service: Option<&str>,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    frontdoor::queue(&h.workspace(role), service, after, limit).await
}

async fn queue_ids(h: &Harness, role: &str) -> Vec<String> {
    ok(waiting(h, role, None, None, 30).await)["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| s(&i["visit"]["id"]))
        .collect()
}

async fn matches_of(h: &Harness, role: &str, body: Value) -> AppResult<Value> {
    let (input, _) = model::<MatchInput>(&body)?;
    frontdoor::matches(&h.workspace(role), &input).await
}

async fn matches(h: &Harness, name: &str, fields: Value) -> BTreeMap<String, Vec<String>> {
    let found = ok(matches_of(h, "registrar", merge(json!({"display_name": name}), fields)).await);
    found["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| {
            (
                s(&m["patient"]["id"]),
                serde_json::from_value(m["reasons"].clone()).unwrap(),
            )
        })
        .collect()
}

fn reasons(pairs: &[(&str, &[&str])]) -> BTreeMap<String, Vec<String>> {
    pairs
        .iter()
        .map(|(id, r)| (id.to_string(), r.iter().map(|x| x.to_string()).collect()))
        .collect()
}

async fn identity(h: &Harness, role: &str, patient_id: &str) -> AppResult<Value> {
    frontdoor::identity(&h.workspace(role), patient_id).await
}

async fn chart(h: &Harness, role: &str, patient_id: &str) -> AppResult<Value> {
    queries::chart(&h.workspace(role), patient_id, None).await
}

/// `test_clinical_journey.journey`: (patient, visit, scope, encounter, draft).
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

async fn sign(h: &Harness, frozen: &Value) -> AppResult<Value> {
    h.command(
        "clinician",
        "note.sign",
        json!({"challenge": frozen["challenge"], "professional_confirmation": true}),
        Some(&s(&frozen["id"])),
        frozen["version"].as_i64(),
    )
    .await
}

fn headers_with(h: &Harness, role: &str, key: &str, version: Option<i64>) -> Vec<(String, String)> {
    let mut headers = h.headers(role);
    headers.push(("Idempotency-Key".into(), key.into()));
    if let Some(version) = version {
        headers.push(("If-Match".into(), version.to_string()));
    }
    headers
}

fn holder(subject: &str) -> Vec<(String, String)> {
    let token = issue_access_token(
        subject,
        "patient",
        SECRET,
        "medapp.platform",
        "medapp",
        Some("synthetic-holder"),
        15,
    );
    vec![("Authorization".into(), format!("Bearer {token}"))]
}

// --- test_front_door.py -------------------------------------------------------------------

#[test]
fn comparison_keys_ignore_order_case_marks_and_phone_prefix() {
    assert_eq!(name_key("Mensah-Osei, Áma"), name_key("ama  MENSAH osei"));
    assert_eq!(name_key("ama  MENSAH osei"), "ama mensah osei");
    assert_eq!(
        normalize_identifier("phone", "+233 24 123 4567"),
        normalize_identifier("phone", "024-123-4567")
    );
    assert_eq!(
        normalize_identifier("national_id", "gha-123 456.7"),
        "GHA1234567"
    );
    let (input, _) = model::<PatientInput>(
        &json!({"mrn": "X", "display_name": "X", "date_of_birth": "19900203"}),
    )
    .unwrap();
    assert_eq!(input.date_of_birth.as_deref(), Some("1990-02-03"));
}

#[tokio::test]
async fn possible_duplicates_require_acknowledgement_and_open_review() {
    let h = Harness::new().await;
    let card = json!([{"system": "national_id", "value": "GHA-000111222-3"}]);
    let phone = json!([{"system": "phone", "value": "0241234567"}]);
    let both = json!([card[0], phone[0]]);
    let first = ok(register(
        &h,
        "D-1",
        "Ama Mensah",
        json!({"date_of_birth": "1990-02-03", "identifiers": both, "sex": "female"}),
    )
    .await);
    let first_id = s(&first["id"]);
    // A common name with a different known birth date is not flagged on name alone.
    assert_eq!(
        matches(&h, "Ama Mensah", json!({"date_of_birth": "1985-01-01"})).await,
        reasons(&[])
    );
    assert_eq!(
        matches(&h, "MENSAH, Ama", json!({"date_of_birth": "1990-02-03"})).await,
        reasons(&[(&first_id, &["name_and_birth_date"])])
    );
    assert_eq!(
        matches(&h, "Ama Mensah", json!({})).await,
        reasons(&[(&first_id, &["name_birth_date_unknown"])])
    );
    assert_eq!(
        matches(
            &h,
            "Mensah Ama",
            json!({"identifiers": [{"system": "phone", "value": "+233241234567"}]})
        )
        .await,
        reasons(&[(&first_id, &["name_and_phone"])])
    );
    // A shared family phone alone does not suggest the same person.
    assert_eq!(
        matches(&h, "Kofi Boateng", json!({"identifiers": phone})).await,
        reasons(&[])
    );
    assert_eq!(
        matches(&h, "Different Name", json!({"identifiers": card})).await,
        reasons(&[(&first_id, &["identifier"])])
    );
    expect_code(
        &register(&h, "D-2", "Different Name", json!({"identifiers": card})).await,
        "possible_duplicate_review_required",
    );
    expect_code(
        &register(
            &h,
            "D-2",
            "Different Name",
            json!({"identifiers": card, "acknowledged_candidates": [first_id]}),
        )
        .await,
        "duplicate_review_reason_required",
    );
    let fields = json!({
        "identifiers": card,
        "acknowledged_candidates": [first_id],
        "duplicate_review_reason": "Patient states a first visit; card number to be checked",
    });
    let second = ok(register_full(
        &h,
        "D-2",
        "Different Name",
        Some("acknowledged"),
        fields.clone(),
    )
    .await)["resource"]
        .clone();
    let replay = ok(register_full(&h, "D-2", "Different Name", Some("acknowledged"), fields).await)
        ["resource"]
        .clone();
    assert_eq!(second, replay);
    let second_id = s(&second["id"]);
    let detail = ok(identity(&h, "registrar", &second_id).await);
    let values: Vec<String> = detail["identifiers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| s(&i["value"]))
        .collect();
    assert_eq!(values, vec!["GHA-000111222-3"]);
    assert_eq!(detail["reviews"].as_array().unwrap().len(), 1);
    let review = &detail["reviews"][0];
    assert_eq!(
        (
            review["status"].clone(),
            review["reasons"].clone(),
            review["other"]["mrn"].clone()
        ),
        (json!("open"), json!(["identifier"]), json!("D-1"))
    );
    // The earlier record shows the same open pair.
    let earlier = ok(identity(&h, "registrar", &first_id).await);
    assert_eq!(earlier["reviews"][0]["id"], review["id"]);
    for role in ["clinician", "nurse", "administrator"] {
        expect_code(&identity(&h, role, &second_id).await, "action_disallowed");
        expect_code(
            &matches_of(&h, role, json!({"display_name": "Ama Mensah"})).await,
            "action_disallowed",
        );
    }
}

#[tokio::test]
async fn duplicate_decision_blocks_new_visits_without_merging_and_can_be_reopened() {
    let h = Harness::new().await;
    let (patient, visit, ..) = journey(&h).await;
    let patient_id = s(&patient["id"]);
    let later = ok(register(
        &h,
        "D-9",
        "Patient Synthetic",
        json!({"acknowledged_candidates": [patient_id], "duplicate_review_reason": "Registered at night without the earlier folder"}),
    )
    .await);
    let later_id = s(&later["id"]);
    let review = ok(identity(&h, "registrar", &later_id).await)["reviews"][0].clone();
    let review_id = s(&review["id"]);
    let notice = ok(chart(&h, "clinician", &patient_id).await)["identity"].clone();
    assert_eq!(
        notice,
        json!({"record_status": "active", "related_records": [{"status": "open", "mrn": "D-9"}]})
    );
    let invalid = model::<ResolveInput>(&json!({"decision": "duplicate", "reason": "Same person"}));
    let message = format!("{:?}", invalid.as_ref().err());
    assert!(
        invalid.is_err() && message.contains("surviving record"),
        "{message}"
    );
    for role in ["clinician", "nurse"] {
        expect_code(
            &h.command(
                role,
                "identity.resolve",
                json!({"decision": "distinct", "reason": "x"}),
                Some(&review_id),
                Some(1),
            )
            .await,
            "action_disallowed",
        );
    }
    let decision = model::<ResolveInput>(&json!({"decision": "duplicate", "surviving_id": patient_id, "reason": "Same card and folder"})).unwrap().1;
    let decided = ok(h
        .command(
            "registrar",
            "identity.resolve",
            decision,
            Some(&review_id),
            Some(1),
        )
        .await)["resource"]
        .clone();
    assert!(
        decided["status"] == "duplicate" && !s(&decided["history"][0]["reason"]).is_empty(),
        "{decided}"
    );
    let detail = ok(identity(&h, "registrar", &later_id).await);
    assert_eq!(detail["patient"]["record_status"], "duplicate");
    assert_eq!(detail["patient"]["duplicate_of"], json!(patient_id));
    expect_code(
        &arrive(&h, &later, "outpatient", json!({})).await,
        "patient_record_duplicate",
    );
    // The surviving chart is untouched and still usable; nothing was merged.
    let record = ok(chart(&h, "clinician", &patient_id).await);
    assert_eq!(
        record["identity"]["related_records"],
        json!([{"status": "duplicate", "mrn": "D-9"}])
    );
    assert_eq!(record["visits"][0]["id"], visit["id"]);
    expect_code(
        &h.command(
            "registrar",
            "identity.resolve",
            json!({"decision": "distinct", "surviving_id": null, "reason": "Skips reopening"}),
            Some(&review_id),
            Some(2),
        )
        .await,
        "identity_review_transition_invalid",
    );
    let reopened = ok(h
        .command(
            "registrar",
            "identity.resolve",
            json!({"decision": "open", "surviving_id": null, "reason": "Different birth certificates"}),
            Some(&review_id),
            Some(2),
        )
        .await)["resource"]
        .clone();
    assert!(
        reopened["status"] == "open" && reopened["history"].as_array().unwrap().len() == 2,
        "{reopened}"
    );
    ok(arrive(&h, &later, "outpatient", json!({})).await);
    ok(h.command(
        "registrar",
        "identity.resolve",
        json!({"decision": "distinct", "surviving_id": null, "reason": "Confirmed two people"}),
        Some(&review_id),
        Some(3),
    )
    .await);
    let record = ok(chart(&h, "clinician", &patient_id).await);
    assert_eq!(record["identity"]["related_records"], json!([]));
}

#[tokio::test]
async fn identifier_history_and_collision_review() {
    let h = Harness::new().await;
    let first = ok(register(
        &h,
        "I-1",
        "First Person",
        json!({"date_of_birth": "1980-01-01"}),
    )
    .await);
    let second = ok(register(
        &h,
        "I-2",
        "Second Person",
        json!({"date_of_birth": "1981-01-01"}),
    )
    .await);
    let (first_id, second_id) = (s(&first["id"]), s(&second["id"]));
    let insurance = json!({"system": "health_insurance", "value": "NHIS 1234 5678"});
    let added = ok(h
        .command(
            "registrar",
            "patient.identify",
            insurance.clone(),
            Some(&first_id),
            Some(1),
        )
        .await)["resource"]
        .clone();
    assert!(
        added["normalized"] == "NHIS12345678" && !s(&added["recorded_by"]).is_empty(),
        "{added}"
    );
    expect_code(
        &h.command(
            "registrar",
            "patient.identify",
            json!({"system": "health_insurance", "value": "nhis-1234-5678"}),
            Some(&first_id),
            Some(1),
        )
        .await,
        "identifier_already_recorded",
    );
    // The same strong identifier on another record opens a review instead of failing.
    ok(h.command(
        "registrar",
        "patient.identify",
        insurance.clone(),
        Some(&second_id),
        Some(1),
    )
    .await);
    let detail = ok(identity(&h, "registrar", &second_id).await);
    assert_eq!(detail["reviews"][0]["reasons"], json!(["identifier"]));
    assert_eq!(detail["reviews"][0]["other"]["id"], json!(first_id));
    let added_id = s(&added["id"]);
    let retired = ok(h
        .command(
            "registrar",
            "identifier.retire",
            json!({"reason": "Card belonged to a relative"}),
            Some(&added_id),
            Some(1),
        )
        .await)["resource"]
        .clone();
    assert!(
        retired["status"] == "retired" && retired["value"] == insurance["value"],
        "{retired}"
    );
    expect_code(
        &h.command(
            "registrar",
            "identifier.retire",
            json!({"reason": "Again"}),
            Some(&added_id),
            Some(1),
        )
        .await,
        "version_conflict",
    );
    // History is retained and the value can be recorded again after correction.
    ok(h.command(
        "registrar",
        "patient.identify",
        insurance.clone(),
        Some(&first_id),
        Some(1),
    )
    .await);
    let mut rows: Vec<String> = sqlx::query_scalar(
        "SELECT status FROM fos_patient_identifier WHERE patient_id = $1 ORDER BY recorded_at",
    )
    .bind(&first_id)
    .fetch_all(&h.tenant_pool())
    .await
    .unwrap();
    rows.sort();
    assert_eq!(rows, vec!["active", "retired"]);
    assert_eq!(
        matches(&h, "Unrelated", json!({"identifiers": [insurance]})).await,
        reasons(&[(&first_id, &["identifier"]), (&second_id, &["identifier"])])
    );
    for role in ["nurse", "clinician", "administrator"] {
        expect_code(
            &h.command(
                role,
                "patient.identify",
                insurance.clone(),
                Some(&second_id),
                Some(1),
            )
            .await,
            "action_disallowed",
        );
    }
}

#[tokio::test]
async fn search_uses_the_directory_scope() {
    let h = Harness::new().await;
    let (patient, ..) = journey(&h).await;
    let hidden = ok(register(
        &h,
        "S-77",
        "Yaw Darko-Addo",
        json!({"date_of_birth": "1970-05-05", "identifiers": [{"system": "phone", "value": "020 999 8888"}]}),
    )
    .await);
    async fn found(h: &Harness, role: &str, text: &str) -> AppResult<BTreeSet<String>> {
        let page = frontdoor::search(&h.workspace(role), text, None, 10).await?;
        Ok(page["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| s(&p["id"]))
            .collect())
    }
    let only = |id: &Value| BTreeSet::from([s(id)]);
    assert_eq!(
        ok_set(found(&h, "registrar", "darko yaw").await),
        only(&hidden["id"])
    );
    assert_eq!(
        ok_set(found(&h, "registrar", "s-77").await),
        only(&hidden["id"])
    );
    assert_eq!(
        ok_set(found(&h, "registrar", "+233209998888").await),
        only(&hidden["id"])
    );
    assert_eq!(
        ok_set(found(&h, "registrar", "synthetic").await),
        only(&patient["id"])
    );
    assert_eq!(
        ok_set(found(&h, "registrar", "100%").await),
        BTreeSet::new()
    );
    // Clinical roles search only patients already in their care scope.
    assert_eq!(
        ok_set(found(&h, "clinician", "synthetic").await),
        only(&patient["id"])
    );
    assert_eq!(
        ok_set(found(&h, "clinician", "darko").await),
        BTreeSet::new()
    );
    assert_eq!(
        ok_set(found(&h, "cover", "synthetic").await),
        BTreeSet::new()
    );
    assert_eq!(
        ok_set(found(&h, "nurse", "test-1").await),
        only(&patient["id"])
    );
    let denied = found(&h, "administrator", "synthetic").await;
    assert_eq!(
        denied.as_ref().err().and_then(|e| e.code()),
        Some("action_disallowed")
    );
    for index in 0..3 {
        ok(register(
            &h,
            &format!("PAGE-{index}"),
            &format!("Paged Person{index}"),
            json!({"date_of_birth": "2000-01-01"}),
        )
        .await);
    }
    let page = ok(frontdoor::search(&h.workspace("registrar"), "paged", None, 2).await);
    let cursor = page["next_cursor"].as_str().map(str::to_string);
    let rest =
        ok(frontdoor::search(&h.workspace("registrar"), "paged", cursor.as_deref(), 2).await);
    assert!(
        page["items"].as_array().unwrap().len() == 2
            && rest["items"].as_array().unwrap().len() == 1
            && rest["next_cursor"].is_null(),
        "{page} {rest}"
    );
}

#[track_caller]
fn ok_set(result: AppResult<BTreeSet<String>>) -> BTreeSet<String> {
    match result {
        Ok(value) => value,
        Err(error) => panic!("unexpected error: {error:?}"),
    }
}

#[tokio::test]
async fn queue_orders_by_acuity_then_arrival_and_pages() {
    let h = Harness::new().await;
    let mut visits = BTreeMap::new();
    for (name, mode) in [
        ("first", "walk_in"),
        ("second", "scheduled"),
        ("third", "walk_in"),
    ] {
        let title = format!("{}{} Waiting", name[..1].to_uppercase(), &name[1..]);
        let patient = ok(register(&h, &name.to_uppercase(), &title, json!({})).await);
        visits.insert(
            name,
            ok(arrive(&h, &patient, "outpatient", json!({"arrival_mode": mode})).await),
        );
    }
    let unknown = ok(register(&h, "CRASH", "Unknown Arrival", json!({})).await);
    let crash = ok(arrive(
        &h,
        &unknown,
        "outpatient",
        json!({"arrival_mode": "emergency"}),
    )
    .await);
    assert!(
        crash["queue_priority"] == 0 && crash["acuity"].is_null(),
        "{crash}"
    );
    let id = |v: &Value| s(&v["id"]);
    let mut expected = vec![id(&crash)];
    expected.extend(["first", "second", "third"].iter().map(|n| id(&visits[n])));
    assert_eq!(queue_ids(&h, "registrar").await, expected);
    ok(triage(
        &h,
        &visits["third"],
        "nurse",
        1,
        json!({"acuity": "very_urgent"}),
    )
    .await);
    ok(triage(
        &h,
        &visits["first"],
        "nurse",
        1,
        json!({"acuity": "routine"}),
    )
    .await);
    let expected = vec![
        id(&crash),
        id(&visits["third"]),
        id(&visits["second"]),
        id(&visits["first"]),
    ];
    assert_eq!(queue_ids(&h, "registrar").await, expected);
    assert_eq!(queue_ids(&h, "nurse").await, expected);
    assert_eq!(queue_ids(&h, "clinician").await, expected);
    // An emergency arrival keeps the assessed category once a professional has triaged it.
    assert_eq!(
        ok(triage(&h, &crash, "nurse", 1, json!({"acuity": "urgent"})).await)["acuity"],
        "urgent"
    );
    assert_eq!(queue_ids(&h, "registrar").await[0], id(&visits["third"]));
    let page = ok(waiting(&h, "registrar", None, None, 3).await);
    let cursor = page["next_cursor"].as_str().map(str::to_string);
    let rest = ok(waiting(&h, "registrar", None, cursor.as_deref(), 3).await);
    let paged: Vec<String> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .chain(rest["items"].as_array().unwrap())
        .map(|i| s(&i["visit"]["id"]))
        .collect();
    assert_eq!(paged, queue_ids(&h, "registrar").await);
    assert!(rest["next_cursor"].is_null(), "{rest}");
    // Registration orders the queue but does not read the clinical assessment.
    assert!(
        page["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|i| i["triage"].is_null()),
        "{page}"
    );
    let nurse_view = ok(waiting(&h, "nurse", None, None, 30).await)["items"][0].clone();
    assert_eq!(
        nurse_view["triage"]["chief_complaint"],
        "Synthetic complaint"
    );
    assert_eq!(nurse_view["patient"]["mrn"], "THIRD");
    expect_code(
        &waiting(&h, "registrar", None, Some("not-a-cursor"), 30).await,
        "invalid_cursor",
    );
    for role in ["administrator", "credential_reviewer"] {
        expect_code(
            &waiting(&h, role, None, None, 30).await,
            "action_disallowed",
        );
    }
}

#[tokio::test]
async fn queue_and_triage_are_limited_to_the_assigned_service() {
    let h = Harness::new().await;
    let unit =
        ok(administration::configuration(&h.workspace("administrator")).await)["units"][0].clone();
    ok(h.command(
        "administrator",
        "service.create",
        json!({"code": "dental", "display_name": "Dental", "unit_id": unit["id"]}),
        None,
        None,
    )
    .await);
    let here_patient = ok(register(&h, "HERE", "Outpatient Person", json!({})).await);
    let here = ok(arrive(&h, &here_patient, "outpatient", json!({})).await);
    let there_patient = ok(register(&h, "THERE", "Dental Person", json!({})).await);
    let there = ok(arrive(&h, &there_patient, "dental", json!({})).await);
    let (here_id, there_id) = (s(&here["id"]), s(&there["id"]));
    let everything: BTreeSet<String> = queue_ids(&h, "registrar").await.into_iter().collect();
    assert_eq!(
        everything,
        BTreeSet::from([here_id.clone(), there_id.clone()])
    );
    let filtered = ok(waiting(&h, "registrar", Some("dental"), None, 30).await);
    let filtered: Vec<String> = filtered["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| s(&i["visit"]["id"]))
        .collect();
    assert_eq!(filtered, vec![there_id.clone()]);
    for role in ["nurse", "clinician"] {
        // A requested service cannot widen a clinical member's own queue.
        let seen = ok(waiting(&h, role, Some("dental"), None, 30).await);
        let seen: Vec<String> = seen["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| s(&i["visit"]["id"]))
            .collect();
        assert_eq!(seen, vec![here_id.clone()]);
        expect_code(
            &triage(&h, &there, role, 1, json!({})).await,
            "resource_unavailable",
        );
    }
    expect_code(
        &h.command(
            "clinician",
            "visit.claim",
            json!({}),
            Some(&there_id),
            Some(1),
        )
        .await,
        "resource_unavailable",
    );
    expect_code(
        &h.command(
            "nurse",
            "visit.close",
            json!({"outcome": "left_unseen", "reason": "x"}),
            Some(&there_id),
            Some(1),
        )
        .await,
        "resource_unavailable",
    );
    expect_code(
        &triage(&h, &here, "registrar", 1, json!({})).await,
        "action_disallowed",
    );
}

#[tokio::test]
async fn triage_is_append_only_evidence_and_invalidates_frozen_review() {
    let h = Harness::new().await;
    let (patient, visit, _, _, draft) = journey(&h).await;
    let (patient_id, visit_id) = (s(&patient["id"]), s(&visit["id"]));
    let frozen = intent(&h, &draft).await;
    let data = assessment(
        json!({"pain_score": 6, "red_flags": "None reported", "population_note": "Adult"}),
    );
    let first = ok(h
        .command_with_key(
            "nurse",
            "triage.record",
            data.clone(),
            Some(&visit_id),
            Some(2),
            "triage-once",
        )
        .await);
    assert_eq!(
        first,
        ok(h.command_with_key(
            "nurse",
            "triage.record",
            data,
            Some(&visit_id),
            Some(2),
            "triage-once"
        )
        .await)
    );
    assert_eq!(first["resource"]["revision"], 1);
    assert_eq!(first["resource"]["performer_id"], json!(h.id("nurse")));
    expect_code(&sign(&h, &frozen).await, "sign_context_changed");
    expect_code(
        &triage(
            &h,
            &visit,
            "nurse",
            2,
            json!({"acuity": "emergency", "acuity_reason": "Deteriorated"}),
        )
        .await,
        "version_conflict",
    );
    expect_code(
        &triage(&h, &visit, "nurse", 3, json!({"acuity": "emergency"})).await,
        "retriage_reason_required",
    );
    let second = ok(triage(
        &h,
        &visit,
        "clinician",
        3,
        json!({"acuity": "emergency", "acuity_reason": "Deteriorated"}),
    )
    .await);
    assert!(
        second["revision"] == 2 && second["performer_role"] == "clinician",
        "{second}"
    );
    for role in ["nurse", "clinician"] {
        let record = ok(chart(&h, role, &patient_id).await);
        let acuities: Vec<Value> = record["triage"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["acuity"].clone())
            .collect();
        assert_eq!(acuities, vec![json!("urgent"), json!("emergency")]);
        assert_eq!(record["visits"][0]["acuity"], "emergency");
    }
    {
        let mut uow = h.uow().await;
        let record: Triage = uow.get(&s(&second["id"])).await.unwrap();
        let saved = uow.update(&record).await;
        assert_eq!(
            saved.err().and_then(|e| e.code()),
            Some("immutable_clinical_record")
        );
    }
    for invalid in [
        json!({"pain_score": 11}),
        json!({"acuity": "blue"}),
        json!({"consciousness": "asleep"}),
    ] {
        let data = merge(
            json!({"chief_complaint": "Synthetic complaint", "duration": "2 days", "acuity": "urgent", "consciousness": "alert"}),
            invalid,
        );
        assert!(model::<TriageInput>(&data).is_err(), "{data}");
    }
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET privileges = '[\"chart.read\"]' WHERE id = '{}'",
        h.id("nurse")
    ))
    .await;
    expect_code(
        &triage(
            &h,
            &visit,
            "nurse",
            4,
            json!({"acuity_reason": "No privilege"}),
        )
        .await,
        "privilege_disallowed",
    );
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM fos_triage")
        .fetch_one(&h.tenant_pool())
        .await
        .unwrap();
    assert_eq!(count, 2);
}

#[tokio::test]
async fn claim_gives_one_clinician_responsibility() {
    let h = Harness::new().await;
    let patient = ok(register(&h, "CLAIM", "Claimed Person", json!({})).await);
    let visit = ok(arrive(&h, &patient, "outpatient", json!({})).await);
    let visit_id = s(&visit["id"]);
    expect_code(
        &h.command("nurse", "visit.claim", json!({}), Some(&visit_id), Some(1))
            .await,
        "action_disallowed",
    );
    assert_eq!(
        ok(queries::patients(&h.workspace("clinician"), None, 5).await)["items"],
        json!([])
    );
    let claimed = ok(h
        .command_with_key(
            "clinician",
            "visit.claim",
            json!({}),
            Some(&visit_id),
            Some(1),
            "c",
        )
        .await);
    assert_eq!(claimed["resource"]["holder_id"], json!(h.id("clinician")));
    assert_eq!(
        claimed,
        ok(h.command_with_key(
            "clinician",
            "visit.claim",
            json!({}),
            Some(&visit_id),
            Some(1),
            "c"
        )
        .await)
    );
    // An accepted visit is outside another clinician's scope, whatever revision is sent.
    for version in [1, 2] {
        expect_code(
            &h.command(
                "cover",
                "visit.claim",
                json!({}),
                Some(&visit_id),
                Some(version),
            )
            .await,
            "resource_unavailable",
        );
    }
    assert_eq!(
        ok(waiting(&h, "registrar", None, None, 30).await)["items"],
        json!([])
    );
    let record = ok(chart(&h, "clinician", &s(&patient["id"])).await);
    assert_eq!(record["visits"][0]["status"], "active");
    // A replayed claim does not return the receipt once the claimant lost the scope.
    h.tenant_sql(&format!(
        "UPDATE fos_scope SET holder_id = '{}', version = 2",
        h.id("cover")
    ))
    .await;
    expect_code(
        &h.command_with_key(
            "clinician",
            "visit.claim",
            json!({}),
            Some(&visit_id),
            Some(1),
            "c",
        )
        .await,
        "resource_unavailable",
    );
    expect_code(
        &queries::operation(&h.workspace("clinician"), &s(&claimed["operation_id"])).await,
        "resource_unavailable",
    );
}

#[tokio::test]
async fn concurrent_claims_have_one_winner() {
    let h = Harness::new().await;
    let patient = ok(register(&h, "RACE-CLAIM", "Raced Person", json!({})).await);
    let visit = ok(arrive(&h, &patient, "outpatient", json!({})).await);
    let visit_id = s(&visit["id"]);
    let (a, b) = tokio::join!(
        h.command(
            "clinician",
            "visit.claim",
            json!({}),
            Some(&visit_id),
            Some(1)
        ),
        h.command("cover", "visit.claim", json!({}), Some(&visit_id), Some(1)),
    );
    let results = [a, b];
    assert_eq!(
        results.iter().filter(|r| r.is_ok()).count(),
        1,
        "{results:?}"
    );
    // A RuleViolation (a coded rule refusal), not an unexpected failure.
    assert_eq!(
        results
            .iter()
            .filter(|r| r.as_ref().err().and_then(|e| e.code()).is_some())
            .count(),
        1,
        "{results:?}"
    );
}

#[tokio::test]
async fn repeated_check_in_and_unseen_outcome() {
    let h = Harness::new().await;
    let patient = ok(register(&h, "WAIT", "Waiting Person", json!({})).await);
    let visit = ok(arrive(&h, &patient, "outpatient", json!({})).await);
    let visit_id = s(&visit["id"]);
    expect_code(
        &arrive(&h, &patient, "outpatient", json!({})).await,
        "waiting_visit_exists",
    );
    expect_code(
        &h.command(
            "clinician",
            "visit.close",
            json!({"outcome": "left_unseen", "reason": "x"}),
            Some(&visit_id),
            Some(1),
        )
        .await,
        "action_disallowed",
    );
    let closed = ok(h
        .command(
            "nurse",
            "visit.close",
            json!({"outcome": "left_unseen", "reason": "Called three times; not in waiting area"}),
            Some(&visit_id),
            Some(1),
        )
        .await)["resource"]
        .clone();
    assert!(
        closed["status"] == "left_unseen" && s(&closed["disposition"]).starts_with("Called"),
        "{closed}"
    );
    assert_eq!(
        ok(waiting(&h, "registrar", None, None, 30).await)["items"],
        json!([])
    );
    expect_code(
        &triage(&h, &visit, "clinician", 2, json!({})).await,
        "resource_unavailable",
    );
    // The outcome stays visible in the visit history and a later arrival is a new visit.
    let history =
        ok(queries::visits(&h.workspace("registrar"), &s(&patient["id"]), None, 10).await);
    let statuses: Vec<Value> = history["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["status"].clone())
        .collect();
    assert_eq!(statuses, vec![json!("left_unseen")]);
    let again = ok(arrive(&h, &patient, "outpatient", json!({})).await);
    let again_id = s(&again["id"]);
    ok(h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("clinician")}),
        Some(&again_id),
        Some(1),
    )
    .await);
    expect_code(
        &h.command(
            "registrar",
            "visit.close",
            json!({"outcome": "cancelled", "reason": "x"}),
            Some(&again_id),
            Some(2),
        )
        .await,
        "visit_already_assigned",
    );
}

#[tokio::test]
async fn front_door_api_contract() {
    let h = Harness::new().await;
    let post = |role: &str, path: &str, key: &str, version: Option<i64>, body: Option<Value>| {
        let headers = headers_with(&h, role, key, version);
        let path = format!("{ROOT}{path}");
        let h = &h;
        async move { h.send(Method::POST, &path, &headers, body).await }
    };
    let body = json!({
        "mrn": "API-FD-1",
        "display_name": "Efua Synthetic",
        "date_of_birth": "1995-04-04",
        "sex": "female",
        "identifiers": [{"system": "phone", "value": "0550001111"}],
    });
    let created = post("registrar", "/patients", "p1", None, Some(body.clone())).await;
    assert_eq!(created.status, StatusCode::CREATED, "{created:?}");
    let patient = created.resource().clone();
    assert!(
        patient["sex"] == "female" && patient["record_status"] == "active",
        "{patient}"
    );
    let preview = h
        .send(
            Method::POST,
            &format!("{ROOT}/patients/matches"),
            &h.headers("registrar"),
            Some(json!({"display_name": "Synthetic Efua", "date_of_birth": "1995-04-04"})),
        )
        .await;
    assert_eq!(preview.status, StatusCode::OK, "{preview:?}");
    assert_eq!(
        preview.body["items"][0]["reasons"],
        json!(["name_and_birth_date"])
    );
    let again = merge(body.clone(), json!({"mrn": "API-FD-2"}));
    let conflict = post("registrar", "/patients", "p2", None, Some(again)).await;
    assert_eq!(conflict.status, StatusCode::CONFLICT);
    assert_eq!(conflict.code(), Some("possible_duplicate_review_required"));
    for invalid in [
        json!({"identifiers": [{"system": "passport", "value": "X"}]}),
        json!({"sex": "F"}),
        json!({"name_key": "forged"}),
        json!({"record_status": "duplicate"}),
    ] {
        let response = post(
            "registrar",
            "/patients",
            "bad",
            None,
            Some(merge(body.clone(), invalid)),
        )
        .await;
        assert_eq!(
            response.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{response:?}"
        );
    }
    let search = h
        .send(
            Method::POST,
            &format!("{ROOT}/patients/search"),
            &h.headers("registrar"),
            Some(json!({"query": "efua"})),
        )
        .await;
    let ids: Vec<Value> = search.body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].clone())
        .collect();
    assert_eq!(ids, vec![patient["id"].clone()]);
    let short = h
        .send(
            Method::POST,
            &format!("{ROOT}/patients/search"),
            &h.headers("registrar"),
            Some(json!({"query": "e"})),
        )
        .await;
    assert_eq!(short.status, StatusCode::UNPROCESSABLE_ENTITY);
    let patient_id = s(&patient["id"]);
    let detail = h
        .get("registrar", &format!("/patients/{patient_id}/identity"))
        .await;
    assert!(
        detail.status == StatusCode::OK
            && detail.body["identifiers"].as_array().unwrap().len() == 1,
        "{detail:?}"
    );
    assert_eq!(
        h.get("nurse", &format!("/patients/{patient_id}/identity"))
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    let visit = post(
        "registrar",
        "/visits",
        "v1",
        None,
        Some(json!({"patient_id": patient_id, "service": "outpatient", "reason": "Synthetic", "arrival_mode": "referral"})),
    )
    .await;
    assert!(
        visit.status == StatusCode::CREATED && visit.resource()["arrival_mode"] == "referral",
        "{visit:?}"
    );
    let visit_id = visit.id();
    let path = format!("/visits/{visit_id}/triage");
    assert_eq!(
        post("nurse", &path, "t1", None, Some(assessment(json!({}))))
            .await
            .status,
        StatusCode::PRECONDITION_REQUIRED
    );
    for invalid in [
        json!({"performer_id": patient_id}),
        json!({"revision": 9}),
        json!({"pain_score": -1}),
    ] {
        let response = post(
            "nurse",
            &path,
            "t-bad",
            Some(1),
            Some(merge(assessment(json!({})), invalid)),
        )
        .await;
        assert_eq!(
            response.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{response:?}"
        );
    }
    let recorded = post("nurse", &path, "t1", Some(1), Some(assessment(json!({})))).await;
    assert_eq!(recorded.status, StatusCode::CREATED, "{recorded:?}");
    let queue = h.get("clinician", "/queue?limit=1").await;
    assert_eq!(queue.status, StatusCode::OK, "{queue:?}");
    assert_eq!(
        queue.body["items"][0]["triage"]["id"],
        recorded.resource()["id"]
    );
    assert_eq!(
        h.get("registrar", "/queue?after=bad").await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        h.get("administrator", "/queue").await.status,
        StatusCode::FORBIDDEN
    );
    let claim = post(
        "clinician",
        &format!("/visits/{visit_id}/claim"),
        "c1",
        Some(2),
        None,
    )
    .await;
    assert_eq!(claim.status, StatusCode::OK, "{claim:?}");
    let close = post(
        "registrar",
        &format!("/visits/{visit_id}/close"),
        "x1",
        Some(3),
        Some(json!({"outcome": "cancelled", "reason": "Synthetic"})),
    )
    .await;
    assert_eq!(close.status, StatusCode::CONFLICT, "{close:?}");
}

#[tokio::test]
async fn common_names_neither_hide_a_candidate_nor_skip_review() {
    let h = Harness::new().await;
    let mut ids: Vec<(String, String)> = Vec::new();
    for day in 1..26 {
        let born = format!("1990-01-{day:02}");
        let patient = ok(register(
            &h,
            &format!("COMMON-{day}"),
            "Kwame Mensah",
            json!({"date_of_birth": born}),
        )
        .await);
        ids.push((born, s(&patient["id"])));
    }
    let by_date: BTreeMap<String, String> = ids.iter().cloned().collect();
    // Many same-name records with other birth dates do not crowd out the real candidate.
    for born in ["1990-01-01", "1990-01-25"] {
        assert_eq!(
            matches(&h, "Kwame Mensah", json!({"date_of_birth": born})).await,
            reasons(&[(&by_date[born], &["name_and_birth_date"])])
        );
    }
    assert_eq!(
        matches(&h, "Kwame Mensah", json!({"date_of_birth": "1991-06-06"})).await,
        reasons(&[])
    );
    let preview = ok(matches_of(&h, "registrar", json!({"display_name": "Kwame Mensah"})).await);
    assert!(
        preview["truncated"] == true && preview["items"].as_array().unwrap().len() == 20,
        "{preview}"
    );
    // Too many to review cannot be acknowledged away; a birth date narrows them.
    let first_twenty: Vec<String> = ids.iter().take(20).map(|(_, id)| id.clone()).collect();
    expect_code(
        &register(
            &h,
            "COMMON-X",
            "Kwame Mensah",
            json!({"acknowledged_candidates": first_twenty, "duplicate_review_reason": "Unknown birth date"}),
        )
        .await,
        "duplicate_candidates_exceed_review",
    );
    ok(register(
        &h,
        "COMMON-X",
        "Kwame Mensah",
        json!({"date_of_birth": "1991-06-06"}),
    )
    .await);
}

#[tokio::test]
async fn demographic_correction_keeps_history_and_rechecks_duplicates() {
    let h = Harness::new().await;
    let earlier = ok(register(
        &h,
        "DC-1",
        "Abena Owusu",
        json!({"date_of_birth": "1988-03-04"}),
    )
    .await);
    let patient = ok(register(
        &h,
        "DC-2",
        "Abina Owusu",
        json!({"date_of_birth": "1988-03-04", "sex": "female"}),
    )
    .await);
    let (earlier_id, patient_id) = (s(&earlier["id"]), s(&patient["id"]));
    let raw = |changes: Value| {
        merge(
            json!({
                "display_name": "Abina Owusu",
                "date_of_birth": "1988-03-04",
                "sex": "female",
                "identity_certainty": "patient_reported",
                "reason": "Checked against the national ID card",
            }),
            changes,
        )
    };
    let body = |changes: Value| {
        model::<CorrectInput>(&raw(changes))
            .expect("valid correction")
            .1
    };
    for role in ["nurse", "clinician", "administrator"] {
        expect_code(
            &h.command(
                role,
                "patient.correct",
                body(json!({})),
                Some(&patient_id),
                Some(1),
            )
            .await,
            "action_disallowed",
        );
    }
    expect_code(
        &h.command(
            "registrar",
            "patient.correct",
            body(json!({})),
            Some(&patient_id),
            Some(1),
        )
        .await,
        "no_change",
    );
    assert!(model::<CorrectInput>(&raw(json!({"reason": ""}))).is_err());
    assert!(model::<CorrectInput>(&raw(json!({"date_of_birth": "2999-01-01"}))).is_err());
    let corrected =
        body(json!({"display_name": "Abena Owusu", "identity_certainty": "document_verified"}));
    let change = ok(h
        .command_with_key(
            "registrar",
            "patient.correct",
            corrected.clone(),
            Some(&patient_id),
            Some(1),
            "c",
        )
        .await);
    assert_eq!(
        change,
        ok(h.command_with_key(
            "registrar",
            "patient.correct",
            corrected,
            Some(&patient_id),
            Some(1),
            "c"
        )
        .await)
    );
    let change = change["resource"].clone();
    assert_eq!(change["before"]["display_name"], "Abina Owusu");
    assert_eq!(change["after"]["display_name"], "Abena Owusu");
    assert_eq!(change["changed_by"], json!(h.id("registrar")));
    expect_code(
        &h.command(
            "registrar",
            "patient.correct",
            body(json!({"sex": "male"})),
            Some(&patient_id),
            Some(1),
        )
        .await,
        "version_conflict",
    );
    let detail = ok(identity(&h, "registrar", &patient_id).await);
    assert_eq!(detail["patient"]["display_name"], "Abena Owusu");
    assert_eq!(detail["patient"]["identity_certainty"], "document_verified");
    let change_reasons: Vec<Value> = detail["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["reason"].clone())
        .collect();
    assert_eq!(
        change_reasons,
        vec![json!("Checked against the national ID card")]
    );
    // The corrected name now matches an earlier record, which opens a review instead of hiding it.
    let pairs: Vec<(Value, Value)> = detail["reviews"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["other"]["id"].clone(), r["status"].clone()))
        .collect();
    assert_eq!(pairs, vec![(json!(earlier_id), json!("open"))]);
    assert!(
        s(&detail["reviews"][0]["opened_reason"]).starts_with("Details corrected"),
        "{detail}"
    );
    // Search finds the record under its corrected name only.
    let found = ok(frontdoor::search(&h.workspace("registrar"), "abena", None, 10).await);
    let found: BTreeSet<String> = found["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| s(&p["id"]))
        .collect();
    assert_eq!(
        found,
        BTreeSet::from([earlier_id.clone(), patient_id.clone()])
    );
    let gone = ok(frontdoor::search(&h.workspace("registrar"), "abina", None, 10).await);
    assert_eq!(gone["items"], json!([]));
    let again = ok(h
        .command(
            "registrar",
            "patient.correct",
            body(json!({"display_name": "Abena Owusu", "sex": "other"})),
            Some(&patient_id),
            Some(2),
        )
        .await);
    assert_eq!(again["resource"]["before"]["sex"], "female");
    let detail = ok(identity(&h, "registrar", &patient_id).await);
    assert!(
        detail["changes"].as_array().unwrap().len() == 2
            && detail["reviews"].as_array().unwrap().len() == 1,
        "{detail}"
    );
    {
        let mut uow = h.uow().await;
        let record: DemographicChange = uow.get(&s(&change["id"])).await.unwrap();
        let saved = uow.update(&record).await;
        assert_eq!(
            saved.err().and_then(|e| e.code()),
            Some("immutable_clinical_record")
        );
    }
    let response = h
        .mutate(
            Method::POST,
            "registrar",
            &format!("/patients/{patient_id}/demographics"),
            "api",
            Some(3),
            merge(
                body(json!({"display_name": "Abena Owusu", "sex": "female"})),
                json!({"mrn": "CHANGED"}),
            ),
        )
        .await;
    assert_eq!(
        response.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "{response:?}"
    );
}

// --- test_identity_merge_and_links.py -----------------------------------------------------

async fn second_record(h: &Harness, first: &Value) -> (Value, Value, Value) {
    let other = ok(register(
        h,
        "D-9",
        "Patient Synthetic",
        json!({"acknowledged_candidates": [first["id"]], "duplicate_review_reason": "Registered without the earlier folder"}),
    )
    .await);
    let visit = ok(arrive(h, &other, "outpatient", json!({})).await);
    ok(h.command(
        "registrar",
        "visit.assign",
        json!({"receiver_id": h.id("cover")}),
        Some(&s(&visit["id"])),
        Some(1),
    )
    .await);
    let review = ok(identity(h, "registrar", &s(&other["id"])).await)["reviews"][0].clone();
    (other, visit, review)
}

async fn decide(
    h: &Harness,
    review: &Value,
    decision: &str,
    surviving: Option<&str>,
    version: i64,
) -> AppResult<Value> {
    let body =
        json!({"decision": decision, "surviving_id": surviving, "reason": "Synthetic evidence"});
    h.command(
        "registrar",
        "identity.resolve",
        body,
        Some(&s(&review["id"])),
        Some(version),
    )
    .await
}

async fn allergies(h: &Harness, role: &str, patient: &Value) -> Vec<(String, Option<String>)> {
    let record = ok(chart(h, role, &s(&patient["id"])).await);
    record["structured"]["allergy"]["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| (s(&f["label"]), f["origin_mrn"].as_str().map(str::to_string)))
        .collect()
}

/// `test_structured_chart.payload("allergy", **changes)`.
fn allergy(changes: Value) -> Value {
    merge(
        json!({
            "label": "Synthetic allergy",
            "source": "patient",
            "source_detail": "Patient interview",
            "effective_at": iso_now_minus(1),
            "reaction": "Synthetic reported rash",
            "severity": "unknown",
        }),
        changes,
    )
}

fn pair(label: &str, origin: Option<&str>) -> (String, Option<String>) {
    (label.to_string(), origin.map(str::to_string))
}

#[tokio::test]
async fn duplicate_decision_merges_the_view_and_reopening_splits_it() {
    let h = Harness::new().await;
    let (patient, visit, _, _, draft) = journey(&h).await;
    let (other, other_visit, review) = second_record(&h, &patient).await;
    let visit_id = s(&visit["id"]);
    let other_visit_id = s(&other_visit["id"]);
    let mine = ok(h
        .command(
            "clinician",
            "allergy.record",
            allergy(json!({"label": "Recorded on first"})),
            Some(&visit_id),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let theirs = ok(h
        .command(
            "cover",
            "allergy.record",
            allergy(json!({"label": "Recorded on second"})),
            Some(&other_visit_id),
            Some(2),
        )
        .await)["resource"]
        .clone();
    let theirs_id = s(&theirs["id"]);
    assert_eq!(
        allergies(&h, "clinician", &patient).await,
        vec![pair("Recorded on first", None)]
    );
    expect_code(
        &chart_queries::history(&h.workspace("clinician"), "allergy", &theirs_id, 0, 5).await,
        "resource_unavailable",
    );
    let frozen = intent(&h, &draft).await;
    ok(decide(&h, &review, "duplicate", Some(&s(&patient["id"])), 1).await);
    // Both care teams now see every fact, each named by the record it was written on.
    assert_eq!(
        allergies(&h, "clinician", &patient).await,
        vec![
            pair("Recorded on first", None),
            pair("Recorded on second", Some("D-9"))
        ]
    );
    assert_eq!(
        allergies(&h, "cover", &other).await,
        vec![
            pair("Recorded on first", Some("TEST-1")),
            pair("Recorded on second", None)
        ]
    );
    let history =
        ok(chart_queries::history(&h.workspace("clinician"), "allergy", &theirs_id, 0, 5).await);
    assert_eq!(history["items"][0]["id"], json!(theirs_id));
    // The merge changed what the signer reviewed.
    expect_code(&sign(&h, &frozen).await, "sign_context_changed");
    let section =
        ok(chart(&h, "clinician", &s(&patient["id"])).await)["structured"]["allergy"].clone();
    let review_body = json!({
        "section": "allergy",
        "facts_hash": section["facts_hash"],
        "decision": "none_reported",
        "source": "patient",
        "source_detail": "Asked the patient",
    });
    expect_code(
        &h.command(
            "clinician",
            "chart.review",
            review_body.clone(),
            Some(&visit_id),
            Some(2),
        )
        .await,
        "current_facts_require_resolution",
    );
    let reviewed = ok(h
        .command(
            "clinician",
            "chart.review",
            merge(review_body, json!({"decision": "reviewed"})),
            Some(&visit_id),
            Some(2),
        )
        .await);
    let mut fact_ids: Vec<String> = reviewed["resource"]["fact_ids"]
        .as_array()
        .unwrap()
        .iter()
        .map(s)
        .collect();
    fact_ids.sort();
    let mut expected = vec![s(&mine["id"]), theirs_id.clone()];
    expected.sort();
    assert_eq!(fact_ids, expected);
    // Evidence stays on its own record: it cannot be superseded from the other record.
    let correction = allergy(
        json!({"label": "Rewritten", "amends_id": theirs_id, "correction_reason": "From the other record"}),
    );
    expect_code(
        &h.command(
            "clinician",
            "allergy.record",
            correction,
            Some(&visit_id),
            Some(2),
        )
        .await,
        "patient_context_mismatch",
    );
    // A later fact on either record makes the other record's review stale.
    ok(h.command(
        "cover",
        "allergy.record",
        allergy(json!({"label": "Later"})),
        Some(&other_visit_id),
        Some(2),
    )
    .await);
    let section =
        ok(chart(&h, "clinician", &s(&patient["id"])).await)["structured"]["allergy"].clone();
    assert!(
        section["reviews"][0]["stale"] == true && section["items"].as_array().unwrap().len() == 3,
        "{section}"
    );
    ok(decide(&h, &review, "open", None, 2).await);
    assert_eq!(
        allergies(&h, "clinician", &patient).await,
        vec![pair("Recorded on first", None)]
    );
    assert_eq!(allergies(&h, "cover", &other).await.len(), 2);
    expect_code(
        &chart_queries::history(&h.workspace("clinician"), "allergy", &theirs_id, 0, 5).await,
        "resource_unavailable",
    );
}

#[tokio::test]
async fn merged_view_gives_no_note_access_and_chains_stay_one_person() {
    let h = Harness::new().await;
    let (patient, ..) = journey(&h).await;
    let (other, other_visit, review) = second_record(&h, &patient).await;
    let (patient_id, other_id) = (s(&patient["id"]), s(&other["id"]));
    ok(decide(&h, &review, "duplicate", Some(&patient_id), 1).await);
    // Structured facts are shared; visits, notes and observations stay scoped.
    let record = ok(chart(&h, "cover", &other_id).await);
    let visit_ids: Vec<Value> = record["visits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["id"].clone())
        .collect();
    assert_eq!(visit_ids, vec![other_visit["id"].clone()]);
    assert!(
        record["drafts"] == json!([]) && record["encounters"] == json!([]),
        "{record}"
    );
    expect_code(
        &chart(&h, "cover", &patient_id).await,
        "resource_unavailable",
    );
    let third = ok(register(
        &h,
        "D-10",
        "Synthetic Patient",
        json!({"acknowledged_candidates": [patient_id, other_id], "duplicate_review_reason": "Third folder"}),
    )
    .await);
    let third_id = s(&third["id"]);
    let reviews = ok(identity(&h, "registrar", &third_id).await)["reviews"].clone();
    let with_first = reviews
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["other"]["id"] == json!(patient_id))
        .unwrap()
        .clone();
    ok(decide(&h, &with_first, "duplicate", Some(&third_id), 1).await);
    let mut uow = h.uow().await;
    let group = person::person_ids(&mut uow, std::slice::from_ref(&other_id))
        .await
        .unwrap();
    let group: BTreeSet<String> = group.into_iter().collect();
    assert_eq!(group, BTreeSet::from([patient_id, other_id, third_id]));
}

#[tokio::test]
async fn account_link_is_confirmed_only_by_its_holder() {
    let h = Harness::new().await;
    let patient = ok(register(
        &h,
        "L-1",
        "Linked Person",
        json!({"date_of_birth": "1990-01-01"}),
    )
    .await);
    let patient_id = s(&patient["id"]);
    for role in ["nurse", "clinician", "administrator"] {
        expect_code(
            &h.command(role, "link.request", json!({}), Some(&patient_id), Some(1))
                .await,
            "action_disallowed",
        );
    }
    let first = ok(h
        .command_with_key(
            "registrar",
            "link.request",
            json!({}),
            Some(&patient_id),
            Some(1),
            "l",
        )
        .await);
    let code = s(&first["link_code"]);
    assert!(
        code.chars().count() == 10 && first["resource"].get("code_hash").is_some(),
        "{first}"
    );
    // The code is disclosed once; a replay returns the receipt without it.
    let replay = ok(h
        .command_with_key(
            "registrar",
            "link.request",
            json!({}),
            Some(&patient_id),
            Some(1),
            "l",
        )
        .await);
    assert!(
        replay.get("link_code").is_none() && replay["resource"]["id"] == first["resource"]["id"],
        "{replay}"
    );
    expect_code(
        &h.command(
            "registrar",
            "link.request",
            json!({}),
            Some(&patient_id),
            Some(1),
        )
        .await,
        "patient_link_exists",
    );
    let detail = ok(identity(&h, "registrar", &patient_id).await);
    let statuses: Vec<Value> = detail["links"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["status"].clone())
        .collect();
    assert_eq!(statuses, vec![json!("pending")]);
    let link = detail["links"][0].as_object().unwrap();
    assert!(
        !link.contains_key("code_hash") && !link.contains_key("medapp_subject"),
        "{link:?}"
    );

    let (account, stranger) = (identifier(), identifier());
    let confirm = format!("{ROOT}/me/links/confirm");
    assert_eq!(
        h.send(Method::POST, &confirm, &[], Some(json!({"code": code})))
            .await
            .status,
        StatusCode::UNAUTHORIZED
    );
    let wrong = h
        .send(
            Method::POST,
            &confirm,
            &holder(&account),
            Some(json!({"code": "AAAAAAAAAA"})),
        )
        .await;
    assert!(
        wrong.status == StatusCode::CONFLICT && wrong.code() == Some("link_code_unavailable"),
        "{wrong:?}"
    );
    let spaced = format!("{}-{}", &code[..5], &code[5..]).to_lowercase();
    let done = h
        .send(
            Method::POST,
            &confirm,
            &holder(&account),
            Some(json!({"code": spaced})),
        )
        .await;
    assert_eq!(done.status, StatusCode::OK, "{done:?}");
    assert!(
        done.body["facility_name"] == "Synthetic clinic"
            && !done.body.to_string().contains("patient"),
        "{done:?}"
    );
    // Single use.
    let again = h
        .send(
            Method::POST,
            &confirm,
            &holder(&stranger),
            Some(json!({"code": code})),
        )
        .await;
    assert_eq!(again.status, StatusCode::CONFLICT);
    let (status, subject): (String, Option<String>) =
        sqlx::query_as("SELECT status, medapp_subject FROM fos_patient_link")
            .fetch_one(&h.tenant_pool())
            .await
            .unwrap();
    assert_eq!(
        (status.as_str(), subject),
        ("active", Some(account.clone()))
    );
    let mine = h
        .send(
            Method::GET,
            &format!("{ROOT}/me/links"),
            &holder(&account),
            None,
        )
        .await;
    let mine: Vec<Value> = mine.body["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["id"].clone())
        .collect();
    assert_eq!(mine, vec![first["resource"]["id"].clone()]);
    assert_eq!(
        h.send(
            Method::GET,
            &format!("{ROOT}/me/links"),
            &holder(&stranger),
            None
        )
        .await
        .body["items"],
        json!([])
    );
    // The same account on a second local record is refused: that is a duplicate to resolve.
    let other = ok(register(
        &h,
        "L-2",
        "Other Person",
        json!({"date_of_birth": "1991-01-01"}),
    )
    .await);
    let second = ok(h
        .command(
            "registrar",
            "link.request",
            json!({}),
            Some(&s(&other["id"])),
            Some(1),
        )
        .await);
    let clash = h
        .send(
            Method::POST,
            &confirm,
            &holder(&account),
            Some(json!({"code": second["link_code"]})),
        )
        .await;
    assert!(
        clash.status == StatusCode::CONFLICT && clash.code() == Some("account_already_linked"),
        "{clash:?}"
    );
    let link_id = s(&first["resource"]["id"]);
    let revoke = format!("{ROOT}/me/links/{link_id}/revoke");
    assert_eq!(
        h.send(Method::POST, &revoke, &holder(&stranger), None)
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        h.send(Method::POST, &revoke, &holder(&account), None)
            .await
            .status,
        StatusCode::OK
    );
    assert_eq!(
        h.send(Method::POST, &revoke, &holder(&account), None)
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    let detail = ok(identity(&h, "registrar", &patient_id).await);
    assert_eq!(detail["links"][0]["ended_by"], "account_holder");
}

#[tokio::test]
async fn staff_end_expiry_and_api_contract() {
    let h = Harness::new().await;
    let patient = ok(register(&h, "L-3", "Expiring Person", json!({})).await);
    let patient_id = s(&patient["id"]);
    let path = format!("{ROOT}/patients/{patient_id}/medapp-link");
    assert_eq!(
        h.send(
            Method::POST,
            &path,
            &headers_with(&h, "registrar", "request", None),
            None
        )
        .await
        .status,
        StatusCode::PRECONDITION_REQUIRED
    );
    let created = h
        .send(
            Method::POST,
            &path,
            &headers_with(&h, "registrar", "request", Some(1)),
            None,
        )
        .await;
    assert!(
        created.status == StatusCode::CREATED
            && s(&created.body["link_code"]).chars().count() == 10,
        "{created:?}"
    );
    let link = created.resource().clone();
    h.tenant_sql("UPDATE fos_patient_link SET expires_at = now() - interval '1 second'")
        .await;
    let token = holder(&identifier());
    let expired = h
        .send(
            Method::POST,
            &format!("{ROOT}/me/links/confirm"),
            &token,
            Some(json!({"code": created.body["link_code"]})),
        )
        .await;
    assert_eq!(expired.status, StatusCode::CONFLICT, "{expired:?}");
    // An expired request is closed and replaced; it never becomes confirmable again.
    let renewed = ok(h
        .command(
            "registrar",
            "link.request",
            json!({}),
            Some(&patient_id),
            Some(1),
        )
        .await);
    let detail = ok(identity(&h, "registrar", &patient_id).await);
    let statuses: Vec<Value> = detail["links"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x["status"].clone())
        .collect();
    assert_eq!(statuses, vec![json!("ended"), json!("pending")]);
    assert_eq!(detail["links"][0]["id"], link["id"]);
    let end = format!("{ROOT}/patient-links/{}/end", s(&renewed["resource"]["id"]));
    let ended = h
        .send(
            Method::POST,
            &end,
            &headers_with(&h, "registrar", "end", Some(1)),
            Some(json!({"reason": "Requested on the wrong record"})),
        )
        .await;
    assert!(
        ended.status == StatusCode::OK && ended.resource()["status"] == "ended",
        "{ended:?}"
    );
    assert!(ended.body.get("link_code").is_none(), "{ended:?}");
    let denied = h
        .send(
            Method::POST,
            &end,
            &headers_with(&h, "nurse", "end2", Some(2)),
            Some(json!({"reason": "x"})),
        )
        .await;
    assert_eq!(denied.status, StatusCode::FORBIDDEN, "{denied:?}");
    let late = h
        .send(
            Method::POST,
            &format!("{ROOT}/me/links/confirm"),
            &token,
            Some(json!({"code": renewed["link_code"]})),
        )
        .await;
    assert_eq!(late.status, StatusCode::CONFLICT, "{late:?}");
}

#[tokio::test]
async fn link_code_guessing_is_limited_per_account() {
    let h = Harness::new().await;
    let patient = ok(register(&h, "L-9", "Guessed Person", json!({})).await);
    let link = ok(h
        .command(
            "registrar",
            "link.request",
            json!({}),
            Some(&s(&patient["id"])),
            Some(1),
        )
        .await);
    let link_code = s(&link["link_code"]);
    let (guesser, owner) = (identifier(), identifier());
    let confirm = format!("{ROOT}/me/links/confirm");
    let guess = |subject: String, code: String| {
        let confirm = confirm.clone();
        let h = &h;
        async move {
            h.send(
                Method::POST,
                &confirm,
                &holder(&subject),
                Some(json!({"code": code})),
            )
            .await
            .status
            .as_u16()
        }
    };
    let wrong = || "AAAAAAAAAA".to_string();
    let mut statuses = Vec::new();
    for _ in 0..5 {
        statuses.push(guess(guesser.clone(), wrong()).await);
    }
    assert_eq!(statuses, vec![409; 5]);
    // Further attempts are refused before any code is looked up, even the right one.
    assert_eq!(guess(guesser.clone(), link_code.clone()).await, 429);
    let refused = h
        .send(
            Method::POST,
            &confirm,
            &holder(&guesser),
            Some(json!({"code": "AAAAAAAAAA"})),
        )
        .await;
    assert_eq!(
        refused.code(),
        Some("link_attempts_exceeded"),
        "{refused:?}"
    );
    // Another account is unaffected, and a success clears its own count.
    assert_eq!(guess(owner.clone(), wrong()).await, 409);
    assert_eq!(guess(owner.clone(), link_code.clone()).await, 200);
    let remaining: i64 =
        sqlx::query_scalar("SELECT count(*) FROM fos_link_attempt WHERE subject = $1")
            .bind(&owner)
            .fetch_one(&h.services.control)
            .await
            .unwrap();
    assert_eq!(remaining, 0);
    // The window ends after fifteen minutes.
    h.control_sql("UPDATE fos_link_attempt SET window_started_at = now() - interval '16 minutes'")
        .await;
    assert_eq!(guess(guesser.clone(), wrong()).await, 409);
}
