//! Ports `test_orders_laboratory.py`: orders, specimen collection, laboratory results,
//! verification, amendment and the owned result-review obligation.

mod common;
use common::*;

use std::collections::BTreeSet;

use axum::http::{Method, StatusCode};
use facilityos::application::{
    administration, escalation, laboratory, notifications, orders, queries,
};
use facilityos::domain::escalation::Escalation;
use facilityos::domain::orders::{LabResult, ResultReview};
use facilityos::domain::records::ToSql;
use facilityos::infrastructure::timers::escalate_overdue;
use facilityos::AppResult;
use serde_json::{json, Value};

const LAB: &str = "lab_technician";

// --- helpers (test_clinical_journey.py, test_escalation.py and this module) ----------

fn s(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_string()
}

fn ver(value: &Value) -> i64 {
    value["version"].as_i64().unwrap()
}

/// `journey(h)`: (patient, visit, scope, encounter, draft) resources.
async fn journey(h: &Harness) -> (Value, Value, Value, Value, Value) {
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
            Some(&s(&visit["id"])),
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
            Some(&s(&visit["id"])),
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
            Some(&s(&encounter["id"])),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    (patient, visit, scope, encounter, draft)
}

async fn intent(h: &Harness, draft: &Value) -> Value {
    h.command(
        "clinician",
        "note.freeze",
        json!({}),
        Some(&s(&draft["id"])),
        Some(ver(draft)),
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
        Some(&s(&frozen["id"])),
        Some(ver(frozen)),
    )
    .await
}

async fn sweep(h: &Harness) -> usize {
    escalate_overdue(&h.tenant_pool(), AUTHORITY, 100)
        .await
        .unwrap()
}

async fn limits(h: &Harness, values: Value, result_limit_minutes: Option<i64>) -> Value {
    let config = administration::configuration(&h.workspace("administrator"))
        .await
        .unwrap();
    let service = config["services"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["code"] == "outpatient")
        .unwrap()
        .clone();
    let body = json!({
        "display_name": service["display_name"],
        "unit_id": service["unit_id"],
        "active": true,
        "waiting_limits": values,
        "queue_capacity": null,
        "clinician_capacity": null,
        "escalation_lead_id": null,
        "escalation_after_minutes": null,
        "result_limit_minutes": result_limit_minutes,
    });
    h.command(
        "administrator",
        "service.update",
        body,
        Some(&s(&service["id"])),
        Some(ver(&service)),
    )
    .await
    .unwrap()
}

async fn inbox(h: &Harness, role: &str) -> Value {
    escalation::inbox(&h.workspace(role), None, 30)
        .await
        .unwrap()
}

async fn notices(h: &Harness, role: &str) -> Value {
    notifications::mine(&h.workspace(role), false, None, 30)
        .await
        .unwrap()
}

fn categories(page: &Value) -> Vec<String> {
    page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| s(&n["category"]))
        .collect()
}

fn items(page: &Value) -> &Vec<Value> {
    page["items"].as_array().unwrap()
}

async fn chart(h: &Harness, role: &str, patient: &Value) -> AppResult<Value> {
    queries::chart(&h.workspace(role), &s(&patient["id"]), None).await
}

async fn worklist(
    h: &Harness,
    role: &str,
    after: Option<&str>,
    limit: usize,
    reported: bool,
) -> AppResult<Value> {
    laboratory::worklist(&h.workspace(role), after, limit, reported).await
}

async fn reviews(h: &Harness, role: &str) -> Value {
    orders::reviews(&h.workspace(role), None, 10).await.unwrap()
}

async fn order_with(
    h: &Harness,
    visit: &Value,
    role: &str,
    visit_version: i64,
    fields: Value,
) -> AppResult<Value> {
    let mut body = json!({
        "category": "laboratory",
        "test_name": "Full blood count",
        "priority": "routine",
        "clinical_note": "",
        "specimen_type": "Venous blood",
        "performing_service": "laboratory",
        "encounter_id": null,
        "code_system": null,
        "code": null,
        "code_version": null,
    });
    for (k, v) in fields.as_object().unwrap() {
        body[k] = v.clone();
    }
    Ok(h.command(
        role,
        "order.create",
        body,
        Some(&s(&visit["id"])),
        Some(visit_version),
    )
    .await?["resource"]
        .clone())
}

async fn order(h: &Harness, visit: &Value) -> Value {
    order_with(h, visit, "clinician", 2, json!({}))
        .await
        .unwrap()
}

