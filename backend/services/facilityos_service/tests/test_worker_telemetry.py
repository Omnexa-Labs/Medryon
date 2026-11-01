"""`python -m app.worker` initialises telemetry before its loops start."""

from __future__ import annotations

from app import worker
from app.config import Settings
from shared.testing.telemetry import entrypoint_telemetry_call


def test_worker_entrypoint_initialises_telemetry(monkeypatch):
    monkeypatch.setenv("FACILITYOS_OTLP_ENDPOINT", "http://collector.test:4317")
    call = entrypoint_telemetry_call(monkeypatch, worker, worker.cli)
    assert call == {
        "service_name": Settings().service_name,
        "worker": "facilityos_worker",
        "otlp_endpoint": "http://collector.test:4317",
    }
