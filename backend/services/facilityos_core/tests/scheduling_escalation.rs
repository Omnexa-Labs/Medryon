//! Ports `test_scheduling.py` and `test_escalation.py`.

mod common;

use std::collections::{BTreeMap, BTreeSet};

use axum::http::{Method, StatusCode};
use common::*;
use facilityos::application::{
    administration, escalation, frontdoor, notifications, queries, scheduling,
};
use facilityos::domain::escalation::Escalation;
use facilityos::infrastructure::beat;
use facilityos::infrastructure::timers::{escalate_overdue, raise_unacknowledged};
use facilityos::time::now;
use facilityos::AppResult;
use serde_json::{json, Value};

// --- helpers (test_front_door / test_clinical_journey / test_escalation / test_scheduling) ---

fn resource(result: AppResult<Value>) -> Value {
    result.expect("command succeeds")["resource"].clone()
}

fn s(value: &Value, key: &str) -> String {
    value[key]
        .as_str()
        .unwrap_or_else(|| panic!("{key} in {value}"))
        .to_string()
}

#[track_caller]
fn rule<T: std::fmt::Debug>(result: AppResult<T>, expected: &str) {
    match result {
        Err(e) => assert_eq!(e.code(), Some(expected), "expected {expected}, got {e:?}"),
        Ok(v) => panic!("expected {expected}, got Ok({v:?})"),
    }
}

fn merge(base: Value, extra: Value) -> Value {
    let mut base = base;
    if let (Some(b), Some(e)) = (base.as_object_mut(), extra.as_object()) {
        for (k, v) in e {
            b.insert(k.clone(), v.clone());
        }
    }
    base
}

async fn register(h: &Harness, mrn: &str, name: &str) -> Value {
    h.register(mrn, name).await["resource"].clone()
}

async fn arrive_in(h: &Harness, patient: &Value, service: &str, fields: Value) -> AppResult<Value> {
    let body = merge(
        json!({"patient_id": s(patient, "id"), "service": service, "reason": "Synthetic arrival"}),
        fields,
    );
    Ok(h.command("registrar", "visit.create", body, None, None)
        .await?["resource"]
        .clone())
}

async fn arrive(h: &Harness, patient: &Value) -> Value {
    arrive_in(h, patient, "outpatient", json!({}))
        .await
        .expect("arrive")
}

async fn triage(h: &Harness, visit: &Value, acuity: &str) -> Value {
    let body = json!({"chief_complaint": "Synthetic complaint", "duration": "2 days", "acuity": acuity, "consciousness": "alert"});
    resource(
        h.command(
            "nurse",
            "triage.record",
            body,
            Some(&s(visit, "id")),
            Some(1),
        )
        .await,
    )
}

async fn waiting(h: &Harness, role: &str, service: Option<&str>) -> Value {
    frontdoor::queue(&h.workspace(role), service, None, 30)
        .await
        .expect("queue")
}

async fn journey(h: &Harness) -> (Value, Value) {
    let patient = resource(
        h.command(
            "registrar",
            "patient.register",
            json!({"mrn": "TEST-1", "display_name": "Synthetic Patient"}),
            None,
            None,
        )
        .await,
    );
    let visit = resource(
        h.command("registrar", "visit.create", json!({"patient_id": s(&patient, "id"), "service": "outpatient", "reason": "Synthetic"}), None, None)
            .await,
    );
    let visit_id = s(&visit, "id");
    resource(
        h.command(
            "registrar",
            "visit.assign",
            json!({"receiver_id": h.id("clinician")}),
            Some(&visit_id),
            Some(1),
        )
        .await,
    );
    let encounter = resource(
        h.command(
            "clinician",
            "encounter.start",
            json!({}),
            Some(&visit_id),
            Some(2),
        )
        .await,
    );
    resource(
        h.command(
            "clinician",
            "note.edit",
            json!({"content": "Synthetic reviewed documentation"}),
            Some(&s(&encounter, "id")),
            Some(1),
        )
        .await,
    );
    (patient, visit)
}

fn settings() -> Value {
    json!({
        "queue_capacity": null,
        "clinician_capacity": null,
        "escalation_lead_id": null,
        "escalation_after_minutes": null,
        "result_limit_minutes": null,
    })
}

async fn sweep(h: &Harness) -> usize {
    escalate_overdue(&h.tenant_pool(), AUTHORITY, 100)
        .await
        .expect("sweep")
}

async fn raised(h: &Harness) -> usize {
    raise_unacknowledged(&h.tenant_pool(), AUTHORITY, 100)
        .await
        .expect("raise")
}

async fn service_config(h: &Harness, code: &str) -> Value {
    let config = administration::configuration(&h.workspace("administrator"))
        .await
        .expect("configuration");
    config["services"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["code"] == code)
        .expect("service")
        .clone()
}

async fn limits(h: &Harness, values: Value, extra: Value) -> AppResult<Value> {
    let service = service_config(h, "outpatient").await;
    let body = merge(
        merge(
            json!({"display_name": service["display_name"], "unit_id": service["unit_id"], "active": true, "waiting_limits": values}),
            settings(),
        ),
        extra,
    );
    h.command(
        "administrator",
        "service.update",
        body,
        Some(&s(&service, "id")),
        service["version"].as_i64(),
    )
    .await
}

async fn waited(h: &Harness, visit: &Value, minutes: i64) {
    h.tenant_sql(&format!(
        "UPDATE fos_visit SET registered_at = now() - interval '{minutes} minutes' WHERE id = '{}'",
        s(visit, "id")
    ))
    .await;
}

async fn inbox(h: &Harness, role: &str) -> AppResult<Value> {
    escalation::inbox(&h.workspace(role), None, 30).await
}

async fn nurse_inbox(h: &Harness) -> Value {
    inbox(h, "nurse").await.expect("inbox")
}

async fn notices(h: &Harness, role: &str, unread: bool) -> Value {
    notifications::mine(&h.workspace(role), unread, None, 30)
        .await
        .expect("notifications")
}

async fn aged(h: &Harness, minutes: i64) {
    h.tenant_sql(&format!(
        "UPDATE fos_escalation SET opened_at = now() - interval '{minutes} minutes'"
    ))
    .await;
}

async fn escalation_row(h: &Harness, id: &str) -> Escalation {
    let mut uow = h.uow().await;
    let row: Escalation = uow.get(id).await.unwrap();
    uow.commit().await.unwrap();
    row
}

async fn count(h: &Harness, sql: &str) -> i64 {
    let row: (i64,) = sqlx::query_as(sql)
        .fetch_one(&h.tenant_pool())
        .await
        .unwrap();
    row.0
}

fn ids(items: &Value, key: &str) -> Vec<String> {
    items
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i[key].as_str().unwrap().to_string())
        .collect()
}

async fn session_as(
    h: &Harness,
    capacity: i64,
    service: &str,
    starts_in: i64,
    role: &str,
    fields: Value,
) -> AppResult<Value> {
    let body = merge(
        json!({
            "service": service,
            "starts_at": iso_now_plus(starts_in * 60),
            "ends_at": iso_now_plus((starts_in + 4) * 60),
            "capacity": capacity,
            "clinician_id": null,
            "note": "",
        }),
        fields,
    );
    Ok(h.command(role, "session.create", body, None, None).await?["resource"].clone())
}