async fn collect_with(
    h: &Harness,
    record: &Value,
    role: &str,
    mrn: &str,
    name: &str,
    version: i64,
) -> AppResult<Value> {
    let body = json!({
        "confirmed_mrn": mrn,
        "confirmed_name": name,
        "specimen_type": "",
        "collected_at": iso_now_minus(1),
    });
    Ok(h.command(
        role,
        "specimen.collect",
        body,
        Some(&s(&record["id"])),
        Some(version),
    )
    .await?["resource"]
        .clone())
}

async fn collect(h: &Harness, record: &Value) -> AppResult<Value> {
    collect_with(h, record, "nurse", "TEST-1", "Synthetic Patient", 1).await
}

fn values(flag: &str, value: &str) -> Value {
    json!([{
        "analyte": "Haemoglobin",
        "value": value,
        "unit": "g/dL",
        "reference_range": "12-16",
        "flag": flag,
    }])
}

async fn report(
    h: &Harness,
    record: &Value,
    flag: &str,
    version: i64,
    reason: &str,
) -> AppResult<Value> {
    let body = json!({"values": values(flag, "13.2"), "comment": "", "amendment_reason": reason});
    Ok(h.command(
        LAB,
        "result.record",
        body,
        Some(&s(&record["id"])),
        Some(version),
    )
    .await?["resource"]
        .clone())
}

