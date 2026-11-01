"""Sentry error tracking for every backend process (self-hosted Sentry).

`init_error_tracking(service_name)` is called from `init_process_telemetry`,
which `instrument_app` (every service and medapp_ai) and every worker
entrypoint call, so no service wires Sentry itself.

Collection: `data_collection` is switched off category by category (no
user info, cookies, headers, bodies, query params, GenAI inputs/outputs,
DB query data, frame variables or source lines); on an SDK predating it,
`send_default_pii=False`.

Gating: Sentry starts only when `SENTRY_DSN` is set — a DSN for our own
Sentry VM (`https://<key>@sentry.<env>.medapp…/<project>`); nothing here
assumes the SaaS. Without it (tests, local dev) this is a no-op, and it is
also a no-op when `sentry-sdk` is not installed. A bad DSN or an SDK error
at init logs a warning and the service carries on without Sentry.

PHI: the scrubber is an ALLOWLIST, not a denylist. `scrub_event` rebuilds
every event (errors via `before_send`, transactions via
`before_send_transaction`) from the fields known to be structural:

  exception   type, module, mechanism, frames (file/module/function/line,
              no locals, no source lines). `value` — the exception message,
              free text that may quote a patient — is replaced with
              `[filtered]`; Sentry groups on type + stack, so grouping holds.
  message     the top-level `message` (`capture_message(text)`) is ALWAYS
              `[filtered]`: it is runtime free text.
  logentry    kept only when it is a code-literal %-style template, i.e.
              the event carries non-empty `params`
              (`logger.error("lab sync failed for %s", ref)`): then the
              template is kept (PHI-pattern redacted, bounded) and the
              params and `formatted` are dropped. A logentry without params
              (`logger.error(f"... {name}")`, `logger.error(text)`) is a
              pre-formatted string and becomes `[filtered]`.
              A filtered message event without an exception is given the
              fingerprint `[logger or "message", level]` so it still groups.
  request     method and the path with id-like segments as `:id`; no
              query, headers, cookies, body or env.
  transaction the route template (`transaction_style="url"`).
  spans       op/status/ids/timestamps/origin; description only for http
              (method + sanitised URL) and db (the SQL verb) spans; `data`
              only from a short allowlist.
  breadcrumbs type/category/level/timestamp and method/status/sanitised url;
              messages are always dropped (log messages are free text).
  tags/contexts allowlisted; `user` and `extra` are dropped entirely.

Anything the scrubber does not understand is dropped, and an exception
inside the scrubber drops the whole event — it never raises into the SDK
and never falls back to sending the unscrubbed event.

Everything else on an event — `user`, `extra`, `fingerprint` set by code,
`threads`, `modules`, `debug_meta`, `measurements`, `_meta` and any key not
named above — is dropped by construction. Envelope items other than events
and transactions are switched off: no Sentry logs (`enable_logs`), metrics,
release-health sessions, client reports or profiles.

Volume is bounded: traces at `SENTRY_TRACES_SAMPLE_RATE` (default 0,
clamped to [0, 0.2], parent decisions ignored so a client cannot force
sampling), 30 breadcrumbs, a 2 s shutdown flush, a bounded transport queue
and no profiling. Integrations are explicit (`auto_enabling_integrations`
off), so LangChain/OpenAI/Anthropic integrations — which can capture
prompts — are never installed, and no Sentry trace headers are attached to
outbound requests (`trace_propagation_targets=[]`).
"""

from __future__ import annotations

import copy
import inspect
import logging
import os
from collections.abc import Callable, Mapping
from typing import Any

from .sanitize import (
    FILTERED,
    safe_scalar,
    safe_text,
    sanitize_path,
    sanitize_url,
    sql_operation,
)

try:
    import sentry_sdk
    from sentry_sdk.integrations.fastapi import FastApiIntegration
    from sentry_sdk.integrations.httpx import HttpxIntegration
    from sentry_sdk.integrations.logging import LoggingIntegration, ignore_logger
    from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration
    from sentry_sdk.integrations.starlette import StarletteIntegration
