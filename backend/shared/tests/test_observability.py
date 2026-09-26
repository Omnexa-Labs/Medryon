from __future__ import annotations

import asyncio
import json
import uuid

import pytest
import structlog
from fastapi import FastAPI, Request
from httpx import ASGITransport, AsyncClient
from prometheus_client import CollectorRegistry
from shared.db import Base
from shared.observability import (
    REQUEST_ID_HEADER,
    add_metrics,
    add_readiness_route,
    add_request_id_middleware,
    configure_logging,
    get_request_id,
    redact_phi_processor,
    redact_text,
    redact_value,
    valid_request_id,
)
from shared.testing import temporary_database


def _client(app: FastAPI) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://t")


# ── request id ────────────────────────────────────────────────────────────────


def _request_id_app() -> FastAPI:
    app = FastAPI()
    add_request_id_middleware(app)

    @app.get("/echo")
    async def echo(request: Request):
        return {"state": request.state.request_id, "ctx": get_request_id()}

    return app


async def test_request_id_is_accepted_and_echoed():
    app = _request_id_app()
    async with _client(app) as client:
        response = await client.get("/echo", headers={REQUEST_ID_HEADER: "gw-abc.123_X"})
    assert response.headers[REQUEST_ID_HEADER] == "gw-abc.123_X"
    assert response.json() == {"state": "gw-abc.123_X", "ctx": "gw-abc.123_X"}
    # Context is cleared once the request is done.
    assert get_request_id() is None


async def test_request_id_generated_when_missing():
    app = _request_id_app()
    async with _client(app) as client:
        response = await client.get("/echo")
    generated = response.headers[REQUEST_ID_HEADER]
    uuid.UUID(generated)  # well-formed uuid4
    assert response.json()["state"] == generated


@pytest.mark.parametrize(
    "bad",
    ["", "   ", "x" * 129, "has space", "semi;colon", "new\nline", 'quote"d', "uni©ode"],
)
async def test_request_id_invalid_inbound_is_replaced(bad):
    assert valid_request_id(bad) is None
    if not bad.isascii() or "\n" in bad:
        return  # httpx refuses to send these at all; validation covered above
    app = _request_id_app()
    async with _client(app) as client:
        response = await client.get("/echo", headers={REQUEST_ID_HEADER: bad})
    assert response.headers[REQUEST_ID_HEADER] != bad
    uuid.UUID(response.headers[REQUEST_ID_HEADER])


def test_valid_request_id_bounds():
    assert valid_request_id("a" * 128) == "a" * 128
    assert valid_request_id(" trimmed ") == "trimmed"
    assert valid_request_id(None) is None


# ── readiness ─────────────────────────────────────────────────────────────────


async def test_readyz_200_with_database_and_checks():
    async with temporary_database(Base.metadata) as factory:
        app = FastAPI()

        async def broker_ok() -> bool:
            return True

        add_readiness_route(app, session_factory=factory, checks={"rabbitmq": broker_ok})
        async with _client(app) as client:
            response = await client.get("/readyz")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "checks": {"database": "ok", "rabbitmq": "ok"}}


async def test_readyz_503_names_failures_without_leaking_exception_text():
    app = FastAPI()

    async def raises() -> bool:
        raise RuntimeError("postgresql://user:SECRET@db-host/medapp refused")

    async def returns_false() -> bool:
        return False

    async def hangs() -> bool:
        await asyncio.sleep(5)
        return True

    add_readiness_route(
        app,
        checks={"raises": raises, "false": returns_false, "hangs": hangs},
        timeout_seconds=0.05,
    )
    async with _client(app) as client:
        response = await client.get("/readyz")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "not_ready"
    assert body["checks"] == {"raises": "failed", "false": "failed", "hangs": "timeout"}
    assert "SECRET" not in response.text
    assert "db-host" not in response.text


async def test_readyz_with_no_checks_is_ready():
    app = FastAPI()
    add_readiness_route(app)
    async with _client(app) as client:
        response = await client.get("/readyz")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "checks": {}}


# ── metrics ───────────────────────────────────────────────────────────────────


