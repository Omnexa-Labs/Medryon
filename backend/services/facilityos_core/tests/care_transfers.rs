mod common;
use axum::http::{Method, StatusCode};
use common::*;
use facilityos::application::queries;
use facilityos::domain::administration::{Service, Unit};
use facilityos::domain::records::*;
use serde_json::{json, Value};

async fn prepare() -> (Harness, String, String, Scope) {
    let h = Harness::new().await;
    let (patient, visit, _) = h.assigned_visit("TRANSFER-SYN").await;
    let mut uow = h.uow().await;
    let units: Vec<Unit> = uow
        .find(&[("facility_id", h.facility.to_sql())])
        .await
        .unwrap();
    uow.insert(&Service {
        facility_id: h.facility.clone(),
        code: "surgery".into(),
        display_name: "Surgical services".into(),
        unit_id: units[0].id.clone(),
        ..Default::default()
    })
    .await
    .unwrap();
    let mut receiver: Membership = uow.get(&h.id("cover")).await.unwrap();
    receiver.service = "surgery".into();
    uow.change(&mut receiver).await.unwrap();
    let scopes: Vec<Scope> = uow.find(&[("visit_id", visit.to_sql())]).await.unwrap();
    uow.commit().await.unwrap();
    (h, patient, visit, scopes[0].clone())
}
async fn offer(h: &Harness, scope: &Scope) -> Value {
    let r = h.post("clinician", &format!("/responsibility-scopes/{}/handoffs", scope.id), Some(i64::from(scope.version)), json!({"receiver_id": h.id("cover"), "summary": "Synthetic transfer with explicit pending follow-up"})).await;
    assert_eq!(r.status, StatusCode::CREATED, "{r:?}");
    r.resource().clone()
}

