"""Process telemetry: one provider, no duplicate instrumentation, W3C
propagation over HTTP and RabbitMQ, the sanitising export gate and
behaviour when the collector and Sentry are unreachable
(shared/observability/telemetry.py, span_export.py, events/bus.py).

Propagation is checked over a REAL local HTTP hop: the downstream service
app is served by a stdlib HTTP server on 127.0.0.1, so the caller's request
goes through httpx's real (globally instrumented) transport — exactly the
production path. No collector, broker or Sentry server is needed.
"""

from __future__ import annotations

import asyncio
import json
import logging
import socket
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import httpx
import pytest
import sentry_sdk
from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import SpanKind, StatusCode
from shared.events import EventBus
from shared.events.schema import DomainEvent
from shared.observability import instrument_app, telemetry
from shared.observability.span_export import SanitizingSpanExporter
from shared.observability.telemetry import init_process_telemetry
from shared.testing.telemetry import install_test_telemetry, reset_process_telemetry

CLIENT_TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736"
CLIENT_SPAN_ID = "00f067aa0ba902b7"
CLIENT_TRACEPARENT = f"00-{CLIENT_TRACE_ID}-{CLIENT_SPAN_ID}-01"


@pytest.fixture(autouse=True)
def _fresh_telemetry(monkeypatch):
    for name in (
        "SENTRY_DSN",
        "OTEL_SDK_DISABLED",
        "OTEL_EXPORTER_OTLP_ENDPOINT",
        "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
        telemetry.TRUST_REMOTE_PARENT_ENV,
    ):
        monkeypatch.delenv(name, raising=False)
    reset_process_telemetry()
    yield
    reset_process_telemetry()


# ── a real local HTTP server in front of an ASGI app ────────────────────────