async fn session(h: &Harness, capacity: i64, starts_in: i64) -> Value {
    session_as(h, capacity, "outpatient", starts_in, "registrar", json!({}))
        .await
        .expect("session")
}

async fn book_with(
    h: &Harness,
    patient: &Value,
    clinic: &Value,
    key: Option<&str>,
    reason: &str,
) -> AppResult<Value> {
    let body =
        json!({"patient_id": s(patient, "id"), "session_id": s(clinic, "id"), "reason": reason});
    let result = match key {
        Some(key) => {
            h.command_with_key("registrar", "appointment.book", body, None, None, key)
                .await
        }
        None => {
            h.command("registrar", "appointment.book", body, None, None)
                .await
        }
    };
    Ok(result?["resource"].clone())
}

async fn book(h: &Harness, patient: &Value, clinic: &Value) -> AppResult<Value> {
    book_with(h, patient, clinic, None, "Synthetic review").await
}

async fn remaining(h: &Harness, clinic: &Value) -> i64 {
    let page = scheduling::sessions(
        &h.workspace("registrar"),
        None,
        now().plus_minutes(-24 * 60),
        None,
        50,
    )
    .await
    .expect("sessions");
    page["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == clinic["id"])
        .expect("session listed")["remaining"]
        .as_i64()
        .unwrap()
}

async fn dental(h: &Harness) {
    let config = administration::configuration(&h.workspace("administrator"))
        .await
        .unwrap();
    let unit = config["units"][0].clone();
    h.command(
        "administrator",
        "service.create",
        json!({"code": "dental", "display_name": "Dental", "unit_id": unit["id"]}),
        None,
        None,
    )
    .await
    .expect("dental");
}

fn sorted_statuses(items: &Value) -> Vec<String> {
    let mut v = ids(items, "status");
    v.sort();
    v
}

fn headers(h: &Harness, role: &str, key: &str, matched: Option<i64>) -> Vec<(String, String)> {
    let mut headers = h.headers(role);
    headers.push(("Idempotency-Key".into(), key.into()));
    if let Some(m) = matched {
        headers.push(("If-Match".into(), m.to_string()));
    }
    headers
}

// --- test_scheduling.py --------------------------------------------------------------------

#[tokio::test]
async fn booking_protects_capacity_and_is_idempotent() {
    let h = Harness::new().await;
    let clinic = session_as(
        &h,
        2,
        "outpatient",
        1,
        "registrar",
        json!({"clinician_id": h.id("clinician")}),
    )
    .await
    .unwrap();
    let mut patients = Vec::new();
    for i in 0..3 {
        patients.push(register(&h, &format!("B-{i}"), &format!("Booked Person{i}")).await);
    }
    let first = book_with(&h, &patients[0], &clinic, Some("once"), "Synthetic review")
        .await
        .unwrap();
    assert_eq!(
        first,
        book_with(&h, &patients[0], &clinic, Some("once"), "Synthetic review")
            .await
            .unwrap()
    );
    assert_eq!(
        (first["status"].as_str(), first["service"].as_str()),
        (Some("booked"), Some("outpatient"))
    );
    rule(book(&h, &patients[0], &clinic).await, "appointment_exists");
    book(&h, &patients[1], &clinic).await.unwrap();
    assert_eq!(remaining(&h, &clinic).await, 0);
    rule(book(&h, &patients[2], &clinic).await, "session_full");
    // A booking alone grants nothing: the session clinician still has no patient or chart.
    assert_eq!(
        queries::patients(&h.workspace("clinician"), None, 5)
            .await
            .unwrap()["items"],
        json!([])
    );
    rule(
        queries::chart(&h.workspace("clinician"), &s(&patients[0], "id"), None).await,
        "resource_unavailable",
    );
    assert_eq!(waiting(&h, "registrar", None).await["items"], json!([]));
    let first_id = s(&first, "id");
    let cancelled = h
        .command(
            "registrar",
            "appointment.cancel",
            json!({"reason": "Patient phoned"}),
            Some(&first_id),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(cancelled["resource"]["status"], "cancelled");
    assert_eq!(remaining(&h, &clinic).await, 1);
    rule(
        h.command(
            "registrar",
            "appointment.cancel",
            json!({"reason": "Again"}),
            Some(&first_id),
            Some(1),
        )
        .await,
        "version_conflict",
    );
    book(&h, &patients[2], &clinic).await.unwrap();
    for role in ["nurse", "clinician"] {
        rule(
            h.command(
                role,
                "appointment.book",
                json!({"patient_id": patients[0]["id"], "session_id": clinic["id"], "reason": "x"}),
                None,
                None,
            )
            .await,
            "action_disallowed",
        );
    }
    let listed =
        scheduling::session_appointments(&h.workspace("registrar"), &s(&clinic, "id"), None, 10)
            .await
            .unwrap();
    assert_eq!(
        sorted_statuses(&listed["items"]),
        vec!["booked", "booked", "cancelled"]
    );
    assert!(listed["items"][0]["patient"]["mrn"]
        .as_str()
        .unwrap()
        .starts_with("B-"));
    rule(
        scheduling::session_appointments(&h.workspace("nurse"), &s(&clinic, "id"), None, 10).await,
        "action_disallowed",
    );
}

#[tokio::test]
async fn concurrent_bookings_cannot_exceed_capacity() {
    let h = Harness::new().await;
    let clinic = session(&h, 1, 1).await;
    let mut patients = Vec::new();
    for i in 0..4 {
        patients.push(register(&h, &format!("R-{i}"), &format!("Raced Booking{i}")).await);
    }
    let (a, b, c, d) = tokio::join!(
        book(&h, &patients[0], &clinic),
        book(&h, &patients[1], &clinic),
        book(&h, &patients[2], &clinic),
        book(&h, &patients[3], &clinic),
    );
    let results = [a, b, c, d];
    assert_eq!(
        results.iter().filter(|r| r.is_ok()).count(),
        1,
        "{results:?}"
    );
    assert!(
        results.iter().all(|r| match r {
            Ok(_) => true,
            Err(e) => e.to_string().contains("session_full"),
        }),
        "{results:?}"
    );
    assert_eq!(remaining(&h, &clinic).await, 0);
}

#[tokio::test]
async fn check_in_creates_one_scheduled_visit() {
    let h = Harness::new().await;
    let clinic = session(&h, 2, 1).await;
    let patient = register(&h, "C-1", "Checked In").await;
    let appointment = book_with(&h, &patient, &clinic, None, "Blood pressure review")
        .await
        .unwrap();
    let appointment_id = s(&appointment, "id");
    rule(
        h.command(
            "registrar",
            "appointment.no_show",
            json!({"reason": "x"}),
            Some(&appointment_id),
            Some(1),
        )
        .await,
        "session_not_started",
    );
    let arrived = h
        .command_with_key(
            "registrar",
            "appointment.checkin",
            json!({}),
            Some(&appointment_id),
            Some(1),
            "in",
        )
        .await
        .unwrap();
    assert_eq!(
        arrived,
        h.command_with_key(
            "registrar",
            "appointment.checkin",
            json!({}),
            Some(&appointment_id),
            Some(1),
            "in"
        )
        .await
        .unwrap()
    );
    assert_eq!(arrived["resource"]["status"], "arrived");
    let queue = waiting(&h, "registrar", None).await["items"].clone();
    let visits: Vec<Value> = queue
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["visit"]["id"].clone())
        .collect();
    assert_eq!(visits, vec![arrived["resource"]["visit_id"].clone()]);
    assert_eq!(
        (
            queue[0]["visit"]["arrival_mode"].as_str(),
            queue[0]["visit"]["reason"].as_str()
        ),
        (Some("scheduled"), Some("Blood pressure review"))
    );
    rule(
        h.command(
            "registrar",
            "appointment.checkin",
            json!({}),
            Some(&appointment_id),
            Some(2),
        )
        .await,
        "appointment_not_booked",
    );
    rule(
        h.command(
            "registrar",
            "appointment.cancel",
            json!({"reason": "x"}),
            Some(&appointment_id),
            Some(2),
        )
        .await,
        "appointment_not_booked",
    );
    // A patient already waiting for the service is not queued twice by a second appointment.
    let later = session(&h, 2, 6).await;
    let second = book(&h, &patient, &later).await.unwrap();
    let second_id = s(&second, "id");
    rule(
        h.command(
            "registrar",
            "appointment.checkin",
            json!({}),
            Some(&second_id),
            Some(1),
        )
        .await,
        "waiting_visit_exists",
    );
    h.tenant_sql(&format!(
        "UPDATE fos_clinic_session SET starts_at = now() - interval '1 minute' WHERE id = '{}'",
        s(&later, "id")
    ))
    .await;
    let missed = h
        .command(
            "registrar",
            "appointment.no_show",
            json!({"reason": "Did not attend"}),
            Some(&second_id),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(missed["resource"]["status"], "no_show");
    let mine =
        scheduling::patient_appointments(&h.workspace("registrar"), &s(&patient, "id"), None, 10)
            .await
            .unwrap();
    assert_eq!(sorted_statuses(&mine["items"]), vec!["arrived", "no_show"]);
}

#[tokio::test]
async fn reschedule_moves_the_place_atomically() {
    let h = Harness::new().await;
    let morning = session(&h, 1, 1).await;
    let afternoon = session(&h, 1, 5).await;
    let patient = register(&h, "M-1", "Moved Person").await;
    let blocker = register(&h, "M-2", "Blocker").await;
    let appointment = book(&h, &patient, &morning).await.unwrap();
    let held = book(&h, &blocker, &afternoon).await.unwrap();
    let id = s(&appointment, "id");
    let mv = json!({"session_id": afternoon["id"], "reason": "Patient asked for the afternoon"});
    // A full target leaves the original appointment and its place untouched.
    rule(
        h.command(
            "registrar",
            "appointment.reschedule",
            mv.clone(),
            Some(&id),
            Some(1),
        )
        .await,
        "session_full",
    );
    assert_eq!(remaining(&h, &morning).await, 0);
    h.command(
        "registrar",
        "appointment.cancel",
        json!({"reason": "Freed"}),
        Some(&s(&held, "id")),
        Some(1),
    )
    .await
    .unwrap();
    let moved = resource(
        h.command(
            "registrar",
            "appointment.reschedule",
            mv,
            Some(&id),
            Some(1),
        )
        .await,
    );
    assert_eq!(
        (
            moved["session_id"].clone(),
            moved["reschedule_of"].clone(),
            moved["status"].clone()
        ),
        (
            afternoon["id"].clone(),
            appointment["id"].clone(),
            json!("booked")
        )
    );
    assert_eq!(remaining(&h, &morning).await, 1);
    assert_eq!(remaining(&h, &afternoon).await, 0);
    let mine =
        scheduling::patient_appointments(&h.workspace("registrar"), &s(&patient, "id"), None, 10)
            .await
            .unwrap();
    assert_eq!(
        sorted_statuses(&mine["items"]),
        vec!["booked", "rescheduled"]
    );
}

#[tokio::test]
async fn session_rules_and_closure() {
    let h = Harness::new().await;
    // Python: SessionInput(capacity=0) raises ValueError (pydantic); here the command validates.
    let at = now().isoformat();
    let invalid = h
        .command(
            "registrar",
            "session.create",
            json!({"service": "outpatient", "starts_at": at, "ends_at": at, "capacity": 0}),
            None,
            None,
        )
        .await;
    assert_eq!(status(&invalid), Some(422), "{invalid:?}");
    assert_eq!(
        code(&invalid),
        None,
        "a validation error, not a rule: {invalid:?}"
    );
    rule(
        h.command(
            "registrar",
            "session.create",
            json!({"service": "outpatient", "starts_at": now().isoformat(), "ends_at": iso_now_minus(60), "capacity": 1, "clinician_id": null, "note": ""}),
            None,
            None,
        )
        .await,
        "session_times_invalid",
    );
    rule(
        session_as(&h, 2, "missing", 1, "registrar", json!({})).await,
        "service_unavailable",
    );
    rule(
        session_as(
            &h,
            2,
            "outpatient",
            1,
            "registrar",
            json!({"clinician_id": h.id("nurse")}),
        )
        .await,
        "receiver_ineligible",
    );
    for role in ["nurse", "clinician"] {
        rule(
            session_as(&h, 2, "outpatient", 1, role, json!({})).await,
            "action_disallowed",
        );
    }
    let clinic = session_as(&h, 3, "outpatient", 1, "administrator", json!({}))
        .await
        .unwrap();
    let clinic_id = s(&clinic, "id");
    let patient = register(&h, "S-1", "Session Person").await;
    let appointment = book(&h, &patient, &clinic).await.unwrap();
    let change = json!({"capacity": 3, "status": "closed", "note": "Clinician on leave"});
    rule(
        h.command(
            "registrar",
            "session.update",
            change.clone(),
            Some(&clinic_id),
            Some(2),
        )
        .await,
        "session_has_appointments",
    );
    let second = register(&h, "S-2", "Session Second").await;
    let more = book(&h, &second, &clinic).await.unwrap();
    rule(
        h.command(
            "registrar",
            "session.update",
            merge(change.clone(), json!({"status": "open", "capacity": 1})),
            Some(&clinic_id),
            Some(3),
        )
        .await,
        "session_capacity_below_booked",
    );
    h.command(
        "registrar",
        "appointment.cancel",
        json!({"reason": "Leave"}),
        Some(&s(&more, "id")),
        Some(1),
    )
    .await
    .unwrap();
    h.command(
        "registrar",
        "appointment.cancel",
        json!({"reason": "Leave"}),
        Some(&s(&appointment, "id")),
        Some(1),
    )
    .await
    .unwrap();
    let closed = h
        .command(
            "registrar",
            "session.update",
            change,
            Some(&clinic_id),
            Some(5),
        )
        .await
        .unwrap();
    assert_eq!(closed["resource"]["status"], "closed");
    rule(book(&h, &patient, &clinic).await, "session_unavailable");
    let past = session(&h, 2, 1).await;
    h.tenant_sql(&format!(
        "UPDATE fos_clinic_session SET starts_at = now() - interval '5 hours', ends_at = now() - interval '1 hour' WHERE id = '{}'",
        s(&past, "id")
    ))
    .await;
    rule(book(&h, &patient, &past).await, "session_unavailable");
    rule(
        scheduling::sessions(&h.workspace("nurse"), None, now(), None, 5).await,
        "action_disallowed",
    );
}

#[tokio::test]
async fn queue_and_clinician_capacity_with_emergency_and_override() {
    let h = Harness::new().await;
    limits(
        &h,
        json!({}),
        json!({"queue_capacity": 1, "clinician_capacity": 1}),
    )
    .await
    .unwrap();
    let q1 = register(&h, "Q-1", "Queue One").await;
    let first = arrive(&h, &q1).await;
    let second = register(&h, "Q-2", "Queue Two").await;
    rule(
        arrive_in(&h, &second, "outpatient", json!({})).await,
        "service_queue_full",
    );
    // An emergency arrival is never refused, and registration can override with a reason.
    let q3 = register(&h, "Q-3", "Queue Three").await;
    let crash = arrive_in(&h, &q3, "outpatient", json!({"arrival_mode": "emergency"}))
        .await
        .unwrap();
    let forced = arrive_in(
        &h,
        &second,
        "outpatient",
        json!({"capacity_override": "Came from far; senior nurse agreed"}),
    )
    .await
    .unwrap();
    assert!(forced["capacity_override"]
        .as_str()
        .unwrap()
        .starts_with("Came from far"));
    // A booked patient's place was reserved by the appointment, not by the queue.
    let clinic = session(&h, 2, 1).await;
    let q4 = register(&h, "Q-4", "Queue Four").await;
    let booked = book(&h, &q4, &clinic).await.unwrap();
    h.command(
        "registrar",
        "appointment.checkin",
        json!({}),
        Some(&s(&booked, "id")),
        Some(1),
    )
    .await
    .unwrap();
    let assign = json!({"receiver_id": h.id("clinician")});
    h.command(
        "registrar",
        "visit.assign",
        assign.clone(),
        Some(&s(&first, "id")),
        Some(1),
    )
    .await
    .unwrap();
    rule(
        h.command(
            "registrar",
            "visit.assign",
            assign,
            Some(&s(&forced, "id")),
            Some(1),
        )
        .await,
        "clinician_at_capacity",
    );
    rule(
        h.command(
            "clinician",
            "visit.claim",
            json!({}),
            Some(&s(&forced, "id")),
            Some(1),
        )
        .await,
        "clinician_at_capacity",
    );
    h.command(
        "clinician",
        "visit.claim",
        json!({}),
        Some(&s(&crash, "id")),
        Some(1),
    )
    .await
    .unwrap();
    h.command(
        "cover",
        "visit.claim",
        json!({}),
        Some(&s(&forced, "id")),
        Some(1),
    )
    .await
    .unwrap();
}

#[tokio::test]
async fn routing_moves_a_waiting_visit_with_its_triage_and_escalation() {
    let h = Harness::new().await;
    dental(&h).await;
    limits(&h, json!({"urgent": 10}), json!({})).await.unwrap();
    let patient = register(&h, "T-1", "Routed Person").await;
    let visit = arrive(&h, &patient).await;
    let visit_id = s(&visit, "id");
    triage(&h, &visit, "urgent").await;
    waited(&h, &visit, 11).await;
    assert_eq!(sweep(&h).await, 1);
    let item = nurse_inbox(&h).await["items"][0].clone();
    h.command(
        "nurse",
        "escalation.acknowledge",
        json!({"note": "Seen"}),
        Some(&s(&item, "id")),
        Some(1),
    )
    .await
    .unwrap();
    let body =
        json!({"to_service": "dental", "reason": "Dental pain only", "capacity_override": ""});
    rule(
        h.command(
            "clinician",
            "visit.route",
            body.clone(),
            Some(&visit_id),
            Some(2),
        )
        .await,
        "action_disallowed",
    );
    rule(
        h.command(
            "nurse",
            "visit.route",
            merge(body.clone(), json!({"to_service": "outpatient"})),
            Some(&visit_id),
            Some(2),
        )
        .await,
        "route_same_service",
    );
    rule(
        h.command(
            "nurse",
            "visit.route",
            merge(body.clone(), json!({"to_service": "missing"})),
            Some(&visit_id),
            Some(2),
        )
        .await,
        "service_unavailable",
    );
    let routed = h
        .command_with_key(
            "nurse",
            "visit.route",
            body.clone(),
            Some(&visit_id),
            Some(2),
            "route",
        )
        .await
        .unwrap();
    assert_eq!(
        routed,
        h.command_with_key(
            "nurse",
            "visit.route",
            body.clone(),
            Some(&visit_id),
            Some(2),
            "route"
        )
        .await
        .unwrap()
    );
    assert_eq!(
        (
            routed["resource"]["from_service"].as_str(),
            routed["resource"]["to_service"].as_str()
        ),
        (Some("outpatient"), Some("dental"))
    );
    // The visit left the nurse's service, keeping its category and place by arrival time.
    assert_eq!(waiting(&h, "nurse", None).await["items"], json!([]));
    let there = waiting(&h, "registrar", Some("dental")).await["items"][0]["visit"].clone();
    assert_eq!(
        (
            there["id"].clone(),
            there["acuity"].clone(),
            there["service"].clone()
        ),
        (visit["id"].clone(), json!("urgent"), json!("dental"))
    );
    assert_eq!(nurse_inbox(&h).await["items"], json!([]));
    let row = escalation_row(&h, &s(&item, "id")).await;
    assert_eq!(
        (
            row.service.as_str(),
            row.status.as_str(),
            row.acknowledged_by.clone()
        ),
        ("dental", "open", None)
    );
    rule(
        h.command(
            "nurse",
            "visit.route",
            merge(body.clone(), json!({"reason": "Again"})),
            Some(&visit_id),
            Some(3),
        )
        .await,
        "resource_unavailable",
    );
    let back = h
        .command(
            "registrar",
            "visit.route",
            json!({"to_service": "outpatient", "reason": "Sent in error", "capacity_override": ""}),
            Some(&visit_id),
            Some(3),
        )
        .await
        .unwrap();
    assert_eq!(back["resource"]["from_service"], "dental");
    h.command(
        "clinician",
        "visit.claim",
        json!({}),
        Some(&visit_id),
        Some(4),
    )
    .await
    .unwrap();
    let chart = queries::chart(&h.workspace("clinician"), &s(&patient, "id"), None)
        .await
        .unwrap();
    let mut routes = chart["routes"].as_array().unwrap().clone();
    routes.sort_by_key(|r| r["routed_at"].as_str().unwrap().to_string());
    let to: Vec<&str> = routes
        .iter()
        .map(|r| r["to_service"].as_str().unwrap())
        .collect();
    assert_eq!(to, vec!["dental", "outpatient"]);
    rule(
        h.command("registrar", "visit.route", body, Some(&visit_id), Some(5))
            .await,
        "visit_already_assigned",
    );
}

#[tokio::test]
async fn routing_respects_destination_capacity() {
    let h = Harness::new().await;
    dental(&h).await;
    let service = service_config(&h, "dental").await;
    h.command(
        "administrator",
        "service.update",
        merge(
            merge(json!({"display_name": "Dental", "unit_id": service["unit_id"], "active": true, "waiting_limits": {}}), settings()),
            json!({"queue_capacity": 1}),
        ),
        Some(&s(&service, "id")),
        Some(1),
    )
    .await
    .unwrap();
    let f1 = register(&h, "F-1", "Full One").await;
    arrive_in(&h, &f1, "dental", json!({})).await.unwrap();
    let f2 = register(&h, "F-2", "Full Two").await;
    let visit = arrive(&h, &f2).await;
    let body = json!({"to_service": "dental", "reason": "Dental pain", "capacity_override": ""});
    rule(
        h.command(
            "registrar",
            "visit.route",
            body.clone(),
            Some(&s(&visit, "id")),
            Some(1),
        )
        .await,
        "service_queue_full",
    );
    triage(&h, &visit, "emergency").await;
    let routed = h
        .command(
            "registrar",
            "visit.route",
            body,
            Some(&s(&visit, "id")),
            Some(2),
        )
        .await
        .unwrap();
    assert_eq!(routed["resource"]["to_service"], "dental");
}

#[tokio::test]
async fn scheduling_api_contract() {
    let h = Harness::new().await;
    let body = json!({"service": "outpatient", "starts_at": iso_now_plus(60), "ends_at": iso_now_plus(180), "capacity": 5});
    for invalid in [
        json!({"capacity": 0}),
        json!({"booked": 3}),
        json!({"starts_at": "2026-01-01T09:00:00"}),
    ] {
        let bad = h
            .send(
                Method::POST,
                &format!("{ROOT}/sessions"),
                &headers(&h, "registrar", "bad", None),
                Some(merge(body.clone(), invalid)),
            )
            .await;
        assert_eq!(bad.status, StatusCode::UNPROCESSABLE_ENTITY, "{bad:?}");
    }
    let created = h
        .send(
            Method::POST,
            &format!("{ROOT}/sessions"),
            &headers(&h, "registrar", "s", None),
            Some(body.clone()),
        )
        .await;
    assert_eq!(created.status, StatusCode::CREATED, "{created:?}");
    let clinic = created.resource().clone();
    let nurse = h
        .send(
            Method::POST,
            &format!("{ROOT}/sessions"),
            &headers(&h, "nurse", "n", None),
            Some(body),
        )
        .await;
    assert_eq!(nurse.status, StatusCode::FORBIDDEN, "{nurse:?}");
    let listed = h.get("registrar", "/sessions?service=outpatient").await;
    assert_eq!(listed.status, StatusCode::OK, "{listed:?}");
    assert_eq!(listed.body["items"][0]["remaining"], 5);
    assert_eq!(listed.body["freshness"]["source"], "native");
    assert_eq!(
        h.get("registrar", "/sessions?after=bad").await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let patient = register(&h, "API-S", "Api Scheduled").await;
    let booked = h
        .send(
            Method::POST,
            &format!("{ROOT}/appointments"),
            &headers(&h, "registrar", "b", None),
            Some(json!({"patient_id": patient["id"], "session_id": clinic["id"], "reason": "Review"})),
        )
        .await;
    assert_eq!(booked.status, StatusCode::CREATED, "{booked:?}");
    let path = format!("{ROOT}/appointments/{}", booked.id());
    let missing = h
        .send(
            Method::POST,
            &format!("{path}/check-in"),
            &headers(&h, "registrar", "c", None),
            None,
        )
        .await;
    assert_eq!(
        missing.status,
        StatusCode::PRECONDITION_REQUIRED,
        "{missing:?}"
    );
    let arrived = h
        .send(
            Method::POST,
            &format!("{path}/check-in"),
            &headers(&h, "registrar", "c", Some(1)),
            None,
        )
        .await;
    assert_eq!(arrived.status, StatusCode::OK, "{arrived:?}");
    let visit_id = arrived.resource()["visit_id"]
        .as_str()
        .filter(|v| !v.is_empty())
        .expect("visit id")
        .to_string();
    let route = h
        .send(
            Method::POST,
            &format!("{ROOT}/visits/{visit_id}/route"),
            &headers(&h, "registrar", "r", Some(1)),
            Some(json!({"to_service": "Not A Code", "reason": "x"})),
        )
        .await;
    assert_eq!(route.status, StatusCode::UNPROCESSABLE_ENTITY, "{route:?}");
    let mine = h
        .get(
            "registrar",
            &format!("/patients/{}/appointments", s(&patient, "id")),
        )
        .await;
    assert_eq!(ids(&mine.body["items"], "status"), vec!["arrived"]);
    let closed = h
        .send(
            Method::PATCH,
            &format!("{ROOT}/sessions/{}", s(&clinic, "id")),
            &headers(&h, "registrar", "u", Some(2)),
            Some(json!({"capacity": 5, "status": "closed", "note": "Done"})),
        )
        .await;
    assert_eq!(closed.status, StatusCode::OK, "{closed:?}");
}

// --- test_escalation.py --------------------------------------------------------------------

#[tokio::test]
async fn waiting_visit_escalates_only_past_a_configured_limit() {
    let h = Harness::new().await;
    let w1 = register(&h, "W-1", "Waiting One").await;
    let visit = arrive(&h, &w1).await;
    let w2 = register(&h, "W-2", "Waiting Two").await;
    let crash = arrive_in(&h, &w2, "outpatient", json!({"arrival_mode": "emergency"}))
        .await
        .unwrap();
    let w3 = register(&h, "W-3", "Waiting Three").await;
    let calm = arrive(&h, &w3).await;
    for v in [&visit, &crash, &calm] {
        waited(&h, v, 31).await;
    }
    // No approved limit means the service has no waiting escalation at all.
    assert_eq!(sweep(&h).await, 0);
    limits(&h, json!({"untriaged": 30, "emergency": 60}), json!({}))
        .await
        .unwrap();
    triage(&h, &calm, "routine").await;
    // The emergency arrival is inside its own limit and routine has none configured.
    assert_eq!(sweep(&h).await, 1);
    assert_eq!(sweep(&h).await, 0);
    let items = nurse_inbox(&h).await["items"].clone();
    assert_eq!(items.as_array().unwrap().len(), 1);
    assert_eq!(items[0]["subject_id"], visit["id"]);
    let item = items[0].clone();
    assert_eq!(
        (
            item["subject_kind"].clone(),
            item["limit_minutes"].clone(),
            item["status"].clone()
        ),
        (json!("visit_waiting"), json!(30), json!("open"))
    );
    assert_eq!(
        item["patient"],
        json!({"id": visit["patient_id"], "mrn": "W-1", "display_name": "Waiting One"})
    );
    assert_eq!(item["visit"]["arrival_mode"], "walk_in");
    assert!(item["task"].is_null());
    assert_eq!(
        ids(&inbox(&h, "cover").await.unwrap()["items"], "id"),
        vec![s(&item, "id")]
    );
    for role in ["registrar", "administrator", "credential_reviewer"] {
        rule(inbox(&h, role).await, "action_disallowed");
    }
    let summary = escalation::summary(&h.workspace("administrator"))
        .await
        .unwrap();
    let rows: Vec<(Value, Value, Value)> = summary["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| {
            (
                s["service"].clone(),
                s["open"].clone(),
                s["unacknowledged"].clone(),
            )
        })
        .collect();
    assert_eq!(rows, vec![(json!("outpatient"), json!(1), json!(1))]);
    for role in ["nurse", "clinician", "registrar"] {
        rule(
            escalation::summary(&h.workspace(role)).await,
            "action_disallowed",
        );
    }
    let receipts = count(&h, "SELECT count(*) FROM fos_receipt").await;
    assert_eq!(
        receipts,
        count(
            &h,
            "SELECT count(*) FROM fos_audit WHERE action NOT LIKE 'query.%'"
        )
        .await
    );
    assert_eq!(receipts, count(&h, "SELECT count(*) FROM fos_outbox").await);
    waited(&h, &crash, 90).await;
    assert_eq!(sweep(&h).await, 1);
    // Longest overdue first.
    assert_eq!(
        ids(&nurse_inbox(&h).await["items"], "subject_id"),
        vec![s(&crash, "id"), s(&visit, "id")]
    );
}

#[tokio::test]
async fn acknowledgement_is_recorded_once_and_resolution_follows_the_work() {
    let h = Harness::new().await;
    let a1 = register(&h, "A-1", "Acknowledged One").await;
    let visit = arrive(&h, &a1).await;
    limits(&h, json!({"untriaged": 10}), json!({}))
        .await
        .unwrap();
    waited(&h, &visit, 11).await;
    assert_eq!(sweep(&h).await, 1);
    let item = nurse_inbox(&h).await["items"][0].clone();
    let item_id = s(&item, "id");
    rule(
        h.command(
            "registrar",
            "escalation.acknowledge",
            json!({"note": "x"}),
            Some(&item_id),
            Some(1),
        )
        .await,
        "action_disallowed",
    );
    let note = json!({"note": "Calling the patient to the triage desk"});
    let done = h
        .command_with_key(
            "nurse",
            "escalation.acknowledge",
            note.clone(),
            Some(&item_id),
            Some(1),
            "ack",
        )
        .await
        .unwrap();
    assert_eq!(
        done,
        h.command_with_key(
            "nurse",
            "escalation.acknowledge",
            note.clone(),
            Some(&item_id),
            Some(1),
            "ack"
        )
        .await
        .unwrap()
    );
    assert_eq!(done["resource"]["acknowledged_by"], json!(h.id("nurse")));
    rule(
        h.command(
            "cover",
            "escalation.acknowledge",
            note.clone(),
            Some(&item_id),
            Some(1),
        )
        .await,
        "version_conflict",
    );
    rule(
        h.command(
            "cover",
            "escalation.acknowledge",
            note.clone(),
            Some(&item_id),
            Some(2),
        )
        .await,
        "escalation_already_acknowledged",
    );
    // Acknowledging does not take the work: the visit still waits and stays in the inbox.
    let seen = inbox(&h, "cover").await.unwrap()["items"][0].clone();
    assert_eq!(seen["acknowledgement_note"], note["note"]);
    assert_eq!(seen["status"], "open");
    let summary = escalation::summary(&h.workspace("administrator"))
        .await
        .unwrap();
    assert_eq!(
        (
            summary["items"][0]["open"].clone(),
            summary["items"][0]["unacknowledged"].clone()
        ),
        (json!(1), json!(0))
    );
    h.command(
        "clinician",
        "visit.claim",
        json!({}),
        Some(&s(&visit, "id")),
        Some(1),
    )
    .await
    .unwrap();
    assert_eq!(nurse_inbox(&h).await["items"], json!([]));
    let row = escalation_row(&h, &item_id).await;
    assert_eq!(
        (row.status.as_str(), row.resolution.as_str()),
        ("resolved", "responsibility_accepted")
    );
    rule(
        h.command(
            "cover",
            "escalation.acknowledge",
            note,
            Some(&item_id),
            Some(3),
        )
        .await,
        "escalation_resolved",
    );
    // One escalation per subject: a resolved visit is never raised again.
    assert_eq!(sweep(&h).await, 0);
    let a2 = register(&h, "A-2", "Acknowledged Two").await;
    let left = arrive(&h, &a2).await;
    waited(&h, &left, 11).await;
    assert_eq!(sweep(&h).await, 1);
    h.command(
        "nurse",
        "visit.close",
        json!({"outcome": "left_unseen", "reason": "Not found"}),
        Some(&s(&left, "id")),
        Some(1),
    )
    .await
    .unwrap();
    assert_eq!(nurse_inbox(&h).await["items"], json!([]));
}

#[tokio::test]
async fn overdue_required_task_reaches_the_service_without_chart_content() {
    let h = Harness::new().await;
    let (patient, visit) = journey(&h).await;
    let visit_id = s(&visit, "id");
    let task = |title: &'static str, fields: Value| {
        let body = merge(json!({"title": title, "due_at": iso_now_minus(1)}), fields);
        let h = &h;
        let visit_id = visit_id.clone();
        async move {
            resource(
                h.command("clinician", "task.create", body, Some(&visit_id), Some(2))
                    .await,
            )
        }
    };
    let overdue = task("Synthetic confidential follow-up", json!({})).await;
    task("Optional reminder", json!({"required": false})).await;
    task("Due tomorrow", json!({"due_at": iso_now_plus(24 * 60)})).await;
    assert_eq!(sweep(&h).await, 1);
    let item = inbox(&h, "cover").await.unwrap()["items"][0].clone();
    assert_eq!(
        (item["subject_kind"].clone(), item["subject_id"].clone()),
        (json!("task_overdue"), overdue["id"].clone())
    );
    assert_eq!(
        item["patient"],
        json!({"id": patient["id"], "mrn": "TEST-1"})
    );
    assert_eq!(item["task"]["mine"], json!(false));
    assert!(item["visit"].is_null());
    assert!(!item.to_string().contains("Synthetic confidential"));
    assert_eq!(
        inbox(&h, "clinician").await.unwrap()["items"][0]["task"]["mine"],
        json!(true)
    );
    // The inbox is not a grant: a colleague still cannot open the chart or the task.
    rule(
        queries::chart(&h.workspace("cover"), &s(&patient, "id"), None).await,
        "resource_unavailable",
    );
    let overdue_id = s(&overdue, "id");
    rule(
        h.command(
            "cover",
            "task.complete",
            json!({"evidence": "x"}),
            Some(&overdue_id),
            Some(1),
        )
        .await,
        "resource_unavailable",
    );
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET service = 'different' WHERE id = '{}'",
        h.id("nurse")
    ))
    .await;
    assert_eq!(nurse_inbox(&h).await["items"], json!([]));
    rule(
        h.command(
            "nurse",
            "escalation.acknowledge",
            json!({"note": "x"}),
            Some(&s(&item, "id")),
            Some(1),
        )
        .await,
        "resource_unavailable",
    );
    h.command(
        "clinician",
        "task.complete",
        json!({"evidence": "Reviewed"}),
        Some(&overdue_id),
        Some(1),
    )
    .await
    .unwrap();
    assert_eq!(inbox(&h, "cover").await.unwrap()["items"], json!([]));
    assert_eq!(
        escalation_row(&h, &s(&item, "id")).await.resolution,
        "task_completed"
    );
}

