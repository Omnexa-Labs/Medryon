"""Allowlisting span exporter: the last gate before spans leave the process.

Instrumentation libraries decide what they record, and several record more
than we may export: full URLs with query strings (`http.url`, `url.full`,
`http.target`), client IPs and user agents, captured headers when an
`OTEL_INSTRUMENTATION_HTTP_CAPTURE_HEADERS_*` env var is set, exception
messages and stack traces on span events, and free-text status
descriptions. `SanitizingSpanExporter` wraps the real exporter and rebuilds
every span from an allowlist before it is handed over:

  - attributes: only `ALLOWED_ATTRIBUTES` (+ `rpc.*` and the
    `medapp.evaluation.*` counters); URL/path attributes are reduced to the
    path with id-like segments as `:id` (`sanitize_url` / `sanitize_path`);
    string values are PHI-pattern redacted and length-bounded.
  - span events: names kept, attributes allowlisted, so an `exception`
    event keeps `exception.type` but loses `exception.message` and
    `exception.stacktrace`.
  - status: the code is kept, the description is always dropped.
  - links: span contexts kept, attributes allowlisted.
  - span names: id-like path segments rewritten (instrumentations name
    server spans by route template, but a custom span might not).

Resource attributes (`service.name`, …) are set by us and pass unchanged.
A span the sanitiser cannot rebuild is dropped, never exported raw, and the
wrapper never raises into the BatchSpanProcessor thread.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping, Sequence
from typing import Any

from opentelemetry.sdk.trace import Event, ReadableSpan
from opentelemetry.sdk.trace.export import SpanExporter, SpanExportResult
from opentelemetry.trace import Link, Status

from .sanitize import safe_text, sanitize_path, sanitize_url, sql_operation

logger = logging.getLogger(__name__)

# Keys whose values are structural (methods, statuses, templates, systems,
# opaque ids). Everything else an instrumentation sets is dropped.
ALLOWED_ATTRIBUTES = frozenset(
    {
        # HTTP (old and stable semantic conventions)
        "http.method",
        "http.request.method",
        "http.route",
        "http.status_code",
        "http.response.status_code",
        "http.scheme",
        "http.flavor",
        "url.scheme",
        "network.protocol.version",
        "server.address",
        "server.port",
        "net.peer.name",
        "net.peer.port",
        "net.host.port",
        "error.type",
        # Messaging (RabbitMQ via shared.events.bus)
        "messaging.system",
        "messaging.destination",
        "messaging.destination.name",
        "messaging.operation",
        "messaging.operation.name",
        "messaging.operation.type",
        "messaging.message.id",
        "messaging.rabbitmq.destination.routing_key",
        # Databases
        "db.system",
        "db.system.name",
        "db.operation",
        "db.operation.name",
        # Span events
        "exception.type",
        "exception.escaped",
        # medapp_ai OTelCallbackHandler + bus — ids, names, counts, latencies.
        "medapp.span_kind",
        "medapp.trace_id",
        "medapp.agent_id",
        "medapp.node",
        "medapp.langgraph_step",
        "medapp.alias",
        "medapp.model",
        "medapp.provider",
        "medapp.tool",
        "medapp.message_count",
        "medapp.prompt_count",
        "medapp.input_tokens",
        "medapp.output_tokens",
        "medapp.latency_ms",
        "medapp.error_type",
        "medapp.delivery_attempt",
    }
)
ALLOWED_PREFIXES = ("rpc.", "medapp.evaluation.")
# Kept, but reduced to an id-free form.
URL_ATTRIBUTES = frozenset({"http.url", "url.full"})
PATH_ATTRIBUTES = frozenset({"http.target", "url.path"})
_STRING_LIMIT = 200


def _clean_value(key: str, value: Any) -> Any:
    if key in URL_ATTRIBUTES:
        return sanitize_url(value) if isinstance(value, str) else None
    if key in PATH_ATTRIBUTES:
        return sanitize_path(value) if isinstance(value, str) else None
    if key in ("db.operation", "db.operation.name") and isinstance(value, str):
        return sql_operation(value) or safe_text(value, 32).split(" ", 1)[0]
    if isinstance(value, bool | int | float):
        return value
    if isinstance(value, str):
        return safe_text(value, _STRING_LIMIT)
    if isinstance(value, Sequence) and all(isinstance(v, bool | int | float) for v in value):
        return tuple(value)
    return None


def clean_attributes(attributes: Mapping[str, Any] | None) -> dict[str, Any]:
    """The allowlisted, sanitised subset of `attributes`."""
    out: dict[str, Any] = {}
    for key, value in (attributes or {}).items():
        allowed = (
            key in ALLOWED_ATTRIBUTES
            or key in URL_ATTRIBUTES
            or key in PATH_ATTRIBUTES
            or key.startswith(ALLOWED_PREFIXES)
        )
        if not allowed:
            continue
        clean = _clean_value(key, value)
        if clean is not None:
            out[key] = clean
    return out


def _clean_name(name: str) -> str:
    if "/" in name:
        method, sep, rest = name.partition(" ")
        name = (
            f"{method} {sanitize_path(rest)}"
            if sep and rest.startswith("/")
            else sanitize_path(name)
        )
    return safe_text(name, 128)


def sanitize_span(span: ReadableSpan) -> ReadableSpan:
    """A copy of `span` holding only allowlisted, sanitised data."""
    events = [
        Event(
            name=safe_text(e.name, 64),
            attributes=clean_attributes(e.attributes),
            timestamp=e.timestamp,
        )
        for e in span.events
    ]
    links = [Link(link.context, clean_attributes(link.attributes)) for link in span.links]
    return ReadableSpan(
        name=_clean_name(span.name),
        context=span.context,
        parent=span.parent,
        resource=span.resource,
        attributes=clean_attributes(span.attributes),
        events=events,
        links=links,
        kind=span.kind,
        status=Status(span.status.status_code),
        start_time=span.start_time,
        end_time=span.end_time,
        instrumentation_scope=span.instrumentation_scope,
    )


class SanitizingSpanExporter(SpanExporter):
    """Wraps an exporter; every span is rebuilt by `sanitize_span` first."""

    def __init__(self, exporter: SpanExporter) -> None:
        self._exporter = exporter

    def export(self, spans: Sequence[ReadableSpan]) -> SpanExportResult:
        clean: list[ReadableSpan] = []
        for span in spans:
            try:
                clean.append(sanitize_span(span))
            except Exception:
                logger.warning("otel.sanitize_failed: span dropped")
        if not clean:
            return SpanExportResult.SUCCESS
        try:
            return self._exporter.export(clean)
        except Exception as exc:
            logger.warning("otel.export_failed error=%s", type(exc).__name__)
            return SpanExportResult.FAILURE

    def shutdown(self) -> None:
        try:
            self._exporter.shutdown()
        except Exception:  # pragma: no cover - exporter shutdown best effort
            logger.warning("otel.exporter_shutdown_failed")

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        try:
            return self._exporter.force_flush(timeout_millis)
        except Exception:  # pragma: no cover - exporter flush best effort
            return False


__all__ = [
    "ALLOWED_ATTRIBUTES",
    "SanitizingSpanExporter",
    "clean_attributes",
    "sanitize_span",
]