#[tokio::test]
async fn corrected_result_after_transfer_routes_to_current_service_and_retains_versions() {
    use facilityos::domain::escalation::Escalation;
    use facilityos::domain::orders::{LabResult, ResultReview};
    let (h, _, visit, scope) = prepare().await;
    let order = h.command("clinician", "order.create", json!({"category":"laboratory", "test_name":"Synthetic test", "priority":"routine", "specimen_type":"Blood", "performing_service":"laboratory", "clinical_note":"Synthetic"}), Some(&visit), Some(2)).await.unwrap()["resource"].clone();
    let oid = order["id"].as_str().unwrap();
    let mut uow = h.uow().await;
    let patient: Patient = uow
        .get(order["patient_id"].as_str().unwrap())
        .await
        .unwrap();
    uow.commit().await.unwrap();
    let specimen = h.command("nurse", "specimen.collect", json!({"confirmed_mrn":patient.mrn, "confirmed_name":patient.display_name, "specimen_type":"Blood", "collected_at":iso_now_minus(1)}), Some(oid), Some(1)).await.unwrap()["resource"].clone();
    h.command(
        "lab_technician",
        "specimen.receive",
        json!({"accession":specimen["accession"]}),
        Some(specimen["id"].as_str().unwrap()),
        Some(1),
    )
    .await
    .unwrap();
    let report = h.command("lab_technician", "result.record", json!({"values":[{"analyte":"Synthetic", "value":"synthetic", "unit":"", "reference_range":"", "flag":"critical"}], "comment":"Synthetic only", "amendment_reason":""}), Some(oid), Some(3)).await.unwrap()["resource"].clone();
    h.command(
        "lab_technician",
        "result.verify",
        json!({}),
        Some(report["id"].as_str().unwrap()),
        Some(1),
    )
    .await
    .unwrap();
    let handoff = offer(&h, &scope).await;
    h.command(
        "cover",
        "handoff.accept",
        json!({}),
        Some(handoff["id"].as_str().unwrap()),
        Some(1),
    )
    .await
    .unwrap();
    let mut uow = h.uow().await;
    let current: facilityos::domain::orders::Order = uow.get(oid).await.unwrap();
    let old_reviews: Vec<ResultReview> = uow.find(&[("order_id", oid.to_sql())]).await.unwrap();
    assert_eq!(old_reviews[0].service, "surgery");
    assert_eq!(old_reviews[0].owner_id, h.id("cover"));
    let alerts: Vec<Escalation> = uow
        .find(&[("subject_id", old_reviews[0].id.to_sql())])
        .await
        .unwrap();
    assert_eq!(alerts[0].service, "surgery");
    uow.commit().await.unwrap();
    let amendment = h.command("lab_technician", "result.record", json!({"values":[{"analyte":"Synthetic", "value":"corrected", "unit":"", "reference_range":"", "flag":"critical"}], "comment":"Synthetic amendment", "amendment_reason":"Correct synthetic transcription"}), Some(oid), Some(i64::from(current.version))).await.unwrap()["resource"].clone();
    h.command(
        "lab_technician",
        "result.verify",
        json!({}),
        Some(amendment["id"].as_str().unwrap()),
        Some(1),
    )
    .await
    .unwrap();
    let mut uow = h.uow().await;
    let reviews: Vec<ResultReview> = uow.find(&[("order_id", oid.to_sql())]).await.unwrap();
    let results: Vec<LabResult> = uow.find(&[("order_id", oid.to_sql())]).await.unwrap();
    assert_eq!(results.len(), 2);
    assert_eq!(reviews.len(), 2);
    assert!(reviews
        .iter()
        .all(|r| r.owner_id == h.id("cover") && r.service == "surgery"));
    assert!(reviews.iter().any(|r| r.status == "superseded"));
    assert!(reviews
        .iter()
        .any(|r| r.result_revision == 2 && r.status != "superseded"));
    uow.commit().await.unwrap();
    assert!(
        h.get("clinician", "/my-work").await.body["outgoing_handoffs"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn cross_service_acceptance_moves_owned_work_once_and_preserves_requester() {
    let (h, patient, visit, scope) = prepare().await;
    let task = h
        .command(
            "clinician",
            "task.create",
            json!({"title":"Pending synthetic review", "due_at":iso_now_plus(60)}),
            Some(&visit),
            Some(2),
        )
        .await
        .unwrap();
    let order = h.command("clinician", "order.create", json!({"category":"laboratory", "test_name":"Synthetic test", "priority":"routine", "specimen_type":"Blood", "performing_service":"laboratory", "clinical_note":"Synthetic"}), Some(&visit), Some(2)).await.unwrap();
    let handoff = offer(&h, &scope).await;
    assert_eq!(handoff["source_service"], "outpatient");
    assert_eq!(handoff["target_service"], "surgery");
    assert_eq!(
        h.get("cover", &format!("/patients/{patient}/chart"))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    let inbox = h.get("cover", "/my-work").await;
    assert_eq!(inbox.body["handoffs"][0]["patient"]["mrn"], "TRANSFER-SYN");
    let route = format!("/handoffs/{}/accept", handoff["id"].as_str().unwrap());
    let accepted = h
        .mutate(
            Method::POST,
            "cover",
            &route,
            "accepted-once",
            Some(1),
            json!({}),
        )
        .await;
    assert_eq!(accepted.status, StatusCode::OK, "{accepted:?}");
    assert_eq!(
        h.mutate(
            Method::POST,
            "cover",
            &route,
            "accepted-once",
            Some(1),
            json!({})
        )
        .await
        .body,
        accepted.body
    );
    let mut uow = h.uow().await;
    let moved: Scope = uow.get(&scope.id).await.unwrap();
    let current: Visit = uow.get(&visit).await.unwrap();
    let task: Task = uow
        .get(task["resource"]["id"].as_str().unwrap())
        .await
        .unwrap();
    let order: facilityos::domain::orders::Order = uow
        .get(order["resource"]["id"].as_str().unwrap())
        .await
        .unwrap();
    assert_eq!(
        (moved.holder_id.as_str(), moved.service.as_str()),
        (h.id("cover").as_str(), "surgery")
    );
    assert_eq!(current.service, "surgery");
    assert_eq!(task.owner_id, h.id("cover"));
    assert_eq!(task.service, "surgery");
    assert_eq!(order.owner_id, h.id("cover"));
    assert_eq!(order.requester_id, h.id("clinician"));
    assert_eq!(order.requester_service, "outpatient");
    uow.commit().await.unwrap();
    assert_eq!(
        h.get("clinician", &format!("/patients/{patient}/chart"))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        h.get("cover", &format!("/patients/{patient}/chart"))
            .await
            .status,
        StatusCode::OK
    );
}

#[tokio::test]
async fn refusal_retains_sender_and_is_recoverable_without_granting_chart_access() {
    let (h, patient, _, scope) = prepare().await;
    let handoff = offer(&h, &scope).await;
    let route = format!("/handoffs/{}/decline", handoff["id"].as_str().unwrap());
    assert_eq!(
        h.post(
            "clinician",
            &route,
            Some(1),
            json!({"reason":"Not receiver"})
        )
        .await
        .status,
        StatusCode::NOT_FOUND
    );
    let refused = h
        .mutate(
            Method::POST,
            "cover",
            &route,
            "refuse-once",
            Some(1),
            json!({"reason":"Required capacity unavailable"}),
        )
        .await;
    assert_eq!(refused.status, StatusCode::OK, "{refused:?}");
    assert_eq!(
        refused.resource()["decision_reason"],
        "Required capacity unavailable"
    );
    assert_eq!(
        h.mutate(
            Method::POST,
            "cover",
            &route,
            "refuse-once",
            Some(1),
            json!({"reason":"Required capacity unavailable"})
        )
        .await
        .body,
        refused.body
    );
    let work = h.get("clinician", "/my-work").await;
    assert_eq!(work.body["outgoing_handoffs"][0]["status"], "declined");
    assert_eq!(
        h.get("cover", &format!("/patients/{patient}/chart"))
            .await
            .status,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        h.get("clinician", &format!("/patients/{patient}/chart"))
            .await
            .status,
        StatusCode::OK
    );
    let stale = h
        .post(
            "cover",
            &format!("/handoffs/{}/accept", handoff["id"].as_str().unwrap()),
            Some(2),
            json!({}),
        )
        .await;
    assert_eq!(stale.code(), Some("handoff_not_offered"));
}

#[tokio::test]
async fn new_documentation_after_offer_blocks_acceptance_without_orphaning_it() {
    let (h, _, visit, scope) = prepare().await;
    let handoff = offer(&h, &scope).await;
    h.command(
        "clinician",
        "encounter.start",
        json!({}),
        Some(&visit),
        Some(2),
    )
    .await
    .unwrap();
    let accepted = h
        .post(
            "cover",
            &format!("/handoffs/{}/accept", handoff["id"].as_str().unwrap()),
            Some(1),
            json!({}),
        )
        .await;
    assert_eq!(accepted.code(), Some("handoff_documentation_required"));
    let mut uow = h.uow().await;
    assert_eq!(
        uow.get::<Scope>(&scope.id).await.unwrap().holder_id,
        h.id("clinician")
    );
    uow.commit().await.unwrap();
}

#[tokio::test]
async fn acceptance_rechecks_destination_service_and_pending_work_privileges() {
    let (h, _, visit, scope) = prepare().await;
    let handoff = offer(&h, &scope).await;
    h.command(
        "clinician",
        "task.create",
        json!({"title":"New pending duty", "due_at":iso_now_plus(60)}),
        Some(&visit),
        Some(2),
    )
    .await
    .unwrap();
    let mut uow = h.uow().await;
    let mut receiver: Membership = uow.get(&h.id("cover")).await.unwrap();
    receiver.privileges.retain(|p| p != "task.complete");
    uow.change(&mut receiver).await.unwrap();
    uow.commit().await.unwrap();
    let route = format!("/handoffs/{}/accept", handoff["id"].as_str().unwrap());
    assert_eq!(
        h.post("cover", &route, Some(1), json!({})).await.code(),
        Some("receiver_pending_work_ineligible")
    );
    let mut uow = h.uow().await;
    receiver.service = "outpatient".into();
    uow.change(&mut receiver).await.unwrap();
    uow.commit().await.unwrap();
    assert_eq!(
        h.post("cover", &route, Some(1), json!({})).await.code(),
        Some("handoff_destination_changed")
    );
}

#[tokio::test]
async fn unavailable_destination_and_foreign_facility_receiver_are_refused() {
    let (h, _, _, scope) = prepare().await;
    let mut uow = h.uow().await;
    let mut service = uow
        .services_by_code(&h.facility, "surgery", false)
        .await
        .unwrap()
        .remove(0);
    service.active = false;
    uow.change(&mut service).await.unwrap();
    uow.commit().await.unwrap();
    let body = json!({"receiver_id":h.id("cover"), "summary":"Synthetic"});
    let route = format!("/responsibility-scopes/{}/handoffs", scope.id);
    assert_eq!(
        h.post("clinician", &route, Some(1), body).await.code(),
        Some("service_unavailable")
    );
    let other = Harness::new().await;
    let foreign = h
        .post(
            "clinician",
            &route,
            Some(1),
            json!({"receiver_id":other.id("cover"), "summary":"Foreign tenant"}),
        )
        .await;
    assert_eq!(foreign.status, StatusCode::NOT_FOUND);
    assert_eq!(
        queries::patients(&h.workspace("cover"), None, 20)
            .await
            .unwrap()["items"],
        json!([])
    );
}
