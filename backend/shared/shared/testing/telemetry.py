"""Test helpers for process-wide telemetry (never imported by runtime code).

`init_process_telemetry` installs OpenTelemetry globals once per process by
design. Tests that need a provider with a known sampler and an in-memory
exporter call `install_test_telemetry()`, which first undoes whatever an
earlier `create_app()` installed. Resetting the global TracerProvider uses
OpenTelemetry's private module state — acceptable in a test helper only.
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Callable
from types import ModuleType
from typing import Any

from opentelemetry import propagate, trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.util._once import Once

from shared.observability import error_tracking, telemetry


def reset_process_telemetry() -> None:
    """Forget the installed provider, propagator, httpx patch and Sentry flag."""
    if telemetry.HTTPXClientInstrumentor is not None:
        instrumentor = telemetry.HTTPXClientInstrumentor()
        if instrumentor.is_instrumented_by_opentelemetry:
            instrumentor.uninstrument()
    provider = telemetry._STATE.provider
    if provider is not None:
        provider.shutdown()
    trace._TRACER_PROVIDER_SET_ONCE = Once()  # type: ignore[attr-defined]
    trace._TRACER_PROVIDER = None  # type: ignore[attr-defined]
    propagate.set_global_textmap(telemetry.build_propagator())
    telemetry._STATE = telemetry._ProcessTelemetry()
    error_tracking._initialised = False


def install_test_telemetry(
    monkeypatch,
    service_name: str = "test_service",
    *,
    ratio: float = 1.0,
    trust_remote_parent: bool = True,
) -> tuple[TracerProvider, InMemorySpanExporter]:
    """Fresh process telemetry exporting (sanitised) spans to memory.

    Uses the production `init_process_telemetry` path, so the batch
    processor, sanitiser, propagator and httpx instrumentation are the real
    ones; call `provider.force_flush()` before reading the exporter.
    """
    reset_process_telemetry()
    monkeypatch.setenv("OTEL_TRACES_SAMPLER_ARG", str(ratio))
    monkeypatch.delenv("OTEL_SDK_DISABLED", raising=False)
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    exporter = InMemorySpanExporter()
    provider = telemetry.init_process_telemetry(
        service_name, trust_remote_parent=trust_remote_parent, span_exporter=exporter
    )
    assert provider is not None, "telemetry did not initialise"
    return provider, exporter


class TelemetryInitReached(Exception):
    """Raised by the stand-in `init_process_telemetry` to stop an entrypoint."""


def entrypoint_telemetry_call(
    monkeypatch, module: ModuleType, entry: Callable[[], Any]
) -> dict[str, Any]:
    """Run a worker entrypoint up to its `init_process_telemetry` call.

    `module.init_process_telemetry` is replaced by a recorder that stops the
    entrypoint, and `asyncio.run` fails the test if the worker loop would
    start first. Returns the call's arguments (`service_name`, `worker`,
    `otlp_endpoint`, …). Raises AssertionError when the entrypoint never
    initialises telemetry.
    """
    calls: list[dict[str, Any]] = []

    def record(service_name: str, **kwargs: Any) -> None:
        calls.append({"service_name": service_name, **kwargs})
        raise TelemetryInitReached

    def loop_before_telemetry(*args: Any, **kwargs: Any) -> None:
        for arg in args:
            close = getattr(arg, "close", None)
            if callable(close):  # do not leak an un-awaited coroutine
                close()
        raise AssertionError("worker loop started before init_process_telemetry")

    assert hasattr(module, "init_process_telemetry"), (
        f"{module.__name__} does not import init_process_telemetry"
    )
    monkeypatch.setattr(module, "init_process_telemetry", record)
    monkeypatch.setattr(asyncio, "run", loop_before_telemetry)
    with contextlib.suppress(TelemetryInitReached):
        entry()
    assert calls, f"{module.__name__} entrypoint returned without init_process_telemetry"
    return calls[0]


__all__ = [
    "TelemetryInitReached",
    "entrypoint_telemetry_call",
    "install_test_telemetry",
    "reset_process_telemetry",
]
