"""OpenTelemetry tracing for every backend process (self-hosted collector).

Two entry points:

  `instrument_app(app, service_name=…, otlp_endpoint=…)` — called from every
  service's (and medapp_ai's) `create_app()`. Initialises the process (below)
  and adds FastAPI server spans to that app, once per app.

  `init_process_telemetry(service_name, …)` — what worker entrypoints
  (`python -m app.workers.*`, `app.worker`) call at start. Sentry
  (`init_error_tracking`), the TracerProvider, the propagator and the global
  httpx instrumentation are installed ONCE per process, so a worker loop
  running inside the app process, or `create_app()` running once per test,
  never stacks providers ("Overriding of current TracerProvider") or
  double-instruments httpx.

Export: spans go to the OTLP gRPC endpoint from the service's own
`<PREFIX>_OTLP_ENDPOINT` setting, else `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`,
else `OTEL_EXPORTER_OTLP_ENDPOINT` (what compose and Helm set — e.g.
`http://otel-collector.observability.svc.cluster.local:4317`). With none, a
provider is still installed so trace context propagates, but nothing is
exported. `OTEL_SDK_DISABLED=true` turns all of it off (Sentry is separate).
Every exported span passes `SanitizingSpanExporter` (allowlisted attributes,
no URLs with ids or queries, no exception messages) inside a bounded
`BatchSpanProcessor`; a slow or dead collector drops spans on the exporter
thread and never raises into a request.

Sampling: `ParentBased(TraceIdRatioBased(OTEL_TRACES_SAMPLER_ARG))`, ratio
default 0.1, clamped to [0, 1]. Internal services follow their caller's
decision so a trace is sampled end to end or not at all.

Edge policy: with `trust_remote_parent=False` (api_gateway passes it; any
other internet-facing process sets `MEDAPP_OTEL_TRUST_REMOTE_PARENT=false`)
inbound `traceparent` headers are IGNORED and every request starts a fresh
trace sampled on a trace id we generated. Merely ignoring the sampled flag
would not be enough: `TraceIdRatioBased` decides on the trace id's low bits,
so a client choosing its own trace id could still force 100% sampling.
Outbound injection is unaffected. The `X-Request-Id` header remains the
join key between a client's logs and ours.

Propagation is W3C `traceparent`/`tracestate` only. Baggage is never
propagated: it is free-form key/values that would carry whatever a caller
put in it, PHI included. RabbitMQ propagation is explicit in
`shared.events.bus` (headers on publish, extracted on consume).
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass

from fastapi import FastAPI
from opentelemetry import propagate, trace
from opentelemetry.context import Context
from opentelemetry.propagators.textmap import (
    CarrierT,
    Getter,
    Setter,
    TextMapPropagator,
    default_getter,
    default_setter,
)
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, SpanExporter
from opentelemetry.sdk.trace.sampling import ParentBased, Sampler, TraceIdRatioBased
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator

from .error_tracking import init_error_tracking
from .span_export import SanitizingSpanExporter

try:
    from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
except ImportError:  # pragma: no cover - optional dependency in local test envs
    OTLPSpanExporter = None
try:
    from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
except ImportError:  # pragma: no cover - optional dependency in local test envs
    FastAPIInstrumentor = None
try:
    from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
except ImportError:  # pragma: no cover - optional dependency in local test envs
    HTTPXClientInstrumentor = None

logger = logging.getLogger(__name__)

DEFAULT_SAMPLE_RATIO = 0.1
TRUST_REMOTE_PARENT_ENV = "MEDAPP_OTEL_TRUST_REMOTE_PARENT"
# Bounded export: at most 2048 spans buffered (then dropped, counted by the
# SDK), batches of 512 every 5 s, and an export never blocks longer than 5 s.
MAX_QUEUE_SIZE = 2048
MAX_EXPORT_BATCH_SIZE = 512
SCHEDULE_DELAY_MILLIS = 5000
EXPORT_TIMEOUT_MILLIS = 5000
# Probes and scrapes would dominate every trace store; they are not traced.
EXCLUDED_URLS = r"/healthz$,/readyz$,/metrics$"

_TRUE = frozenset({"1", "true", "yes", "on"})
_FALSE = frozenset({"0", "false", "no", "off"})


@dataclass
class _ProcessTelemetry:
    initialised: bool = False
    provider: TracerProvider | None = None


_STATE = _ProcessTelemetry()


# ── configuration ───────────────────────────────────────────────────────────


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name, "").strip().lower()
    if raw in _TRUE:
        return True
    if raw in _FALSE:
        return False
    return default


def otel_disabled() -> bool:
    return _env_bool("OTEL_SDK_DISABLED", False)


def resolve_otlp_endpoint(explicit: str | None = None) -> str | None:
    """Service setting, else the standard OTEL_* env vars, else None."""
    for value in (
        explicit,
        os.environ.get("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"),
        os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT"),
    ):
        if value and value.strip():
            return value.strip()
    return None


def sample_ratio() -> float:
    """`OTEL_TRACES_SAMPLER_ARG`, default 0.1, clamped to [0, 1]."""
    try:
        ratio = float(os.environ.get("OTEL_TRACES_SAMPLER_ARG", DEFAULT_SAMPLE_RATIO))
    except ValueError:
        return DEFAULT_SAMPLE_RATIO
    if ratio != ratio:  # NaN
        return DEFAULT_SAMPLE_RATIO
    return min(max(ratio, 0.0), 1.0)


def trust_remote_parent_default() -> bool:
    return _env_bool(TRUST_REMOTE_PARENT_ENV, True)


def build_sampler(ratio: float | None = None, *, trust_remote_parent: bool = True) -> Sampler:
    """Parent-based ratio sampler. Untrusted: remote parents never decide."""
    root = TraceIdRatioBased(sample_ratio() if ratio is None else min(max(ratio, 0.0), 1.0))
    if trust_remote_parent:
        return ParentBased(root)
    return ParentBased(root, remote_parent_sampled=root, remote_parent_not_sampled=root)


class InjectOnlyPropagator(TextMapPropagator):
    """Injects like its delegate; extracts nothing (edge processes)."""

    def __init__(self, delegate: TextMapPropagator) -> None:
        self._delegate = delegate

    def extract(
        self,
        carrier: CarrierT,
        context: Context | None = None,
        getter: Getter[CarrierT] = default_getter,
    ) -> Context:
        return context if context is not None else Context()

    def inject(
        self,
        carrier: CarrierT,
        context: Context | None = None,
        setter: Setter[CarrierT] = default_setter,
    ) -> None:
        self._delegate.inject(carrier, context=context, setter=setter)

    @property
    def fields(self) -> set[str]:
        return self._delegate.fields


def build_propagator(*, trust_remote_parent: bool = True) -> TextMapPropagator:
    tracecontext = TraceContextTextMapPropagator()
    return tracecontext if trust_remote_parent else InjectOnlyPropagator(tracecontext)


def build_span_processor(exporter: SpanExporter) -> BatchSpanProcessor:
    """Bounded batch processor around the sanitising wrapper."""
    return BatchSpanProcessor(
        SanitizingSpanExporter(exporter),
        max_queue_size=MAX_QUEUE_SIZE,
        schedule_delay_millis=SCHEDULE_DELAY_MILLIS,
        max_export_batch_size=MAX_EXPORT_BATCH_SIZE,
        export_timeout_millis=EXPORT_TIMEOUT_MILLIS,
    )


def build_tracer_provider(
    service_name: str,
    *,
    endpoint: str | None = None,
    exporter: SpanExporter | None = None,
    ratio: float | None = None,
    trust_remote_parent: bool = True,
    worker: str | None = None,
) -> TracerProvider:
    attributes = {"service.name": service_name}
    if worker:
        attributes["medapp.worker"] = worker
    provider = TracerProvider(
        resource=Resource.create(attributes),
        sampler=build_sampler(ratio, trust_remote_parent=trust_remote_parent),
    )
    if exporter is None and endpoint and OTLPSpanExporter is not None:
        exporter = OTLPSpanExporter(endpoint=endpoint, timeout=EXPORT_TIMEOUT_MILLIS / 1000)
    if exporter is not None:
        provider.add_span_processor(build_span_processor(exporter))
    return provider


# ── process initialisation ──────────────────────────────────────────────────


def _instrument_httpx(provider: TracerProvider) -> None:
    """Client spans + `traceparent` on every httpx request (all the direct
    `httpx.AsyncClient` call sites and `ServiceClient`). No request or
    response hooks: bodies and headers are never read."""
    if HTTPXClientInstrumentor is None:
        return
    instrumentor = HTTPXClientInstrumentor()
    if not instrumentor.is_instrumented_by_opentelemetry:
        instrumentor.instrument(tracer_provider=provider)


def init_process_telemetry(
    service_name: str,
    *,
    otlp_endpoint: str | None = None,
    worker: str | None = None,
    trust_remote_parent: bool | None = None,
    span_exporter: SpanExporter | None = None,
) -> TracerProvider | None:
    """Sentry + tracing for this process; idempotent. Returns the provider.

    `worker` names a non-HTTP entrypoint (Sentry tag + resource attribute).
    `span_exporter` replaces the OTLP exporter (tests and tools). Never
    raises: a telemetry failure is logged and the process runs untraced.
    """
    init_error_tracking(service_name, worker=worker)
    if _STATE.initialised:
        return _STATE.provider
    _STATE.initialised = True
    if otel_disabled():
        logger.info("otel.disabled service=%s", service_name)
        return None
    trust = trust_remote_parent_default() if trust_remote_parent is None else trust_remote_parent
    try:
        current = trace.get_tracer_provider()
        if isinstance(current, TracerProvider):
            # Someone (a tool, a test) already installed an SDK provider:
            # reuse it rather than trigger the override warning.
            provider = current
        else:
            provider = build_tracer_provider(
                service_name,
                endpoint=resolve_otlp_endpoint(otlp_endpoint),
                exporter=span_exporter,
                trust_remote_parent=trust,
                worker=worker,
            )
            trace.set_tracer_provider(provider)
        propagate.set_global_textmap(build_propagator(trust_remote_parent=trust))
        _instrument_httpx(provider)
    except Exception as exc:
        logger.warning("otel.init_failed service=%s error=%s", service_name, type(exc).__name__)
        return None
    _STATE.provider = provider
    return provider


def instrument_app(
    app: FastAPI,
    *,
    service_name: str,
    otlp_endpoint: str | None = None,
    trust_remote_parent: bool | None = None,
) -> None:
    """Process telemetry plus FastAPI server spans for `app` (once per app)."""
    provider = init_process_telemetry(
        service_name, otlp_endpoint=otlp_endpoint, trust_remote_parent=trust_remote_parent
    )
    if provider is None or FastAPIInstrumentor is None:
        return
    if getattr(app, "_is_instrumented_by_opentelemetry", False):
        return
    try:
        FastAPIInstrumentor.instrument_app(
            app,
            tracer_provider=provider,
            excluded_urls=EXCLUDED_URLS,
            exclude_spans=["receive", "send"],
        )
    except Exception as exc:
        logger.warning(
            "otel.instrument_failed service=%s error=%s", service_name, type(exc).__name__
        )


__all__ = [
    "DEFAULT_SAMPLE_RATIO",
    "TRUST_REMOTE_PARENT_ENV",
    "InjectOnlyPropagator",
    "build_propagator",
    "build_sampler",
    "build_span_processor",
    "build_tracer_provider",
    "init_process_telemetry",
    "instrument_app",
    "otel_disabled",
    "resolve_otlp_endpoint",
    "sample_ratio",
]