#[tokio::test]
async fn inbox_pages_in_overdue_order() {
    let h = Harness::new().await;
    limits(&h, json!({"untriaged": 5}), json!({}))
        .await
        .unwrap();
    let mut visits = Vec::new();
    for index in 0..3 {
        let p = register(&h, &format!("P-{index}"), &format!("Paged Waiting{index}")).await;
        let visit = arrive(&h, &p).await;
        waited(&h, &visit, 60 - index).await;
        visits.push(s(&visit, "id"));
    }
    assert_eq!(sweep(&h).await, 3);
    let ws = h.workspace("nurse");
    let page = escalation::inbox(&ws, None, 2).await.unwrap();
    let rest = escalation::inbox(&ws, page["next_cursor"].as_str(), 2)
        .await
        .unwrap();
    let mut all = ids(&page["items"], "subject_id");
    all.extend(ids(&rest["items"], "subject_id"));
    assert_eq!(all, visits);
    assert!(rest["next_cursor"].is_null());
    rule(
        escalation::inbox(&ws, Some("bad"), 30).await,
        "invalid_cursor",
    );
}

#[tokio::test]
async fn escalation_api_contract() {
    let h = Harness::new().await;
    let service = service_config(&h, "outpatient").await;
    let body = merge(
        json!({"display_name": "Outpatient", "unit_id": service["unit_id"], "active": true}),
        settings(),
    );
    let path = format!("{ROOT}/administration/services/{}", s(&service, "id"));
    let admin = headers(&h, "administrator", "limits", Some(1));
    let missing = h
        .send(Method::PATCH, &path, &admin, Some(body.clone()))
        .await;
    assert_eq!(
        missing.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "{missing:?}"
    );
    for invalid in [
        json!({"untriaged": 0}),
        json!({"untriaged": 1441}),
        json!({"blue": 5}),
        json!({"urgent": "soon"}),
    ] {
        let response = h
            .send(
                Method::PATCH,
                &path,
                &admin,
                Some(merge(body.clone(), json!({"waiting_limits": invalid}))),
            )
            .await;
        assert_eq!(
            response.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{invalid} -> {response:?}"
        );
    }
    let saved = h
        .send(
            Method::PATCH,
            &path,
            &admin,
            Some(merge(body, json!({"waiting_limits": {"urgent": 20}}))),
        )
        .await;
    assert_eq!(saved.status, StatusCode::OK, "{saved:?}");
    assert_eq!(saved.resource()["waiting_limits"], json!({"urgent": 20}));
    let p = register(&h, "API-E", "Api Escalated").await;
    let visit = arrive(&h, &p).await;
    triage(&h, &visit, "urgent").await;
    waited(&h, &visit, 21).await;
    assert_eq!(sweep(&h).await, 1);
    let listed = h.get("nurse", "/service-inbox").await;
    assert_eq!(listed.status, StatusCode::OK, "{listed:?}");
    let item = listed.body["items"][0].clone();
    assert_eq!(
        h.get("nurse", "/service-inbox?after=bad").await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        h.get("registrar", "/service-inbox").await.status,
        StatusCode::FORBIDDEN
    );
    let url = format!("{ROOT}/escalations/{}/acknowledge", s(&item, "id"));
    let no_match = h
        .send(
            Method::POST,
            &url,
            &headers(&h, "nurse", "ack", None),
            Some(json!({"note": "Seen"})),
        )
        .await;
    assert_eq!(
        no_match.status,
        StatusCode::PRECONDITION_REQUIRED,
        "{no_match:?}"
    );
    let empty = h
        .send(
            Method::POST,
            &url,
            &headers(&h, "nurse", "ack", Some(1)),
            Some(json!({"note": ""})),
        )
        .await;
    assert_eq!(empty.status, StatusCode::UNPROCESSABLE_ENTITY, "{empty:?}");
    let ok = h
        .send(
            Method::POST,
            &url,
            &headers(&h, "nurse", "ack", Some(1)),
            Some(json!({"note": "Seen"})),
        )
        .await;
    assert_eq!(ok.status, StatusCode::OK, "{ok:?}");
    let summary = h.get("administrator", "/administration/escalations").await;
    assert_eq!(summary.status, StatusCode::OK, "{summary:?}");
    assert_eq!(summary.body["items"][0]["unacknowledged"], 0);
    assert_eq!(
        h.get("clinician", "/administration/escalations")
            .await
            .status,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn opening_notifies_on_duty_service_staff_without_patient_content() {
    let h = Harness::new().await;
    limits(&h, json!({"untriaged": 5}), json!({}))
        .await
        .unwrap();
    let p = register(&h, "N-1", "Notified Person").await;
    let visit = arrive(&h, &p).await;
    waited(&h, &visit, 6).await;
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET on_duty = FALSE WHERE id = '{}'",
        h.id("cover")
    ))
    .await;
    assert_eq!(sweep(&h).await, 1);
    let mine = notices(&h, "nurse", false).await;
    assert_eq!(mine["unread"], 1);
    assert_eq!(mine["items"].as_array().unwrap().len(), 1);
    let notice = mine["items"][0].clone();
    assert_eq!(
        (
            notice["category"].clone(),
            notice["service"].clone(),
            notice["reference_kind"].clone()
        ),
        (
            json!("escalation_opened"),
            json!("outpatient"),
            json!("escalation")
        )
    );
    assert!(!notice.to_string().contains("Notified") && !notice.to_string().contains("N-1"));
    assert_eq!(notices(&h, "clinician", false).await["unread"], 1);
    // Off-duty staff and other roles are not told; a notice is not an inbox entry.
    for role in ["cover", "registrar", "administrator"] {
        assert_eq!(notices(&h, role, false).await["items"], json!([]), "{role}");
    }
    let notice_id = s(&notice, "id");
    rule(
        h.command(
            "clinician",
            "notification.read",
            json!({}),
            Some(&notice_id),
            Some(1),
        )
        .await,
        "resource_unavailable",
    );
    let read = h
        .command(
            "nurse",
            "notification.read",
            json!({}),
            Some(&notice_id),
            Some(1),
        )
        .await
        .unwrap();
    assert!(!read["resource"]["read_at"].is_null());
    assert_eq!(notices(&h, "nurse", false).await["unread"], 0);
    assert_eq!(notices(&h, "nurse", true).await["items"], json!([]));
    // Reading the notice acknowledged nothing.
    assert!(nurse_inbox(&h).await["items"][0]["acknowledged_at"].is_null());
    // A member can still read notices when off duty or without clinical privileges.
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET on_duty = FALSE, privileges = '[]'::json WHERE id = '{}'",
        h.id("clinician")
    ))
    .await;
    assert_eq!(notices(&h, "clinician", false).await["unread"], 1);
}