@contextmanager
def serve_asgi(app) -> Iterator[str]:
    """Serve `app` on 127.0.0.1:<free port> with the stdlib HTTP server.

    Requests are bridged into the app on a dedicated event loop (via an
    un-instrumented ASGITransport), so the only httpx client span in a test
    is the caller's own.
    """
    loop = asyncio.new_event_loop()
    loop_thread = threading.Thread(target=loop.run_forever, daemon=True)
    loop_thread.start()

    async def forward(method: str, path: str, headers: dict[str, str], body: bytes):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://service") as client:
            response = await client.request(method, path, headers=headers, content=body)
            return response.status_code, list(response.headers.items()), response.content

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def _handle(self) -> None:
            length = int(self.headers.get("content-length") or 0)
            body = self.rfile.read(length) if length else b""
            headers = {k: v for k, v in self.headers.items() if k.lower() != "host"}
            future = asyncio.run_coroutine_threadsafe(
                forward(self.command, self.path, headers, body), loop
            )
            status, response_headers, content = future.result(timeout=10)
            self.send_response(status)
            for key, value in response_headers:
                if key.lower() not in {"content-length", "transfer-encoding", "connection"}:
                    self.send_header(key, value)
            self.send_header("content-length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        do_GET = do_POST = _handle

        def log_message(self, *args) -> None:
            return None

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server_thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()
        loop.call_soon_threadsafe(loop.stop)
        loop_thread.join(timeout=5)
        loop.close()


def _closed_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _otel_middleware_count(app: FastAPI) -> int:
    """OpenTelemetry ASGI layers in the app's built middleware stack."""
    count, layer, seen = 0, app.build_middleware_stack(), 0
    while layer is not None and seen < 50:
        count += type(layer).__name__ == "OpenTelemetryMiddleware"
        layer, seen = getattr(layer, "app", None), seen + 1
    return count


# ── one provider, instrumentation applied once ──────────────────────────────


def test_repeated_create_app_keeps_one_provider_and_instruments_once(caplog):
    apps = [FastAPI() for _ in range(3)]
    with caplog.at_level(logging.WARNING):
        for app in apps:
            instrument_app(app, service_name="svc")
            instrument_app(app, service_name="svc")  # e.g. a second create_app hook
        init_process_telemetry("svc", worker="outbox_relay")  # worker in the same process
        provider = trace.get_tracer_provider()
        for app in apps[1:]:
            instrument_app(app, service_name="svc")
    assert isinstance(provider, TracerProvider)
    assert trace.get_tracer_provider() is provider is telemetry._STATE.provider
    assert "Overriding of current TracerProvider" not in caplog.text
    assert all(_otel_middleware_count(app) == 1 for app in apps)
    assert telemetry.HTTPXClientInstrumentor().is_instrumented_by_opentelemetry


def test_disabled_sdk_installs_nothing(monkeypatch):
    monkeypatch.setenv("OTEL_SDK_DISABLED", "true")
    app = FastAPI()
    instrument_app(app, service_name="svc")
    assert init_process_telemetry("svc") is None
    assert not isinstance(trace.get_tracer_provider(), TracerProvider)
    assert _otel_middleware_count(app) == 0


# ── propagation ─────────────────────────────────────────────────────────────


async def test_caller_to_service_propagation_over_real_http(monkeypatch):
    provider, exporter = install_test_telemetry(monkeypatch, "edge", ratio=1.0)
    service = FastAPI()

    @service.get("/v1/patients/{patient_id}/summary")
    async def summary(patient_id: str, request: Request):
        return {"traceparent": request.headers.get("traceparent")}

    instrument_app(service, service_name="ehr_service")

    with serve_asgi(service) as service_url:
        caller = FastAPI()

        @caller.get("/v1/me/summary")
        async def proxy():
            async with httpx.AsyncClient(base_url=service_url, trust_env=False) as client:
                response = await client.get("/v1/patients/0244123456/summary", params={"q": "x"})
            return response.json()

        instrument_app(caller, service_name="api_gateway")
        init_process_telemetry("edge")  # a repeated init must not double-instrument httpx
        async with AsyncClient(transport=ASGITransport(app=caller), base_url="http://edge") as c:
            response = await c.get("/v1/me/summary")
    assert response.status_code == 200
    provider.force_flush()
    spans = exporter.get_finished_spans()

    servers = [s for s in spans if s.kind is SpanKind.SERVER]
    clients = [s for s in spans if s.kind is SpanKind.CLIENT]
    assert len(clients) == 1, [s.name for s in clients]  # httpx instrumented once
    assert len(servers) == 2, [s.name for s in servers]  # one server span per app
    edge = next(s for s in servers if s.attributes.get("http.route") == "/v1/me/summary")
    downstream = next(s for s in servers if s is not edge)
    [client] = clients
    assert client.parent.span_id == edge.context.span_id
    assert downstream.parent.span_id == client.context.span_id
    assert {s.context.trace_id for s in spans} == {edge.context.trace_id}
    received = response.json()["traceparent"]
    assert received.split("-")[1] == f"{edge.context.trace_id:032x}"
    # The export gate removed the query and the phone number in the path.
    for span in spans:
        assert "0244123456" not in json.dumps(dict(span.attributes), default=str)
        assert "q=x" not in json.dumps(dict(span.attributes), default=str)


async def _request_with_client_traceparent(app: FastAPI) -> httpx.Response:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://svc") as client:
        return await client.get(
            "/v1/ping", headers={"traceparent": CLIENT_TRACEPARENT, "baggage": "patient=x"}
        )


def _ping_app() -> FastAPI:
    app = FastAPI()

    @app.get("/v1/ping")
    async def ping():
        return {"ok": True}

    return app


async def test_internal_service_continues_the_callers_trace(monkeypatch):
    provider, exporter = install_test_telemetry(monkeypatch, "svc", ratio=0.0)
    app = _ping_app()
    instrument_app(app, service_name="svc")
    assert (await _request_with_client_traceparent(app)).status_code == 200
    provider.force_flush()
    # ratio 0, but the trusted caller's sampled decision is followed.
    [server] = [s for s in exporter.get_finished_spans() if s.kind is SpanKind.SERVER]
    assert f"{server.context.trace_id:032x}" == CLIENT_TRACE_ID
    assert f"{server.parent.span_id:016x}" == CLIENT_SPAN_ID


async def test_untrusted_edge_starts_a_fresh_trace_and_ignores_sampled_flag(monkeypatch):
    provider, exporter = install_test_telemetry(monkeypatch, "edge", trust_remote_parent=False)
    app = _ping_app()
    instrument_app(app, service_name="edge")
    assert (await _request_with_client_traceparent(app)).status_code == 200
    provider.force_flush()
    [server] = [s for s in exporter.get_finished_spans() if s.kind is SpanKind.SERVER]
    assert f"{server.context.trace_id:032x}" != CLIENT_TRACE_ID
    assert server.parent is None

    # And the client's sampled flag cannot force sampling at the edge.
    reset_process_telemetry()
    provider, exporter = install_test_telemetry(
        monkeypatch, "edge", ratio=0.0, trust_remote_parent=False
    )
    app = _ping_app()
    instrument_app(app, service_name="edge")
    for _ in range(5):
        assert (await _request_with_client_traceparent(app)).status_code == 200
    provider.force_flush()
    assert exporter.get_finished_spans() == ()


async def test_bus_publish_consume_round_trip_carries_trace_context(monkeypatch):
    provider, exporter = install_test_telemetry(monkeypatch, "ehr_service")
    bus = EventBus("amqp://guest:guest@127.0.0.1:1/")
    published: list = []

    class FakeExchange:
        async def publish(self, message, routing_key, mandatory):
            published.append((message, routing_key))

    async def connected() -> None:
        return None

    monkeypatch.setattr(bus, "_ensure_connected", connected)
    bus._exchange = FakeExchange()
    event = DomainEvent(
        type="patient.snapshot.updated",
        source="ehr_service",
        data={"note": "Akosua Mensah-Boateng: suspected tuberculosis"},
    )
    tracer = trace.get_tracer("test")
    with tracer.start_as_current_span("POST /v1/patients/{patient_id}/notes") as request_span:
        await bus.publish(event)
    [(message, routing_key)] = published
    assert routing_key == "patient.snapshot.updated"
    assert set(message.headers) == {"traceparent"}

    class Incoming:
        redelivered = False

        def __init__(self) -> None:
            # aio-pika hands header values back as bytes; the consumer copes.
            self.headers = {k: v.encode() for k, v in message.headers.items()}
            self.body = message.body
            self.routing_key = routing_key
            self.outcome: str | None = None

        async def ack(self) -> None:
            self.outcome = "ack"

        async def reject(self, requeue: bool) -> None:
            self.outcome = f"reject requeue={requeue}"

    seen: dict = {}

    async def handler(evt: DomainEvent) -> None:
        seen["span"] = trace.get_current_span().get_span_context()
        seen["id"] = evt.id

    ok = Incoming()
    await bus._consumer("mil.projection", handler, 3)(ok)

    async def failing(evt: DomainEvent) -> None:
        raise RuntimeError("Akosua Mensah-Boateng could not be projected")

    bad = Incoming()
    await bus._consumer("mil.projection", failing, 3)(bad)

    provider.force_flush()
    spans = exporter.get_finished_spans()
    [producer] = [s for s in spans if s.kind is SpanKind.PRODUCER]
    consumers = [s for s in spans if s.kind is SpanKind.CONSUMER]
    assert len(consumers) == 2
    trace_id = request_span.get_span_context().trace_id
    assert producer.parent.span_id == request_span.get_span_context().span_id
    for consumer in consumers:
        assert consumer.context.trace_id == trace_id
        assert consumer.parent.span_id == producer.context.span_id
    assert seen["span"].span_id == consumers[0].context.span_id  # handler ran inside it
    assert seen["id"] == event.id and ok.outcome == "ack"
    assert bad.outcome == "reject requeue=True"
    failed = consumers[1]
    assert failed.status.status_code is StatusCode.ERROR
    assert failed.attributes["error.type"] == "RuntimeError"
    dumped = " ".join(
        json.dumps(dict(s.attributes), default=str) + str(s.status.description) for s in spans
    )
    assert "Akosua" not in dumped and "tuberculosis" not in dumped


# ── the export gate ─────────────────────────────────────────────────────────


def test_sanitizing_exporter_drops_urls_queries_sql_exception_text_and_prompts():
    inner = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(SanitizingSpanExporter(inner)))
    tracer = provider.get_tracer("test")
    span = tracer.start_span(
        "GET /v1/patients/0244123456/notes",
        kind=SpanKind.SERVER,
        attributes={
            "http.request.method": "GET",
            "http.route": "/v1/patients/{patient_id}/notes",
            "url.full": "https://u:pw@api.medapp.example/v1/patients/0244123456?name=Akosua",
            "http.url": "https://api.medapp.example/v1/x?token=tok-secret",
            "http.target": "/v1/patients/GHA-123456789-0?q=1",
            "url.query": "name=Akosua",
            "db.statement": "SELECT * FROM patients WHERE name = 'Akosua'",
            "db.query.text": "SELECT 'Akosua'",
            "db.operation": "SELECT * FROM patients",
            "gen_ai.prompt": "Akosua has tuberculosis",
            "gen_ai.completion": "start RHZE",
            "llm.prompts": "Akosua",
            "medapp.prompt": "Akosua",
            "http.request.header.authorization": ("Bearer tok-secret",),
            "user_agent.original": "Akosua's phone",
            "client.address": "10.0.0.1",
            "enduser.id": "akosua.mensah@example.com",
            "medapp.node": "assess",
            "medapp.input_tokens": 12,
        },
    )
    try:
        raise ValueError("Akosua Mensah-Boateng NHIS 87654321")
    except ValueError as exc:
        span.record_exception(exc)
        span.set_status(StatusCode.ERROR, "Akosua Mensah-Boateng NHIS 87654321")
    span.end()
    [out] = inner.get_finished_spans()
    assert dict(out.attributes) == {
        "http.request.method": "GET",
        "http.route": "/v1/patients/{patient_id}/notes",
        "url.full": "https://api.medapp.example/v1/patients/:id",
        "http.url": "https://api.medapp.example/v1/x",
        "http.target": "/v1/patients/:id",
        "db.operation": "SELECT",
        "medapp.node": "assess",
        "medapp.input_tokens": 12,
    }
    assert out.name == "GET /v1/patients/:id/notes"
    [event] = out.events
    assert event.name == "exception"
    assert dict(event.attributes) == {"exception.type": "ValueError", "exception.escaped": "False"}
    assert out.status.status_code is StatusCode.ERROR and out.status.description is None


