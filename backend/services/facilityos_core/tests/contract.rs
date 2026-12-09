//! The committed OpenAPI document (packages/openapi) is the contract: every operation in it
//! is routed by the Rust core with the same method and path, nothing clinical is routed
//! without being documented, and the document is kept in its canonical form.

mod common;

use axum::http::{Method, StatusCode};
use common::Harness;
use serde_json::Value;

const OPENAPI: &str = include_str!("../../../../packages/openapi/facilityos_service.json");
const EXTENSIONS: &str =
    include_str!("../../../../packages/openapi/facilityos_core_extensions.json");
fn contract() -> Value {
    facilityos::contract::merged(
        &serde_json::from_str(OPENAPI).unwrap(),
        Some(&serde_json::from_str(EXTENSIONS).unwrap()),
    )
    .unwrap()
}

#[tokio::test]
async fn every_openapi_operation_is_routed() {
    let h = Harness::new().await;
    let document = contract();
    let paths = document["paths"].as_object().unwrap();
    let mut checked = 0;
    let mut missing = Vec::new();
    for (path, operations) in paths {
        let concrete = path
            .replace("{section}", "allergy")
            .replace("{id}", "00000000-0000-4000-8000-000000000001")
            .replace("{user_id}", "00000000-0000-4000-8000-000000000002");
        for method in operations.as_object().unwrap().keys() {
            let method: Method = method.to_uppercase().parse().unwrap();
            // Unauthenticated: a routed operation answers 401/422/200/503, never 404/405.
            let response = h.send(method.clone(), &concrete, &[], None).await;
            if matches!(
                response.status,
                StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED
            ) {
                missing.push(format!("{method} {path} -> {}", response.status));
            }
            checked += 1;
        }
    }
    assert_eq!(
        checked, 99,
        "98 preserved operations and one Rust extension"
    );
    assert!(missing.is_empty(), "unrouted operations: {missing:#?}");
}

#[tokio::test]
async fn the_route_inventory_is_real_and_equals_the_contract() {
    let h = Harness::new().await;
    let document = contract();
    let inventory = facilityos::api::inventory();
    assert_eq!(
        facilityos::contract::differences(&document, &inventory),
        Vec::<String>::new()
    );
    // The inventory is what the router answers, not a second list that could drift.
    assert_eq!(
        inventory.len(),
        99 + facilityos::contract::UNDOCUMENTED.len()
    );
    for (method, path) in &inventory {
        let concrete = path
            .replace("{section}", "allergy")
            .replace("{id}", "00000000-0000-4000-8000-000000000001")
            .replace("{user_id}", "00000000-0000-4000-8000-000000000002");
        let method: Method = method.to_uppercase().parse().unwrap();
        let response = h.send(method.clone(), &concrete, &[], None).await;
        assert!(
            !matches!(
                response.status,
                StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED
            ),
            "{method} {path} -> {}",
            response.status
        );
    }
}

#[test]
fn the_committed_document_is_canonical() {
    let document: Value = serde_json::from_str(OPENAPI).unwrap();
    assert!(
        facilityos::contract::canonical(&document) == OPENAPI,
        "packages/openapi/facilityos_service.json is not canonical; run make contracts"
    );
}