#[tokio::test]
async fn task_owner_is_notified_even_off_duty() {
    let h = Harness::new().await;
    let (_patient, visit) = journey(&h).await;
    h.command(
        "clinician",
        "task.create",
        json!({"title": "Overdue", "due_at": iso_now_minus(1)}),
        Some(&s(&visit, "id")),
        Some(2),
    )
    .await
    .unwrap();
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET on_duty = FALSE WHERE id = '{}'",
        h.id("clinician")
    ))
    .await;
    assert_eq!(sweep(&h).await, 1);
    assert_eq!(notices(&h, "clinician", false).await["unread"], 1);
    assert_eq!(sweep(&h).await, 0);
    assert_eq!(count(&h, "SELECT count(*) FROM fos_notification").await, 3);
}

async fn waiting_ids(h: &Harness) -> BTreeSet<String> {
    waiting(h, "registrar", None).await["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["visit"]["id"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
async fn unacknowledged_escalation_is_raised_to_the_service_lead() {
    let h = Harness::new().await;
    rule(
        limits(
            &h,
            json!({"untriaged": 5}),
            json!({"escalation_lead_id": h.id("nurse")}),
        )
        .await,
        "escalation_lead_ineligible",
    );
    limits(&h, json!({"untriaged": 5}), json!({}))
        .await
        .unwrap();
    let r1 = register(&h, "R-1", "Raised One").await;
    let first = arrive(&h, &r1).await;
    let r2 = register(&h, "R-2", "Raised Two").await;
    let second = arrive(&h, &r2).await;
    for visit in [&first, &second] {
        waited(&h, visit, 6).await;
    }
    assert_eq!(sweep(&h).await, 2);
    aged(&h, 30).await;
    // Nothing is raised until the institution sets a time.
    assert_eq!(raised(&h).await, 0);
    limits(
        &h,
        json!({"untriaged": 5}),
        json!({"escalation_lead_id": h.id("cover"), "escalation_after_minutes": 20}),
    )
    .await
    .unwrap();
    let items = nurse_inbox(&h).await["items"].clone();
    assert_eq!(items.as_array().unwrap().len(), 2);
    let (acknowledged, ignored) = (items[0].clone(), items[1].clone());
    h.command(
        "nurse",
        "escalation.acknowledge",
        json!({"note": "On it"}),
        Some(&s(&acknowledged, "id")),
        Some(1),
    )
    .await
    .unwrap();
    assert_eq!(raised(&h).await, 1);
    assert_eq!(raised(&h).await, 0);
    let items: BTreeMap<String, Value> = nurse_inbox(&h).await["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| (s(i, "id"), i.clone()))
        .collect();
    assert_eq!(
        (
            items[&s(&acknowledged, "id")]["level"].clone(),
            items[&s(&ignored, "id")]["level"].clone()
        ),
        (json!(1), json!(2))
    );
    assert_eq!(
        items[&s(&ignored, "id")]["escalated_to"],
        json!(h.id("cover"))
    );
    let lead = ids(&notices(&h, "cover", false).await["items"], "category");
    assert_eq!(lead.iter().filter(|c| *c == "escalation_raised").count(), 1);
    let summary = escalation::summary(&h.workspace("administrator"))
        .await
        .unwrap()["items"][0]
        .clone();
    assert_eq!(
        (summary["raised"].clone(), summary["unrouted"].clone()),
        (json!(1), json!(0))
    );
    // The lead acknowledges like any member of the service; raising moved no responsibility.
    let done = h
        .command(
            "cover",
            "escalation.acknowledge",
            json!({"note": "Lead reviewing"}),
            Some(&s(&ignored, "id")),
            Some(2),
        )
        .await
        .unwrap();
    assert_eq!(done["resource"]["acknowledged_by"], json!(h.id("cover")));
    assert_eq!(
        waiting_ids(&h).await,
        BTreeSet::from([s(&first, "id"), s(&second, "id")])
    );
}

#[tokio::test]
async fn raise_without_an_available_lead_tells_administration() {
    let h = Harness::new().await;
    limits(
        &h,
        json!({"untriaged": 5}),
        json!({"escalation_lead_id": h.id("cover"), "escalation_after_minutes": 10}),
    )
    .await
    .unwrap();
    let u1 = register(&h, "U-1", "Unrouted One").await;
    let visit = arrive(&h, &u1).await;
    waited(&h, &visit, 6).await;
    assert_eq!(sweep(&h).await, 1);
    aged(&h, 11).await;
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET active = FALSE, status = 'suspended' WHERE id = '{}'",
        h.id("cover")
    ))
    .await;
    assert_eq!(raised(&h).await, 1);
    let summary = escalation::summary(&h.workspace("administrator"))
        .await
        .unwrap()["items"][0]
        .clone();
    assert_eq!(
        (summary["raised"].clone(), summary["unrouted"].clone()),
        (json!(1), json!(1))
    );
    let admin = notices(&h, "administrator", false).await["items"].clone();
    assert_eq!(ids(&admin, "category"), vec!["escalation_unrouted"]);
    assert!(!admin.to_string().contains("Unrouted"));
    // Resolution still follows the work.
    h.command(
        "clinician",
        "visit.claim",
        json!({}),
        Some(&s(&visit, "id")),
        Some(1),
    )
    .await
    .unwrap();
    assert_eq!(nurse_inbox(&h).await["items"], json!([]));
    assert_eq!(raised(&h).await, 0);
}

#[tokio::test]
async fn notification_api_contract() {
    let h = Harness::new().await;
    limits(&h, json!({"untriaged": 5}), json!({}))
        .await
        .unwrap();
    let p = register(&h, "API-N", "Api Notified").await;
    let visit = arrive(&h, &p).await;
    waited(&h, &visit, 6).await;
    assert_eq!(sweep(&h).await, 1);
    let listed = h.get("nurse", "/notifications?unread=true").await;
    assert_eq!(listed.status, StatusCode::OK, "{listed:?}");
    assert_eq!(listed.body["unread"], 1);
    let notice = listed.body["items"][0].clone();
    assert_eq!(
        h.send(Method::GET, &format!("{ROOT}/notifications"), &[], None)
            .await
            .status,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        h.get("nurse", "/notifications?after=bad").await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let path = format!("{ROOT}/notifications/{}/read", s(&notice, "id"));
    let missing = h
        .send(
            Method::POST,
            &path,
            &headers(&h, "nurse", "read", None),
            None,
        )
        .await;
    assert_eq!(
        missing.status,
        StatusCode::PRECONDITION_REQUIRED,
        "{missing:?}"
    );
    let read = h
        .send(
            Method::POST,
            &path,
            &headers(&h, "nurse", "read", Some(1)),
            None,
        )
        .await;
    assert_eq!(read.status, StatusCode::OK, "{read:?}");
    let other = h
        .send(
            Method::POST,
            &path,
            &headers(&h, "clinician", "read2", Some(2)),
            None,
        )
        .await;
    assert_eq!(other.status, StatusCode::NOT_FOUND, "{other:?}");
}

#[tokio::test]
async fn stopped_timers_are_visible_to_staff_administration_and_monitoring() {
    let h = Harness::new().await;
    async fn running(h: &Harness) -> (bool, StatusCode) {
        let staff = nurse_inbox(h).await["timers"]["running"].clone();
        let admin = escalation::summary(&h.workspace("administrator"))
            .await
            .unwrap()["timers"]
            .clone();
        assert_eq!(staff, admin["running"]);
        (
            staff.as_bool().expect("running flag"),
            h.send(Method::GET, "/workerz", &[], None).await.status,
        )
    }
    // A worker that never ran is reported as not running, not as healthy.
    assert_eq!(running(&h).await, (false, StatusCode::SERVICE_UNAVAILABLE));
    beat(&h.tenant_pool(), "timers").await.unwrap();
    beat(&h.tenant_pool(), "timers").await.unwrap();
    assert_eq!(running(&h).await, (true, StatusCode::OK));
    h.tenant_sql("UPDATE fos_heartbeat SET beat_at = now() - interval '121 seconds'")
        .await;
    assert_eq!(running(&h).await, (false, StatusCode::SERVICE_UNAVAILABLE));
    assert_eq!(
        h.send(Method::GET, "/workerz", &[], None).await.body,
        json!({"status": "stale"})
    );
}