except ImportError:  # pragma: no cover - optional dependency in local test envs
    sentry_sdk = None

logger = logging.getLogger(__name__)

_initialised = False

MAX_TRACES_SAMPLE_RATE = 0.2
MAX_BREADCRUMBS = 30
SHUTDOWN_TIMEOUT_SECONDS = 2
TRANSPORT_QUEUE_SIZE = 100
_MESSAGE_LIMIT = 256
_TAG_LIMIT = 200

# Packages whose frames are "ours" in the Sentry UI.
_IN_APP = ["app", "shared", "medapp_ai"]
# fnmatch patterns for loggers never recorded as Sentry events/breadcrumbs.
TELEMETRY_LOGGERS = ("opentelemetry.*", "grpc", "grpc.*")

_EVENT_SCALARS = frozenset(
    {
        "event_id",
        "timestamp",
        "start_timestamp",
        "level",
        "platform",
        "logger",
        "server_name",
        "release",
        "environment",
        "dist",
        "type",
    }
)
_FRAME_KEYS = ("filename", "module", "function", "lineno", "colno", "in_app")
_MECHANISM_KEYS = (
    "type",
    "handled",
    "synthetic",
    "exception_id",
    "parent_id",
    "is_exception_group",
    "source",
)
_TAG_KEYS = frozenset(
    {
        "service",
        "environment",
        "release",
        "http.method",
        "http.status_code",
        "route",
        "transaction",
        "source",
        "worker",
        "level",
    }
)
_CONTEXT_KEYS: Mapping[str, tuple[str, ...]] = {
    "runtime": ("name", "version"),
    "os": ("name", "version"),
    "trace": ("trace_id", "span_id", "parent_span_id", "op", "status", "origin"),
    "response": ("status_code",),
}
_SPAN_KEYS = (
    "trace_id",
    "span_id",
    "parent_span_id",
    "same_process_as_parent",
    "op",
    "status",
    "start_timestamp",
    "timestamp",
    "origin",
)
_SPAN_DATA_KEYS = frozenset(
    {
        "http.method",
        "http.request.method",
        "http.status_code",
        "http.response.status_code",
        "db.system",
        "db.operation",
        "messaging.system",
        "server.address",
    }
)
_BREADCRUMB_KEYS = ("type", "category", "level", "timestamp")
_BREADCRUMB_DATA_KEYS = frozenset(
    {"method", "status_code", "http.method", "http.status_code", "http.response.status_code"}
)
# Every data-collection category off (sentry-sdk >= 2.4x `data_collection`;
# replaces the deprecated `send_default_pii`). Belt and braces: the scrubber
# rebuilds every event from its allowlist whatever the SDK collected.
DATA_COLLECTION_OFF: Mapping[str, Any] = {
    "user_info": False,
    "cookies": {"mode": "off"},
    "http_headers": {"request": {"mode": "off"}},
    "http_bodies": [],
    "url_query_params": {"mode": "off"},
    "graphql": {"document": False, "variables": False},
    "gen_ai": {"inputs": False, "outputs": False},
    "database_query_data": False,
    "queues": False,
    "stack_frame_variables": False,
    "frame_context_lines": 0,
}


def _clamped_rate(name: str, default: float, upper: float) -> float:
    try:
        value = float(os.environ.get(name, default))
    except ValueError:
        return default
    if value != value:  # NaN
        return default
    return min(max(value, 0.0), upper)


# ── allowlist filters ───────────────────────────────────────────────────────


def _pick(source: Any, keys: tuple[str, ...]) -> dict[str, Any]:
    if not isinstance(source, Mapping):
        return {}
    return {key: source[key] for key in keys if key in source and source[key] is not None}


def _scalar_map(source: Any, allowed: frozenset[str], *, limit: int = _TAG_LIMIT) -> dict[str, Any]:
    out: dict[str, Any] = {}
    if isinstance(source, Mapping):
        items = source.items()
    elif isinstance(source, list | tuple):  # Sentry also accepts [[k, v], …]
        items = (pair for pair in source if isinstance(pair, list | tuple) and len(pair) == 2)
    else:
        return out
    for key, value in items:
        if key not in allowed:
            continue
        if key in ("route", "transaction"):
            value = sanitize_path(value) if isinstance(value, str) else None
        clean = safe_scalar(value, limit)
        if clean is not None:
            out[key] = clean
    return out


