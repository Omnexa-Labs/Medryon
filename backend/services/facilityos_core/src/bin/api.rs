//! `facilityos-api`: the clinical core HTTP API.

use facilityos::config::Settings;
use facilityos::infrastructure::security::check_jwt_secret_at_boot;
use facilityos::services::Services;

fn init_logging(level: &str) {
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(level.to_lowercase()));
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .with_current_span(true)
        .init();
}

async fn shutdown_signal() {
    let interrupt = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            signal.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = interrupt => {},
        _ = terminate => {},
    }
}

/// Container health probe: `facilityos-api --healthcheck` exits 0 when `/healthz` answers.
async fn healthcheck() -> Result<(), String> {
    let port = std::env::var("FACILITYOS_BIND")
        .ok()
        .and_then(|b| b.rsplit(':').next().map(str::to_string))
        .unwrap_or_else(|| "8021".into());
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(4))
        .no_proxy()
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(format!("http://127.0.0.1:{port}/healthz"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(format!("healthz returned {}", response.status()))
    }
}

#[tokio::main]
async fn main() -> Result<(), String> {
    if std::env::args().any(|a| a == "--healthcheck") {
        return healthcheck().await;
    }
    let settings = Settings::from_env()?;
    init_logging(&settings.log_level);
    check_jwt_secret_at_boot(&settings.jwt_secret, &settings.env, &settings.service_name)?;
    let bind = settings.bind.clone();
    let services = Services::new(settings)?;
    let app = facilityos::api::app(services.clone());
    let listener = tokio::net::TcpListener::bind(&bind)
        .await
        .map_err(|e| format!("bind {bind}: {e}"))?;
    tracing::info!(bind = %bind, "facilityos.api_started");
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .map_err(|e| e.to_string())?;
    services.close().await;
    Ok(())
}
