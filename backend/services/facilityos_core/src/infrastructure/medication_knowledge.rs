//! Medicine identity from the MedAPP unified intelligence gateway.
//!
//! POSTs each prescribed medicine NAME to `normalize_medication` as consumer
//! `facilityos` with FacilityOS's own service identity. No patient, visit, facility or
//! prescriber identifier leaves. Never fails: a failure is `unavailable` with a reason.

use std::time::Duration;

use futures::future::join_all;
use serde_json::{json, Value};

use super::security::issue_service_token;

pub const PATH: &str = "/v1/medical-grounding/gateway/capabilities/normalize_medication";
pub const MAX_NAMES: usize = 10;
pub const LIMITS: &[&str] = &[
    "identity_only_not_interactions_or_dose",
    "rxnorm_is_us_vocabulary_not_national_registration",
];

pub struct MedicationKnowledge {
    base_url: String,
    secret: String,
    audience: String,
    issuer: String,
    client: reqwest::Client,
}

fn unavailable(reason: &str) -> Value {
    json!({"status": "unavailable", "reason": reason, "source": null, "medicines": [], "limits": LIMITS})
}

impl MedicationKnowledge {
    pub fn new(
        base_url: &str,
        secret: &str,
        audience: &str,
        issuer: &str,
        timeout_seconds: f64,
    ) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs_f64(timeout_seconds))
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()
            .expect("http client");
        MedicationKnowledge {
            base_url: base_url.trim_end_matches('/').into(),
            secret: secret.into(),
            audience: audience.into(),
            issuer: issuer.into(),
            client,
        }
    }

    pub async fn identify(&self, names: &[String]) -> Value {
        if self.base_url.is_empty() || self.secret.len() < 32 {
            return unavailable("not_configured");
        }
        let token = issue_service_token(
            "facilityos_service",
            &self.secret,
            &self.audience,
            &self.issuer,
        );
        let url = format!("{}{PATH}", self.base_url);
        let medicines: Vec<Value> = join_all(names.iter().take(MAX_NAMES).map(|name| {
            let token = token.clone();
            let url = url.clone();
            async move {
                let short: String = name.chars().take(120).collect();
                let response = self
                    .client
                    .post(&url)
                    .bearer_auth(token)
                    .json(&json!({"consumer": "facilityos", "input": {"name": short, "max_candidates": 3}}))
                    .send()
                    .await;
                let body = match response {
                    Ok(r) if r.status().as_u16() == 200 => r.json::<Value>().await.ok(),
                    _ => None,
                };
                let Some(body) = body.filter(|b| b.get("capability").and_then(Value::as_str) == Some("normalize_medication")) else {
                    return json!({"medication": name, "status": "unavailable"});
                };
                let status = match body.get("status") {
                    Some(Value::String(s)) => s.clone(),
                    Some(Value::Null) | None => "None".to_string(),
                    Some(other) => other.to_string(),
                };
                let rows: Vec<&Value> = body
                    .get("data")
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter(|r| r.is_object()).collect())
                    .unwrap_or_default();
                let empty = json!({});
                let top = if status == "ok" { rows.first().copied().unwrap_or(&empty) } else { &empty };
                let ingredients: Vec<Value> = top
                    .get("ingredients")
                    .and_then(Value::as_array)
                    .map(|items| {
                        items
                            .iter()
                            .filter_map(|i| i.get("name").filter(|n| !n.is_null() && n.as_str() != Some("")).cloned())
                            .take(6)
                            .collect()
                    })
                    .unwrap_or_default();
                let candidates: Vec<Value> = if status == "ambiguous" {
                    rows.iter().take(3).map(|r| json!({"rxcui": r.get("rxcui"), "name": r.get("name")})).collect()
                } else {
                    vec![]
                };
                let warnings: Vec<Value> = body
                    .get("warnings")
                    .and_then(Value::as_array)
                    .map(|w| {
                        w.iter()
                            .take(4)
                            .map(|v| {
                                let text = v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string());
                                Value::String(text.chars().take(200).collect())
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                json!({
                    "medication": name,
                    "status": status,
                    "rxcui": top.get("rxcui"),
                    "rxnorm_name": top.get("name"),
                    "ingredients": ingredients,
                    "candidates": candidates,
                    "warnings": warnings,
                })
            }
        }))
        .await;
        if medicines
            .iter()
            .all(|m| m.get("status").and_then(Value::as_str) == Some("unavailable"))
        {
            return unavailable("gateway_unavailable");
        }
        json!({
            "status": "checked",
            "reason": null,
            "source": "rxnorm via medapp intelligence gateway",
            "medicines": medicines,
            "limits": LIMITS,
        })
    }
}