def _app_relative(abs_path: Any) -> str | None:
    if not isinstance(abs_path, str):
        return None
    root = os.getcwd().rstrip("/") + "/"
    if root != "/" and abs_path.startswith(root):
        return abs_path[len(root) :]
    return None


def _frame(frame: Any) -> dict[str, Any] | None:
    if not isinstance(frame, Mapping):
        return None
    out = _pick(frame, _FRAME_KEYS)
    relative = _app_relative(frame.get("abs_path"))
    if relative is not None:
        out["abs_path"] = relative
    return out


def _stacktrace(stacktrace: Any) -> dict[str, Any] | None:
    if not isinstance(stacktrace, Mapping):
        return None
    frames = [f for f in (_frame(x) for x in stacktrace.get("frames") or []) if f]
    return {"frames": frames} if frames else None


def _exception(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, Mapping):
        return None
    out: dict[str, Any] = {}
    if isinstance(value.get("type"), str):
        out["type"] = safe_text(value["type"], 128)
    if isinstance(value.get("module"), str):
        out["module"] = safe_text(value["module"], 128)
    if value.get("value"):
        out["value"] = FILTERED
    mechanism = _pick(value.get("mechanism"), _MECHANISM_KEYS)
    if mechanism:
        out["mechanism"] = mechanism
    stacktrace = _stacktrace(value.get("stacktrace"))
    if stacktrace:
        out["stacktrace"] = stacktrace
    return out or None


def _contexts(contexts: Any) -> dict[str, Any]:
    out: dict[str, Any] = {}
    if not isinstance(contexts, Mapping):
        return out
    for name, keys in _CONTEXT_KEYS.items():
        picked = {k: safe_scalar(v, 128) for k, v in _pick(contexts.get(name), keys).items()}
        picked = {k: v for k, v in picked.items() if v is not None}
        if picked:
            out[name] = picked
    return out


def _request(request: Any) -> dict[str, Any] | None:
    if not isinstance(request, Mapping):
        return None
    out: dict[str, Any] = {}
    method = request.get("method")
    if isinstance(method, str):
        out["method"] = safe_text(method.upper(), 16)
    url = request.get("url")
    if isinstance(url, str):
        out["url"] = sanitize_url(url, keep_host=False)
    return out or None


def _span_description(op: str, description: Any) -> str | None:
    if not isinstance(description, str):
        return None
    if op.startswith("http"):
        method, _, rest = description.partition(" ")
        if not rest:
            return sanitize_url(method)
        return f"{safe_text(method.upper(), 16)} {sanitize_url(rest)}"
    if op.startswith("db"):
        return sql_operation(description) or "db"
    return None


def _span(span: Any) -> dict[str, Any] | None:
    if not isinstance(span, Mapping):
        return None
    out = _pick(span, _SPAN_KEYS)
    op = out.get("op") if isinstance(out.get("op"), str) else ""
    if op:
        out["op"] = safe_text(op, 64)
    if "status" in out:
        out["status"] = safe_text(out["status"], 32)
    description = _span_description(op, span.get("description"))
    if description:
        out["description"] = description
    data = _scalar_map(span.get("data"), _SPAN_DATA_KEYS)
    if data:
        out["data"] = data
    tags = _scalar_map(span.get("tags"), _TAG_KEYS)
    if tags:
        out["tags"] = tags
    return out


def _breadcrumb_data(data: Any) -> dict[str, Any]:
    out = _scalar_map(data, _BREADCRUMB_DATA_KEYS)
    if isinstance(data, Mapping) and isinstance(data.get("url"), str):
        out["url"] = sanitize_url(data["url"])
    return out