async def test_metrics_endpoint_uses_route_template_labels():
    registry = CollectorRegistry()
    app = FastAPI()
    add_metrics(app, "ehr_service", registry=registry)

    @app.get("/v1/patients/{patient_id}/vitals")
    async def vitals(patient_id: uuid.UUID):
        return {"patient_id": str(patient_id)}

    @app.get("/healthz")
    async def healthz():
        return {"status": "ok"}

    @app.get("/boom")
    async def boom():
        raise RuntimeError("kaboom")

    async with _client(app) as client:
        for _ in range(2):
            await client.get(f"/v1/patients/{uuid.uuid4()}/vitals")
        await client.get("/healthz")
        await client.get("/does-not-exist")
        with pytest.raises(RuntimeError):
            await client.get("/boom")
        scrape = await client.get("/metrics")

    assert scrape.status_code == 200
    assert scrape.headers["content-type"].startswith("text/plain")
    text = scrape.text
    assert (
        'http_requests_total{method="GET",route="/v1/patients/{patient_id}/vitals",'
        'service="ehr_service",status="200"} 2.0'
    ) in text
    assert 'route="unmatched",service="ehr_service",status="404"} 1.0' in text
    assert 'route="/boom",service="ehr_service",status="500"} 1.0' in text
    assert "/healthz" not in text
    assert 'route="/metrics"' not in text
    assert "http_request_duration_seconds_bucket" in text
    # No raw patient ids leaked into labels.
    assert 'vitals"' not in text.replace('{patient_id}/vitals"', "")


async def test_add_metrics_twice_on_same_registry_does_not_raise():
    registry = CollectorRegistry()
    add_metrics(FastAPI(), "a", registry=registry)
    add_metrics(FastAPI(), "b", registry=registry)


# ── redaction ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("contact ama@example.com now", "contact [REDACTED:email] now"),
        ("call +233 24 123 4567", "call [REDACTED:phone]"),
        ("call +233241234567", "call [REDACTED:phone]"),
        ("call 0241234567 or 024-123-4567", "call [REDACTED:phone] or [REDACTED:phone]"),
        ("intl +447911123456", "intl [REDACTED:phone]"),
        ("card GHA-123456789-0", "card [REDACTED:ghana_card]"),
        ("card gha-1234567890", "card [REDACTED:ghana_card]"),
        ("nhis 12345678", "nhis [REDACTED:nhis]"),
        ("nhis 1234567890", "nhis [REDACTED:nhis]"),
        # Not PHI: short numbers, UUIDs, hex ids, ISO timestamps, versions.
        ("code 1234", "code 1234"),
        ("id 3f2504e0-4f89-11d3-9a0c-0305e82c3301", "id 3f2504e0-4f89-11d3-9a0c-0305e82c3301"),
        ("rid 9f86d081884c7d659a2feaa0c55ad015", "rid 9f86d081884c7d659a2feaa0c55ad015"),
        ("at 2026-09-26T10:11:12.123456+00:00", "at 2026-09-26T10:11:12.123456+00:00"),
        ("v 1.2.3", "v 1.2.3"),
    ],
)
def test_redact_text(text, expected):
    assert redact_text(text) == expected


def test_redact_value_sensitive_keys_and_nesting():
    event = {
        "event": "login for ama@example.com",
        "password": "hunter2",
        "access_token": "eyJ...",
        "Authorization": "Bearer xyz",
        "otp": 123456,
        "code": "998877",
        "invite_code": "ABCDEF",
        "status_code": 401,
        "country_code": "GH",
        "user": {"email": "x@y.io", "phone": "0241234567", "client_secret": "s", "age": 33},
        "items": [{"token": "t"}, "GHA-123456789-0", 7],
        "count": 3,
    }
    out = redact_value(event)
    assert out["event"] == "login for [REDACTED:email]"
    for key in ("password", "access_token", "Authorization", "otp", "code", "invite_code"):
        assert out[key] == "[REDACTED]", key
    assert out["status_code"] == 401
    assert out["country_code"] == "GH"
    assert out["user"] == {
        "email": "[REDACTED:email]",
        "phone": "[REDACTED:phone]",
        "client_secret": "[REDACTED]",
        "age": 33,
    }
    assert out["items"] == [{"token": "[REDACTED]"}, "[REDACTED:ghana_card]", 7]
    assert out["count"] == 3


def test_processor_preserves_structlog_keys_and_is_wired(capsys):
    event_dict = {
        "event": "x",
        "level": "info",
        "timestamp": "2026-09-26T00:00:00",
        "request_id": "12345678",
        "password": "p",
    }
    out = redact_phi_processor(None, "info", event_dict)
    assert out["request_id"] == "12345678"
    assert out["timestamp"] == "2026-09-26T00:00:00"
    assert out["password"] == "[REDACTED]"

    configure_logging("INFO")
    assert redact_phi_processor in structlog.get_config()["processors"]
    structlog.get_logger("t").info("otp sent to 0241234567", otp="123456", email="a@b.co")
    line = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert line["event"] == "otp sent to [REDACTED:phone]"
    assert line["otp"] == "[REDACTED]"
    assert line["email"] == "[REDACTED:email]"
