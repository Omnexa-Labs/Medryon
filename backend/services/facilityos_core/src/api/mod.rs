//! HTTP transport: route inventory, middleware and operational probes.
//!
//! Web and tablet clients reach this API through the workspace BFF. Responses are
//! compressed (gzip/brotli) when the client accepts it, bodies are bounded, slow requests
//! time out (an interrupted command is resolved by retrying its idempotency key), every
//! response is `Cache-Control: no-store`, and request ids are propagated for log joins.

pub mod extract;
pub mod routes;

use std::sync::{Arc, LazyLock, OnceLock};
use std::time::{Duration, Instant};

use axum::extract::{DefaultBodyLimit, MatchedPath, Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use metrics_exporter_prometheus::{Matcher, PrometheusBuilder, PrometheusHandle};
use regex::Regex;
use serde_json::json;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::compression::CompressionLayer;
use tower_http::timeout::TimeoutLayer;
use tracing::Instrument;

use crate::application::escalation::timers;
use crate::infrastructure::db::Uow;
use crate::services::Services;

pub const CONTROL_HEAD: &str = "fos_control_0003";
pub const TENANT_HEAD: &str = "fos_tenant_0013";
/// Bodies above this are refused; the BFF forwards at most 64 KiB.
pub const MAX_BODY_BYTES: usize = 1 << 20;
const REQUEST_ID: &str = "x-request-id";
const DURATION_BUCKETS: &[f64] = &[
    0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0,
];

static REQUEST_ID_PATTERN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9._-]{1,128}$").unwrap());
static METRICS: OnceLock<Option<PrometheusHandle>> = OnceLock::new();

fn metrics_handle() -> Option<&'static PrometheusHandle> {
    METRICS
        .get_or_init(|| {
            PrometheusBuilder::new()
                .set_buckets_for_metric(
                    Matcher::Full("http_request_duration_seconds".into()),
                    DURATION_BUCKETS,
                )
                .ok()?
                .install_recorder()
                .ok()
        })
        .as_ref()
}

/// Accept a well-formed inbound `X-Request-Id`, otherwise mint one; echo it and log with it.
async fn request_context(request: Request, next: Next) -> Response {
    let inbound = request
        .headers()
        .get(REQUEST_ID)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|v| REQUEST_ID_PATTERN.is_match(v))
        .map(str::to_string);
    let request_id = inbound.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let span = tracing::info_span!("request", request_id = %request_id, method = %request.method());
    let mut response = next.run(request).instrument(span).await;
    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(&request_id) {
        headers.insert(REQUEST_ID, value);
    }
    // Clinical responses are never cached by browsers, tablets or intermediaries.
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

/// `http_requests_total` / `http_request_duration_seconds` by route template.
async fn record_metrics(State(service): State<Arc<str>>, request: Request, next: Next) -> Response {
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str().to_string())
        .unwrap_or_else(|| "unmatched".into());
    if matches!(route.as_str(), "/metrics" | "/healthz" | "/readyz") {
        return next.run(request).await;
    }
    let method = request.method().to_string();
    let started = Instant::now();
    let response = next.run(request).await;
    let labels = [
        ("service", service.to_string()),
        ("method", method.clone()),
        ("route", route.clone()),
        ("status", response.status().as_u16().to_string()),
    ];
    metrics::counter!("http_requests_total", &labels).increment(1);
    metrics::histogram!(
        "http_request_duration_seconds",
        &[
            ("service", service.to_string()),
            ("method", method),
            ("route", route)
        ]
    )
    .record(started.elapsed().as_secs_f64());
    response
}

async fn healthz(State(services): State<Arc<Services>>) -> Json<serde_json::Value> {
    Json(json!({"status": "ok", "service": services.settings.service_name}))
}

async fn database_ready(services: &Services) -> bool {
    let control: Option<String> = sqlx::query_scalar("SELECT version_num FROM alembic_version")
        .fetch_optional(&services.control)
        .await
        .ok()
        .flatten();
    if control.as_deref() != Some(CONTROL_HEAD) {
        return false;
    }
    for authority in services.authorities() {
        let Ok(lease) = services.tenants.lease(&authority) else {
            return false;
        };
        let tenant: Option<String> = sqlx::query_scalar("SELECT version_num FROM alembic_version")
            .fetch_optional(&lease.pool)
            .await
            .ok()
            .flatten();
        if tenant.as_deref() != Some(TENANT_HEAD) {
            return false;
        }
    }
    true
}

/// Selected migration heads on the control store and every configured tenant.
async fn readyz(State(services): State<Arc<Services>>) -> Response {
    let ready = tokio::time::timeout(Duration::from_secs(2), database_ready(&services))
        .await
        .unwrap_or(false);
    let status = if ready {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    let body = json!({
        "status": if ready { "ready" } else { "not_ready" },
        "checks": {"database": if ready { "ok" } else { "failed" }},
    });
    (status, Json(body)).into_response()
}

/// For monitoring: 503 when any clinical authority's timers have stopped.
async fn workerz(State(services): State<Arc<Services>>) -> Response {
    for authority in services.authorities() {
        let running = async {
            let lease = services.tenants.lease(&authority)?;
            let mut uow = Uow::begin(&lease.pool, None).await?;
            let state = timers(&mut uow).await?;
            uow.commit().await?;
            Ok::<_, crate::error::AppError>(state["running"].as_bool().unwrap_or(false))
        }
        .await;
        match running {
            Ok(true) => {}
            Ok(false) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({"status": "stale"})),
                )
                    .into_response()
            }
            Err(error) => return error.into_response(),
        }
    }
    Json(json!({"status": "ok"})).into_response()
}

async fn metrics_text() -> Response {
    match metrics_handle() {
        Some(handle) => (
            [(
                header::CONTENT_TYPE,
                "text/plain; version=0.0.4; charset=utf-8",
            )],
            handle.render(),
        )
            .into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn not_found() -> Response {
    (StatusCode::NOT_FOUND, Json(json!({"detail": "Not Found"}))).into_response()
}

fn panic_response(_: Box<dyn std::any::Any + Send + 'static>) -> Response {
    tracing::error!("facilityos.handler_panic");
    let mut response = (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({"error": {"code": "internal_error"}})),
    )
        .into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// Operational endpoints served beside the clinical routes.
const OPERATIONAL: &[(&str, &str)] = &[
    ("get", "/healthz"),
    ("get", "/readyz"),
    ("get", "/workerz"),
    ("get", "/metrics"),
];

/// Every operation the application routes, as (lower-case method, path).
pub fn inventory() -> Vec<(&'static str, String)> {
    let mut operations = routes::inventory();
    operations.extend(OPERATIONAL.iter().map(|(m, p)| (*m, p.to_string())));
    operations
}

/// The complete application.
pub fn app(services: Arc<Services>) -> Router {
    let _ = metrics_handle();
    let service_name: Arc<str> = Arc::from(services.settings.service_name.as_str());
    let timeout = Duration::from_secs(services.settings.request_timeout_seconds.max(1));
    Router::new()
        .merge(routes::router())
        .route("/healthz", get(healthz))
        .route("/readyz", get(readyz))
        .route("/workerz", get(workerz))
        .route("/metrics", get(metrics_text))
        .route_layer(middleware::from_fn_with_state(service_name, record_metrics))
        .fallback(not_found)
        .with_state(services)
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(CompressionLayer::new())
        .layer(TimeoutLayer::with_status_code(
            StatusCode::SERVICE_UNAVAILABLE,
            timeout,
        ))
        .layer(CatchPanicLayer::custom(panic_response))
        .layer(middleware::from_fn(request_context))
}