def scrub_breadcrumb(crumb: Any, hint: Any = None) -> dict[str, Any] | None:
    """`before_breadcrumb`: keep structure, drop every free-text message."""
    try:
        if not isinstance(crumb, Mapping):
            return None
        out = _pick(crumb, _BREADCRUMB_KEYS)
        for key in ("type", "category", "level"):
            if key in out:
                out[key] = safe_text(out[key], 64)
        data = _breadcrumb_data(crumb.get("data"))
        if data:
            out["data"] = data
        return out
    except Exception:
        return None


def _breadcrumbs(value: Any) -> dict[str, Any] | None:
    crumbs = value.get("values") if isinstance(value, Mapping) else value
    if not isinstance(crumbs, list):
        return None
    cleaned = [c for c in (scrub_breadcrumb(x) for x in crumbs[-MAX_BREADCRUMBS:]) if c]
    return {"values": cleaned} if cleaned else None


def _logentry(value: Any) -> dict[str, Any] | None:
    """The %-style template when the log call had params, else `[filtered]`.

    `params` is what tells a code literal (`log.error("x %s", v)`) from a
    message built at runtime (`log.error(f"x {v}")`, `log.error(text)`): a
    pre-formatted string has none. The params themselves and `formatted`
    (template + params) are always dropped.
    """
    if not isinstance(value, Mapping) or not isinstance(value.get("message"), str):
        return None
    params = value.get("params")
    if isinstance(params, Mapping | list | tuple) and len(params) > 0:
        return {"message": safe_text(value["message"], _MESSAGE_LIMIT)}
    return {"message": FILTERED}


def _fingerprint(out: Mapping[str, Any]) -> list[str]:
    logger_name = out.get("logger")
    level = out.get("level")
    return [
        logger_name if isinstance(logger_name, str) and logger_name else "message",
        level if isinstance(level, str) and level else "error",
    ]


