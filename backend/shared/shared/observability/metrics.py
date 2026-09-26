"""Prometheus HTTP metrics (audit R-20).

`add_metrics(app, service_name)` installs a middleware that records

    http_requests_total{service, method, route, status}
    http_request_duration_seconds{service, method, route}   (histogram)

and a `GET /metrics` endpoint in the Prometheus text format, so the two
Terraform alerts that already reference these series can fire.

The `route` label is the matched route *template* (`/v1/patients/{patient_id}`),
not the raw path: labelling with raw paths would mint one time series per
patient id and blow up cardinality. Requests that match no route are
labelled `unmatched`. `/metrics`, `/healthz` and `/readyz` are not recorded
— scrapes and probes would otherwise dominate every counter.

Pure ASGI so streamed and errored responses are timed too; an exception
that escapes the app is recorded as status 500 and re-raised.
"""

from __future__ import annotations

import time
import weakref

from fastapi import FastAPI
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    Histogram,
    generate_latest,
)
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

DEFAULT_SKIP_PATHS: frozenset[str] = frozenset({"/metrics", "/healthz", "/readyz"})
UNMATCHED_ROUTE = "unmatched"

# Buckets tuned for an API whose p99 target is well under a second, with a
# tail up to 10 s so upstream timeouts (gateway → service) remain visible.
DURATION_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)

# One metric family per registry. Prometheus refuses to register the same
# name twice, and `create_app()` runs once per test — so the metrics are
# created lazily and reused for every app that shares a registry.
_families: weakref.WeakKeyDictionary[CollectorRegistry, tuple[Counter, Histogram]] = (
    weakref.WeakKeyDictionary()
)


def _metric_families(registry: CollectorRegistry) -> tuple[Counter, Histogram]:
    found = _families.get(registry)
    if found is None:
        found = (
            Counter(
                "http_requests_total",
                "HTTP requests handled, by matched route template and status.",
                ("service", "method", "route", "status"),
                registry=registry,
            ),
            Histogram(
                "http_request_duration_seconds",
                "HTTP request latency in seconds, by matched route template.",
                ("service", "method", "route"),
                buckets=DURATION_BUCKETS,
                registry=registry,
            ),
        )
        _families[registry] = found
    return found


def route_template(scope: Scope) -> str:
    """The matched route's path template, once the router has run."""
    route = scope.get("route")
    if route is None:
        return UNMATCHED_ROUTE
    template = getattr(route, "path_format", None) or getattr(route, "path", None)
    return template or UNMATCHED_ROUTE


class MetricsMiddleware:
    def __init__(
        self,
        app: ASGIApp,
        *,
        service_name: str,
        registry: CollectorRegistry = REGISTRY,
        skip_paths: frozenset[str] = DEFAULT_SKIP_PATHS,
    ) -> None:
        self.app = app
        self.service_name = service_name
        self.skip_paths = skip_paths
        self.requests, self.duration = _metric_families(registry)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("path") in self.skip_paths:
            await self.app(scope, receive, send)
            return

        status_code = 500
        started = time.perf_counter()

        async def send_recording_status(message: Message) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
            await send(message)

        try:
            await self.app(scope, receive, send_recording_status)
        finally:
            elapsed = time.perf_counter() - started
            method = str(scope.get("method", "GET"))
            route = route_template(scope)
            self.requests.labels(self.service_name, method, route, str(status_code)).inc()
            self.duration.labels(self.service_name, method, route).observe(elapsed)


def add_metrics(
    app: FastAPI,
    service_name: str,
    *,
    registry: CollectorRegistry = REGISTRY,
    path: str = "/metrics",
    skip_paths: frozenset[str] = DEFAULT_SKIP_PATHS,
) -> None:
    """Install the metrics middleware and `GET /metrics` on `app`.

    Pass a private `CollectorRegistry()` in tests that assert on output so
    counters from other apps in the same process do not bleed in.
    """
    app.add_middleware(
        MetricsMiddleware,
        service_name=service_name,
        registry=registry,
        skip_paths=frozenset(skip_paths) | {path},
    )

    @app.get(path, tags=["meta"], include_in_schema=False)
    async def metrics() -> Response:
        return Response(content=generate_latest(registry), media_type=CONTENT_TYPE_LATEST)


__all__ = [
    "DEFAULT_SKIP_PATHS",
    "DURATION_BUCKETS",
    "UNMATCHED_ROUTE",
    "MetricsMiddleware",
    "add_metrics",
    "route_template",
]