/// Order through to a verified result; returns the order and result.
async fn verified(h: &Harness, visit: &Value, flag: &str) -> (Value, Value) {
    let record = order(h, visit).await;
    let specimen = collect(h, &record).await.unwrap();
    h.command(
        LAB,
        "specimen.receive",
        json!({"accession": specimen["accession"]}),
        Some(&s(&specimen["id"])),
        Some(1),
    )
    .await
    .unwrap();
    let entry = report(h, &record, flag, 3, "").await.unwrap();
    let result = h
        .command(
            LAB,
            "result.verify",
            json!({}),
            Some(&s(&entry["id"])),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    (record, result)
}

struct Review {
    id: String,
    version: i32,
    status: String,
    owner: String,
}

async fn review_of(h: &Harness, result: &Value) -> Review {
    let mut uow = h.uow().await;
    let rows: Vec<ResultReview> = uow
        .find(&[("result_id", s(&result["id"]).to_sql())])
        .await
        .unwrap();
    let row = &rows[0];
    Review {
        id: row.id.clone(),
        version: row.version,
        status: row.status.clone(),
        owner: row.owner_id.clone(),
    }
}

// --- tests ---------------------------------------------------------------------------

#[tokio::test]
async fn order_to_verified_result_and_closed_review() {
    let h = Harness::new().await;
    let (patient, visit, _, _, draft) = journey(&h).await;
    for role in ["nurse", "registrar", LAB] {
        let r = order_with(&h, &visit, role, 2, json!({})).await;
        assert_eq!(code(&r), Some("action_disallowed"), "{role}");
    }
    let r = order_with(&h, &visit, "cover", 2, json!({})).await;
    assert_eq!(code(&r), Some("resource_unavailable"));
    let r = order_with(
        &h,
        &visit,
        "clinician",
        2,
        json!({"performing_service": "missing"}),
    )
    .await;
    assert_eq!(code(&r), Some("service_unavailable"));
    let record = order_with(
        &h,
        &visit,
        "clinician",
        2,
        json!({"priority": "urgent", "clinical_note": "Pallor"}),
    )
    .await
    .unwrap();
    assert_eq!(
        (
            s(&record["status"]),
            s(&record["owner_id"]),
            s(&record["requester_service"])
        ),
        (
            "requested".to_string(),
            h.id("clinician"),
            "outpatient".to_string()
        )
    );
    let nurse_chart = chart(&h, "nurse", &patient).await.unwrap();
    let ids: Vec<String> = nurse_chart["orders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| s(&o["id"]))
        .collect();
    assert_eq!(ids, vec![s(&record["id"])]);
    let list = worklist(&h, LAB, None, 10, false).await.unwrap();
    let item = &list["items"][0];
    // The laboratory identifies the patient and the request; it has no chart.
    assert!(
        item["patient"]["mrn"] == "TEST-1" && item["order"]["clinical_note"] == "Pallor",
        "{item}"
    );
    let keys: BTreeSet<String> = item.as_object().unwrap().keys().cloned().collect();
    let expected: BTreeSet<String> = ["order", "patient", "specimens", "reports", "result"]
        .iter()
        .map(|k| k.to_string())
        .collect();
    assert_eq!(keys, expected);
    for role in ["nurse", "registrar", "clinician"] {
        assert_eq!(
            code(&worklist(&h, role, None, 10, false).await),
            Some("action_disallowed"),
            "{role}"
        );
    }
    assert_eq!(
        code(&chart(&h, LAB, &patient).await),
        Some("action_disallowed")
    );
    // A specimen taken from someone else is blocked before it exists.
    for (mrn, name) in [
        ("TEST-2", "Synthetic Patient"),
        ("TEST-1", "Another Patient"),
    ] {
        let r = collect_with(&h, &record, "nurse", mrn, name, 1).await;
        assert_eq!(code(&r), Some("patient_identity_mismatch"), "{mrn} {name}");
    }
    let specimen = collect_with(&h, &record, "nurse", "test-1", "Synthetic Patient", 1)
        .await
        .unwrap();
    assert!(!s(&specimen["accession"]).is_empty() && s(&specimen["collected_by"]) == h.id("nurse"));
    let r = collect_with(&h, &record, "nurse", "TEST-1", "Synthetic Patient", 2).await;
    assert_eq!(code(&r), Some("order_not_awaiting_specimen"));
    assert_eq!(
        code(&report(&h, &record, "normal", 2, "").await),
        Some("order_not_in_laboratory")
    );
    let r = h
        .command(
            LAB,
            "specimen.receive",
            json!({"accession": "WRONG"}),
            Some(&s(&specimen["id"])),
            Some(1),
        )
        .await;
    assert_eq!(code(&r), Some("specimen_identity_mismatch"));
    let received = h
        .command(
            LAB,
            "specimen.receive",
            json!({"accession": s(&specimen["accession"]).to_lowercase()}),
            Some(&s(&specimen["id"])),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(received["resource"]["status"], "received");
    let frozen = intent(&h, &draft).await;
    let entry = report(&h, &record, "normal", 3, "").await.unwrap();
    // A working entry is not a result: the clinician sees nothing yet.
    let c = chart(&h, "clinician", &patient).await.unwrap();
    assert!(
        c["results"] == json!([]) && c["orders"][0]["status"] == "in_progress",
        "{c}"
    );
    let edited = h
        .command(
            LAB,
            "result.update",
            json!({"values": values("normal", "13.4"), "comment": "Repeat run"}),
            Some(&s(&entry["id"])),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(edited["resource"]["values"][0]["value"], "13.4");
    let result = h
        .command_with_key(
            LAB,
            "result.verify",
            json!({}),
            Some(&s(&entry["id"])),
            Some(2),
            "v",
        )
        .await
        .unwrap();
    let replay = h
        .command_with_key(
            LAB,
            "result.verify",
            json!({}),
            Some(&s(&entry["id"])),
            Some(2),
            "v",
        )
        .await
        .unwrap();
    assert_eq!(result, replay);
    let result = result["resource"].clone();
    assert_eq!(
        (
            result["revision"].clone(),
            result["status"].clone(),
            result["critical"].clone(),
            result["self_verified"].clone()
        ),
        (json!(1), json!("final"), json!(false), json!(true))
    );
    let r = h
        .command(
            LAB,
            "result.update",
            json!({"values": values("normal", "13.2"), "comment": ""}),
            Some(&s(&entry["id"])),
            Some(2),
        )
        .await;
    assert_eq!(code(&r), Some("version_conflict"));
    assert_eq!(code(&sign(&h, &frozen).await), Some("sign_context_changed"));
    let c = chart(&h, "clinician", &patient).await.unwrap();
    assert_eq!(c["orders"][0]["status"], "reported");
    let shown: Vec<String> = c["results"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| s(&r["values"][0]["value"]))
        .collect();
    assert_eq!(shown, vec!["13.4"]);
    let statuses: Vec<String> = c["result_reviews"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| s(&r["status"]))
        .collect();
    assert_eq!(statuses, vec!["open"]);
    assert_eq!(
        worklist(&h, LAB, None, 10, false).await.unwrap()["items"],
        json!([])
    );
    assert_eq!(
        categories(&notices(&h, "clinician").await),
        vec!["result_ready"]
    );
    // A non-critical result is the owner's alone: nothing is raised to the service.
    assert_eq!(inbox(&h, "cover").await["items"], json!([]));
    let mine = reviews(&h, "clinician").await;
    let review = mine["items"][0].clone();
    assert_eq!(
        (s(&review["test_name"]), s(&review["patient"]["mrn"])),
        ("Full blood count".to_string(), "TEST-1".to_string())
    );
    assert_eq!(reviews(&h, "cover").await["items"], json!([]));
    for action in ["result.acknowledge", "result.take"] {
        let r = h
            .command("cover", action, json!({}), Some(&s(&review["id"])), Some(1))
            .await;
        assert!(
            matches!(
                code(&r),
                Some("resource_unavailable") | Some("result_review_not_escalated")
            ),
            "{action}: {:?}",
            code(&r)
        );
    }
    let acknowledged = h
        .command(
            "clinician",
            "result.acknowledge",
            json!({}),
            Some(&s(&review["id"])),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(acknowledged["resource"]["status"], "acknowledged");
    let r = h
        .command(
            "clinician",
            "result.acknowledge",
            json!({}),
            Some(&s(&review["id"])),
            Some(2),
        )
        .await;
    assert_eq!(code(&r), Some("result_review_not_open"));
    let closed = h
        .command(
            "clinician",
            "result.resolve",
            json!({"outcome": "no_action", "evidence": "Within range; no change to plan"}),
            Some(&s(&review["id"])),
            Some(2),
        )
        .await
        .unwrap();
    assert_eq!(
        (
            s(&closed["resource"]["status"]),
            s(&closed["resource"]["outcome"])
        ),
        ("resolved".to_string(), "no_action".to_string())
    );
    assert_eq!(reviews(&h, "clinician").await["items"], json!([]));
    let mut uow = h.uow().await;
    let stored: LabResult = uow.get(&s(&result["id"])).await.unwrap();
    let saved = uow.update(&stored).await;
    assert_eq!(
        saved.err().and_then(|e| e.code()),
        Some("immutable_clinical_record")
    );
}

#[tokio::test]
async fn critical_result_is_raised_at_once_and_can_be_taken_over() {
    let h = Harness::new().await;
    let (patient, visit, ..) = journey(&h).await;
    let (_record, result) = verified(&h, &visit, "critical").await;
    assert_eq!(result["critical"], json!(true));
    let review = review_of(&h, &result).await;
    // Raised in the verifying transaction, without waiting for a timer.
    let raised = inbox(&h, "cover").await;
    let item = raised["items"][0].clone();
    assert_eq!(
        (s(&item["subject_kind"]), s(&item["subject_id"])),
        ("result_unacknowledged".to_string(), review.id.clone())
    );
    assert_eq!(
        item["review"],
        json!({"id": review.id, "version": 1, "critical": true, "owner_name": "", "mine": false})
    );
    assert_eq!(
        item["patient"],
        json!({"id": patient["id"], "mrn": "TEST-1"})
    );
    let text = item.to_string();
    assert!(
        !text.contains("Haemoglobin") && !text.contains("13.2"),
        "{text}"
    );
    for role in ["clinician", "cover", "nurse"] {
        assert!(
            categories(&notices(&h, role).await).contains(&"critical_result".to_string()),
            "{role}"
        );
    }
    assert_eq!(sweep(&h).await, 0);
    // Until a colleague takes it over, the result gives them no chart access.
    assert_eq!(
        code(&chart(&h, "cover", &patient).await),
        Some("resource_unavailable")
    );
    let r = h
        .command("nurse", "result.take", json!({}), Some(&review.id), Some(1))
        .await;
    assert_eq!(code(&r), Some("action_disallowed"));
    let taken = h
        .command_with_key(
            "cover",
            "result.take",
            json!({}),
            Some(&review.id),
            Some(1),
            "take",
        )
        .await
        .unwrap();
    let replay = h
        .command_with_key(
            "cover",
            "result.take",
            json!({}),
            Some(&review.id),
            Some(1),
            "take",
        )
        .await
        .unwrap();
    assert_eq!(taken, replay);
    assert_eq!(s(&taken["resource"]["owner_id"]), h.id("cover"));
    let c = chart(&h, "cover", &patient).await.unwrap();
    assert_eq!(c["results"][0]["critical"], json!(true));
    let r = h
        .command(
            "clinician",
            "result.acknowledge",
            json!({}),
            Some(&review.id),
            Some(2),
        )
        .await;
    assert_eq!(code(&r), Some("resource_unavailable"));
    h.command(
        "cover",
        "result.acknowledge",
        json!({}),
        Some(&review.id),
        Some(2),
    )
    .await
    .unwrap();
    assert_eq!(inbox(&h, "cover").await["items"], json!([]));
    {
        let mut uow = h.uow().await;
        let rows: Vec<Escalation> = uow.find(&[]).await.unwrap();
        let row = &rows[0];
        assert_eq!(
            (row.status.as_str(), row.resolution.as_str()),
            ("resolved", "result_acknowledged")
        );
    }
    h.command(
        "cover",
        "result.resolve",
        json!({"outcome": "action_taken", "evidence": "Patient recalled; transfusion arranged"}),
        Some(&review.id),
        Some(3),
    )
    .await
    .unwrap();
    // The closed review no longer keeps the chart open to the colleague.
    assert_eq!(
        code(&chart(&h, "cover", &patient).await),
        Some("resource_unavailable")
    );
}

#[tokio::test]
async fn amendment_creates_a_new_obligation() {
    let h = Harness::new().await;
    let (patient, visit, ..) = journey(&h).await;
    let (record, result) = verified(&h, &visit, "normal").await;
    let first = review_of(&h, &result).await;
    assert_eq!(
        code(&report(&h, &record, "normal", 4, "").await),
        Some("amendment_reason_required")
    );
    let entry = report(&h, &record, "critical", 4, "Sample mislabelled on analyser")
        .await
        .unwrap();
    let amended = h
        .command(
            LAB,
            "result.verify",
            json!({}),
            Some(&s(&entry["id"])),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    assert_eq!(
        (
            amended["revision"].clone(),
            amended["status"].clone(),
            amended["critical"].clone()
        ),
        (json!(2), json!("amended"), json!(true))
    );
    // The unanswered first version is superseded; the amendment needs its own answer.
    assert_eq!(review_of(&h, &result).await.status, "superseded");
    let second = review_of(&h, &amended).await;
    assert!(second.status == "open" && second.id != first.id);
    let r = h
        .command(
            "clinician",
            "result.acknowledge",
            json!({}),
            Some(&first.id),
            Some(2),
        )
        .await;
    assert_eq!(code(&r), Some("result_review_not_open"));
    let c = chart(&h, "clinician", &patient).await.unwrap();
    let mut revisions: Vec<i64> = c["results"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["revision"].as_i64().unwrap())
        .collect();
    revisions.sort();
    assert_eq!(revisions, vec![1, 2]);
    h.command(
        "clinician",
        "result.resolve",
        json!({"outcome": "action_taken", "evidence": "Reviewed amended value"}),
        Some(&second.id),
        Some(1),
    )
    .await
    .unwrap();
    // A resolved review is reopened by a later amendment as a new obligation.
    let entry = report(&h, &record, "normal", 4, "Second correction")
        .await
        .unwrap();
    let third = h
        .command(
            LAB,
            "result.verify",
            json!({}),
            Some(&s(&entry["id"])),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    assert_eq!(review_of(&h, &amended).await.status, "resolved");
    assert_eq!(review_of(&h, &third).await.status, "open");
}

#[tokio::test]
async fn rejected_specimen_returns_to_collection_and_cancel_rules() {
    let h = Harness::new().await;
    let (_patient, visit, ..) = journey(&h).await;
    let record = order(&h, &visit).await;
    let specimen = collect(&h, &record).await.unwrap();
    let r = h
        .command(
            "nurse",
            "specimen.reject",
            json!({"reason": "x"}),
            Some(&s(&specimen["id"])),
            Some(1),
        )
        .await;
    assert_eq!(code(&r), Some("action_disallowed"));
    let rejected = h
        .command(
            LAB,
            "specimen.reject",
            json!({"reason": "Haemolysed sample"}),
            Some(&s(&specimen["id"])),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(rejected["resource"]["status"], "rejected");
    assert!(categories(&notices(&h, "clinician").await).contains(&"specimen_rejected".to_string()));
    let again = collect_with(&h, &record, "clinician", "TEST-1", "Synthetic Patient", 3)
        .await
        .unwrap();
    assert!(again["id"] != specimen["id"] && again["accession"] != specimen["accession"]);
    let r = h
        .command(
            "cover",
            "order.cancel",
            json!({"reason": "x"}),
            Some(&s(&record["id"])),
            Some(4),
        )
        .await;
    assert_eq!(code(&r), Some("resource_unavailable"));
    h.command(
        LAB,
        "specimen.receive",
        json!({"accession": again["accession"]}),
        Some(&s(&again["id"])),
        Some(1),
    )
    .await
    .unwrap();
    let r = h
        .command(
            "clinician",
            "order.cancel",
            json!({"reason": "Late"}),
            Some(&s(&record["id"])),
            Some(5),
        )
        .await;
    assert_eq!(code(&r), Some("order_not_cancellable"));
    let other = order(&h, &visit).await;
    let cancelled = h
        .command(
            "clinician",
            "order.cancel",
            json!({"reason": "Ordered on the wrong patient"}),
            Some(&s(&other["id"])),
            Some(1),
        )
        .await
        .unwrap();
    assert_eq!(cancelled["resource"]["status"], "cancelled");
    let r = collect_with(&h, &other, "nurse", "TEST-1", "Synthetic Patient", 2).await;
    assert_eq!(code(&r), Some("order_not_awaiting_specimen"));
}

#[tokio::test]
async fn laboratory_and_collection_are_limited_by_service() {
    let h = Harness::new().await;
    let (_patient, visit, ..) = journey(&h).await;
    let record = order(&h, &visit).await;
    h.tenant_sql(&format!(
        "UPDATE fos_membership SET service = 'elsewhere' WHERE id IN ('{}', '{}')",
        h.id(LAB),
        h.id("nurse")
    ))
    .await;
    assert_eq!(
        worklist(&h, LAB, None, 10, false).await.unwrap()["items"],
        json!([])
    );
    for role in ["nurse", LAB] {
        let r = collect_with(&h, &record, role, "TEST-1", "Synthetic Patient", 1).await;
        assert_eq!(code(&r), Some("resource_unavailable"), "{role}");
    }
}

#[tokio::test]
async fn handoff_carries_orders_and_unreviewed_results() {
    let h = Harness::new().await;
    let (patient, visit, scope, _, draft) = journey(&h).await;
    sign(&h, &intent(&h, &draft).await).await.unwrap();
    let pending = order(&h, &visit).await;
    let (_reported, result) = verified(&h, &visit, "normal").await;
    let handoff = h
        .command(
            "clinician",
            "handoff.offer",
            json!({"receiver_id": h.id("cover"), "summary": "Results pending"}),
            Some(&s(&scope["id"])),
            Some(1),
        )
        .await
        .unwrap()["resource"]
        .clone();
    h.command(
        "cover",
        "handoff.accept",
        json!({}),
        Some(&s(&handoff["id"])),
        Some(1),
    )
    .await
    .unwrap();
    let c = chart(&h, "cover", &patient).await.unwrap();
    let owner = c["orders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == pending["id"])
        .unwrap()["owner_id"]
        .clone();
    assert_eq!(s(&owner), h.id("cover"));
    assert_eq!(s(&c["result_reviews"][0]["owner_id"]), h.id("cover"));
    let review = review_of(&h, &result).await;
    let r = h
        .command(
            "clinician",
            "result.acknowledge",
            json!({}),
            Some(&review.id),
            Some(2),
        )
        .await;
    assert_eq!(code(&r), Some("resource_unavailable"));
    h.command(
        "cover",
        "result.acknowledge",
        json!({}),
        Some(&review.id),
        Some(2),
    )
    .await
    .unwrap();
    h.command(
        "cover",
        "order.cancel",
        json!({"reason": "No longer needed"}),
        Some(&s(&pending["id"])),
        Some(2),
    )
    .await
    .unwrap();
    assert_eq!(
        code(&chart(&h, "clinician", &patient).await),
        Some("resource_unavailable")
    );
}

#[tokio::test]
async fn unacknowledged_result_escalates_after_the_configured_time() {
    let h = Harness::new().await;
    let (_patient, visit, ..) = journey(&h).await;
    let (_record, result) = verified(&h, &visit, "normal").await;
    let review = review_of(&h, &result).await;
    h.tenant_sql("UPDATE fos_result_review SET created_at = now() - interval '31 minutes'")
        .await;
    assert_eq!(sweep(&h).await, 0);
    limits(&h, json!({}), Some(30)).await;
    assert_eq!(sweep(&h).await, 1);
    assert_eq!(sweep(&h).await, 0);
    let raised = inbox(&h, "cover").await;
    let item = &raised["items"][0];
    assert_eq!(
        (s(&item["subject_id"]), item["limit_minutes"].clone()),
        (review.id.clone(), json!(30))
    );
    assert_eq!(item["review"]["critical"], json!(false));
    h.command(
        "clinician",
        "result.acknowledge",
        json!({}),
        Some(&review.id),
        Some(1),
    )
    .await
    .unwrap();
    assert_eq!(inbox(&h, "cover").await["items"], json!([]));
}

#[tokio::test]
async fn orders_api_contract() {
    let h = Harness::new().await;
    let headers = |role: &str, key: &str, matched: Option<i64>| {
        let mut out = h.headers(role);
        out.push(("Idempotency-Key".to_string(), key.to_string()));
        if let Some(matched) = matched {
            out.push(("If-Match".to_string(), matched.to_string()));
        }
        out
    };
    let (_patient, visit, ..) = journey(&h).await;
    let body = json!({
        "test_name": "Malaria film",
        "specimen_type": "Capillary blood",
        "performing_service": "laboratory",
    });
    let path = format!("{ROOT}/visits/{}/orders", s(&visit["id"]));
    for invalid in [
        json!({"category": "imaging"}),
        json!({"priority": "now"}),
        json!({"owner_id": visit["id"]}),
        json!({"code": "X"}),
        json!({"performing_service": "Bad Code"}),
    ] {
        let mut merged = body.clone();
        for (k, v) in invalid.as_object().unwrap() {
            merged[k] = v.clone();
        }
        let bad = h
            .send(
                Method::POST,
                &path,
                &headers("clinician", "bad", Some(2)),
                Some(merged),
            )
            .await;
        assert_eq!(
            bad.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{invalid}: {bad:?}"
        );
    }
    let missing = h
        .send(
            Method::POST,
            &path,
            &headers("clinician", "o", None),
            Some(body.clone()),
        )
        .await;
    assert_eq!(missing.status, StatusCode::PRECONDITION_REQUIRED);
    let created = h
        .send(
            Method::POST,
            &path,
            &headers("clinician", "o", Some(2)),
            Some(body.clone()),
        )
        .await;
    assert_eq!(created.status, StatusCode::CREATED, "{created:?}");
    let record = created.resource().clone();
    let listed = h.get(LAB, "/laboratory/worklist").await;
    assert!(
        listed.status == StatusCode::OK && listed.body["items"][0]["order"]["id"] == record["id"],
        "{listed:?}"
    );
    assert_eq!(
        h.get("nurse", "/laboratory/worklist").await.status,
        StatusCode::FORBIDDEN
    );
    let collected = h
        .send(
            Method::POST,
            &format!("{ROOT}/orders/{}/specimens", s(&record["id"])),
            &headers("nurse", "c", Some(1)),
            Some(json!({
                "confirmed_mrn": "TEST-1",
                "confirmed_name": "Synthetic Patient",
                "collected_at": iso_now_minus(1),
            })),
        )
        .await;
    assert_eq!(collected.status, StatusCode::CREATED, "{collected:?}");
    let specimen = collected.resource().clone();
    let received = h
        .send(
            Method::POST,
            &format!("{ROOT}/specimens/{}/receive", s(&specimen["id"])),
            &headers(LAB, "r", Some(1)),
            Some(json!({"accession": specimen["accession"]})),
        )
        .await;
    assert_eq!(received.status, StatusCode::OK, "{received:?}");
    let reports = format!("{ROOT}/orders/{}/reports", s(&record["id"]));
    for invalid in [
        json!([]),
        json!([{"analyte": "X", "value": "1", "flag": "high"}]),
        json!([{"analyte": "X"}]),
    ] {
        let bad = h
            .send(
                Method::POST,
                &reports,
                &headers(LAB, "bad", Some(3)),
                Some(json!({"values": invalid})),
            )
            .await;
        assert_eq!(
            bad.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{invalid}: {bad:?}"
        );
    }
    let entered = h
        .send(
            Method::POST,
            &reports,
            &headers(LAB, "e", Some(3)),
            Some(json!({"values": values("abnormal", "13.2")})),
        )
        .await;
    assert_eq!(entered.status, StatusCode::CREATED, "{entered:?}");
    let verify = format!("{ROOT}/laboratory/reports/{}/verify", entered.id());
    assert_eq!(
        h.send(
            Method::POST,
            &verify,
            &headers("clinician", "x", Some(1)),
            None
        )
        .await
        .status,
        StatusCode::FORBIDDEN
    );
    let done = h
        .send(Method::POST, &verify, &headers(LAB, "v", Some(1)), None)
        .await;
    assert!(
        done.status == StatusCode::CREATED && done.resource()["status"] == "final",
        "{done:?}"
    );
    let mine = h.get("clinician", "/result-reviews").await;
    let review = mine.body["items"][0].clone();
    let resolve = format!("{ROOT}/result-reviews/{}/resolve", s(&review["id"]));
    for invalid in [
        json!({"outcome": "ignored", "evidence": "x"}),
        json!({"outcome": "no_action"}),
    ] {
        let bad = h
            .send(
                Method::POST,
                &resolve,
                &headers("clinician", "bad", Some(1)),
                Some(invalid.clone()),
            )
            .await;
        assert_eq!(
            bad.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{invalid}: {bad:?}"
        );
    }
    let closed = h
        .send(
            Method::POST,
            &resolve,
            &headers("clinician", "done", Some(1)),
            Some(json!({"outcome": "action_taken", "evidence": "Treatment started"})),
        )
        .await;
    assert_eq!(closed.status, StatusCode::OK, "{closed:?}");
    let acknowledged_at = &closed.resource()["acknowledged_at"];
    assert!(
        !acknowledged_at.is_null() && acknowledged_at != "",
        "{closed:?}"
    );
}

#[tokio::test]
async fn accepted_coverage_carries_orders_and_unreviewed_results() {
    let h = Harness::new().await;
    let (patient, visit, ..) = journey(&h).await;
    let pending = order(&h, &visit).await;
    let (_reported, result) = verified(&h, &visit, "normal").await;
    let member = h.member("clinician").clone();
    h.command(
        "administrator",
        "member.status",
        json!({"status": "suspended", "reason": "Immediate access restriction"}),
        Some(&member.id),
        Some(member.version as i64),
    )
    .await
    .unwrap();
    let cases = administration::coverage(&h.workspace("cover"), None, 30)
        .await
        .unwrap();
    let case = cases["items"][0].clone();
    h.command(
        "cover",
        "coverage.accept",
        json!({}),
        Some(&s(&case["id"])),
        Some(ver(&case)),
    )
    .await
    .unwrap();
    let c = chart(&h, "cover", &patient).await.unwrap();
    let owner = c["orders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == pending["id"])
        .unwrap()["owner_id"]
        .clone();
    assert_eq!(s(&owner), h.id("cover"));
    let review = review_of(&h, &result).await;
    assert_eq!(review.owner, h.id("cover"));
    h.command(
        "cover",
        "result.acknowledge",
        json!({}),
        Some(&review.id),
        Some(review.version as i64),
    )
    .await
    .unwrap();
}

#[tokio::test]
async fn laboratory_finds_reported_orders_to_amend() {
    let h = Harness::new().await;
    let (_patient, visit, ..) = journey(&h).await;
    let (first, first_result) = verified(&h, &visit, "normal").await;
    let (second, _) = verified(&h, &visit, "normal").await;

    let page = worklist(&h, LAB, None, 1, true).await.unwrap();
    // Newest first, each with the laboratory's own latest result and no chart content.
    assert_eq!(page["items"][0]["order"]["id"], second["id"]);
    let cursor = page["next_cursor"].as_str().map(str::to_string);
    let rest = worklist(&h, LAB, cursor.as_deref(), 1, true).await.unwrap();
    assert!(
        rest["items"][0]["order"]["id"] == first["id"] && rest["next_cursor"].is_null(),
        "{rest}"
    );
    assert_eq!(rest["items"][0]["result"]["id"], first_result["id"]);
    let entry = report(&h, &first, "normal", 4, "Transcription error")
        .await
        .unwrap();
    let all = worklist(&h, LAB, None, 10, true).await.unwrap();
    let item = items(&all)
        .iter()
        .find(|i| i["order"]["id"] == first["id"])
        .unwrap()
        .clone();
    let ids: Vec<String> = item["reports"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| s(&r["id"]))
        .collect();
    assert_eq!(ids, vec![s(&entry["id"])]);
    h.command(
        LAB,
        "result.verify",
        json!({}),
        Some(&s(&entry["id"])),
        Some(1),
    )
    .await
    .unwrap();
    let all = worklist(&h, LAB, None, 10, true).await.unwrap();
    let item = items(&all)
        .iter()
        .find(|i| i["order"]["id"] == first["id"])
        .unwrap()
        .clone();
    assert!(
        item["result"]["revision"] == json!(2) && item["reports"] == json!([]),
        "{item}"
    );
    for role in ["clinician", "nurse", "registrar"] {
        assert_eq!(
            code(&worklist(&h, role, None, 10, true).await),
            Some("action_disallowed"),
            "{role}"
        );
    }
    let listed = h.get(LAB, "/laboratory/reported?limit=1").await;
    assert!(
        listed.status == StatusCode::OK && items(&listed.body).len() == 1,
        "{listed:?}"
    );
    assert_eq!(
        h.get("clinician", "/laboratory/reported").await.status,
        StatusCode::FORBIDDEN
    );
}