def _filter(event: Mapping[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {key: event[key] for key in _EVENT_SCALARS if event.get(key) is not None}
    for key in ("logger", "server_name", "release", "environment", "dist", "level", "platform"):
        if key in out:
            out[key] = safe_text(out[key], 128)

    sdk = _pick(event.get("sdk"), ("name", "version"))
    if sdk:
        out["sdk"] = sdk

    exception = event.get("exception")
    values = exception.get("values") if isinstance(exception, Mapping) else exception
    if isinstance(values, list):
        cleaned = [v for v in (_exception(x) for x in values) if v]
        if cleaned:
            out["exception"] = {"values": cleaned}

    message_filtered = False
    logentry = _logentry(event.get("logentry"))
    if logentry:
        out["logentry"] = logentry
        message_filtered = logentry["message"] == FILTERED
    if isinstance(event.get("message"), str):
        # `capture_message(text)`: runtime free text, never a template.
        out["message"] = FILTERED
        message_filtered = True
    if message_filtered and "exception" not in out:
        # Every filtered message reads "[filtered]"; group by where it was
        # logged instead (exceptions keep grouping on type + stack).
        out["fingerprint"] = _fingerprint(out)

    tags = _scalar_map(event.get("tags"), _TAG_KEYS)
    if tags:
        out["tags"] = tags
    contexts = _contexts(event.get("contexts"))
    if contexts:
        out["contexts"] = contexts
    request = _request(event.get("request"))
    if request:
        out["request"] = request
    breadcrumbs = _breadcrumbs(event.get("breadcrumbs"))
    if breadcrumbs:
        out["breadcrumbs"] = breadcrumbs

    if isinstance(event.get("transaction"), str):
        out["transaction"] = sanitize_path(event["transaction"])
    source = _pick(event.get("transaction_info"), ("source",)).get("source")
    if isinstance(source, str):
        out["transaction_info"] = {"source": safe_text(source, 32)}
    if isinstance(event.get("spans"), list):
        out["spans"] = [s for s in (_span(x) for x in event["spans"]) if s]
    return out


def scrub_event(event: dict[str, Any], hint: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """`before_send` / `before_send_transaction`: rebuild from the allowlist.

    Returns None (drop) if anything goes wrong — never the original event.
    """
    try:
        if not isinstance(event, Mapping):
            return None
        return _filter(event)
    except Exception:
        logger.warning("sentry.scrub_failed: event dropped", exc_info=False)
        return None


# ── init ────────────────────────────────────────────────────────────────────


def _fixed_sampler(rate: float) -> Callable[[dict[str, Any]], float]:
    """A `traces_sampler` that ignores `parent_sampled`: an inbound
    `sentry-trace` header from a client must not force sampling."""

    def sampler(context: dict[str, Any]) -> float:
        return rate

    return sampler


def _privacy_options() -> dict[str, Any]:
    """`data_collection` all off where the SDK has it, else `send_default_pii`."""
    try:
        from sentry_sdk.consts import ClientConstructor

        supported = "data_collection" in inspect.signature(ClientConstructor.__init__).parameters
    except Exception:  # pragma: no cover - defensive: fall back to the old switch
        supported = False
    if supported:
        return {"data_collection": copy.deepcopy(dict(DATA_COLLECTION_OFF))}
    return {"send_default_pii": False}  # pragma: no cover - sentry-sdk < data_collection


def sentry_options(service_name: str) -> dict[str, Any] | None:
    """The `sentry_sdk.init` keyword arguments, or None when Sentry is off."""
    dsn = os.environ.get("SENTRY_DSN", "").strip()
    if not dsn or sentry_sdk is None:
        return None
    rate = _clamped_rate("SENTRY_TRACES_SAMPLE_RATE", 0.0, MAX_TRACES_SAMPLE_RATE)
    return {
        "dsn": dsn,
        "environment": os.environ.get("SENTRY_ENVIRONMENT") or os.environ.get("ENV") or "dev",
        "release": os.environ.get("SENTRY_RELEASE") or None,
        "server_name": service_name,
        **_privacy_options(),
        "include_local_variables": False,
        "include_source_context": False,
        "attach_stacktrace": False,
        "max_request_body_size": "never",
        "max_breadcrumbs": MAX_BREADCRUMBS,
        "shutdown_timeout": SHUTDOWN_TIMEOUT_SECONDS,
        "transport_queue_size": TRANSPORT_QUEUE_SIZE,
        "send_client_reports": False,
        # Only error and transaction events leave the process, both through
        # `scrub_event`; no other envelope item type is produced.
        "enable_logs": False,
        "enable_metrics": False,
        "auto_session_tracking": False,
        "traces_sampler": _fixed_sampler(rate),
        "profiles_sample_rate": None,
        "trace_propagation_targets": [],
        "in_app_include": list(_IN_APP),
        "auto_enabling_integrations": False,
        "integrations": [
            StarletteIntegration(transaction_style="url"),
            FastApiIntegration(transaction_style="url"),
            HttpxIntegration(),
            SqlalchemyIntegration(),
            LoggingIntegration(level=logging.INFO, event_level=logging.ERROR),
        ],
        "before_send": scrub_event,
        "before_send_transaction": scrub_event,
        "before_breadcrumb": scrub_breadcrumb,
    }


def init_error_tracking(service_name: str, *, worker: str | None = None) -> bool:
    """Initialise Sentry once per process. Returns True when it is active."""
    global _initialised
    if _initialised:
        return True
    try:
        options = sentry_options(service_name)
        if options is None:
            return False
        sentry_sdk.init(**options)
        # Telemetry's own failures (a collector outage logs an export error
        # every batch) stay in stdout and the collector/Prometheus metrics;
        # turning each into a Sentry event would flood it during an outage.
        for name in TELEMETRY_LOGGERS:
            ignore_logger(name)
        sentry_sdk.set_tag("service", service_name)
        if worker:
            sentry_sdk.set_tag("worker", worker)
    except Exception as exc:
        # Never echo the DSN or the exception text (it can include the DSN).
        logger.warning("sentry.init_failed service=%s error=%s", service_name, type(exc).__name__)
        return False
    _initialised = True
    return True


__all__ = [
    "DATA_COLLECTION_OFF",
    "MAX_BREADCRUMBS",
    "MAX_TRACES_SAMPLE_RATE",
    "TELEMETRY_LOGGERS",
    "init_error_tracking",
    "scrub_breadcrumb",
    "scrub_event",
    "sentry_options",
]