# ── telemetry outage ────────────────────────────────────────────────────────


async def test_unreachable_collector_and_sentry_do_not_affect_requests(monkeypatch):
    dead = _closed_port()
    monkeypatch.setenv("OTEL_EXPORTER_OTLP_ENDPOINT", f"http://127.0.0.1:{dead}")
    monkeypatch.setenv("OTEL_TRACES_SAMPLER_ARG", "1.0")
    monkeypatch.setenv("SENTRY_DSN", f"http://publickey@127.0.0.1:{dead}/1")
    try:
        app = _ping_app()

        @app.get("/v1/fail-softly")
        async def fail_softly():
            sentry_sdk.capture_exception(RuntimeError("Akosua Mensah-Boateng"))
            sentry_sdk.capture_message("clinical prose")
            return {"ok": True}

        instrument_app(app, service_name="svc")  # the real OTLP exporter and Sentry client
        provider = telemetry._STATE.provider
        assert provider is not None and sentry_sdk.get_client().is_active()

        started = time.monotonic()
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://svc") as c:
            for _ in range(20):
                assert (await c.get("/v1/ping")).status_code == 200
                assert (await c.get("/v1/fail-softly")).status_code == 200
        elapsed = time.monotonic() - started
        assert elapsed < 5, f"requests were slowed by telemetry export: {elapsed:.1f}s"
        # Flushing to the dead collector is bounded and does not raise.
        flush_started = time.monotonic()
        provider.force_flush(timeout_millis=3000)
        assert time.monotonic() - flush_started < 10
    finally:
        sentry_sdk.get_client().close(timeout=0.5)
        sentry_sdk.get_global_scope().set_client(None)
