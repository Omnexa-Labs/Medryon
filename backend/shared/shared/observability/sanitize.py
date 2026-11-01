"""Value sanitisers shared by the Sentry scrubber and the span exporter.

Error and trace telemetry leave the cluster (self-hosted Sentry VM, the
OTLP collector / Tempo), so both pipelines are allowlist-only: a field is
sent only if it is known to be structural (a route template, a status, an
SQL verb, an id-free path). These helpers produce those structural values.

- `sanitize_path` rewrites every path segment that could identify a person
  or a record (UUIDs, digit runs, long tokens, anything with `@` or `%`)
  to `:id`. Free-text names in a path cannot be recognised and are why
  routes must keep identifiers in segments, never in words.
- `sanitize_url` keeps scheme, host and port (which upstream was called)
  and the sanitised path; userinfo, query and fragment are always dropped.
- `sql_operation` reduces a statement to its leading verb.
- `safe_text` is the last-resort scrub for the few free strings we keep
  (log templates, span names): PHI patterns redacted, length bounded.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

from .logging import redact_text

ID_PLACEHOLDER = ":id"
FILTERED = "[filtered]"

_UUID_RE = re.compile(r"^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$", re.I)
_DIGIT_RE = re.compile(r"\d")
_HEX_RE = re.compile(r"^[0-9a-f]{12,}$", re.I)
# Route templates (`{patient_id}`) and the placeholder itself are structural.
_TEMPLATE_RE = re.compile(r"^\{[A-Za-z_][A-Za-z0-9_:]*\}$")
_HOST_RE = re.compile(r"^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$")

# Segments at least this long are opaque tokens (signed URLs, JWTs, codes).
_LONG_SEGMENT = 24
# A segment with this many digits carries a number (phone, NHIS, Ghana Card,
# MRN) even when it is mixed with letters or dashes.
_MAX_SEGMENT_DIGITS = 3

_SQL_VERBS = frozenset(
    {
        "SELECT",
        "INSERT",
        "UPDATE",
        "DELETE",
        "WITH",
        "BEGIN",
        "COMMIT",
        "ROLLBACK",
        "SAVEPOINT",
        "RELEASE",
        "CREATE",
        "ALTER",
        "DROP",
        "TRUNCATE",
        "SET",
        "SHOW",
        "EXPLAIN",
        "COPY",
        "LOCK",
        "LISTEN",
        "NOTIFY",
        "VACUUM",
        "ANALYZE",
        "PRAGMA",
    }
)


def _is_identifier(segment: str) -> bool:
    if not segment or segment == ID_PLACEHOLDER or _TEMPLATE_RE.match(segment):
        return False
    if "@" in segment or "%" in segment or len(segment) >= _LONG_SEGMENT:
        return True
    if _UUID_RE.match(segment) or _HEX_RE.match(segment):
        return True
    return len(_DIGIT_RE.findall(segment)) > _MAX_SEGMENT_DIGITS or segment.isdigit()


def sanitize_path(path: str | None) -> str:
    """`/v1/patients/<uuid>/notes?x=1` -> `/v1/patients/:id/notes`."""
    if not path:
        return "/"
    path = path.split("?", 1)[0].split("#", 1)[0]
    segments = [ID_PLACEHOLDER if _is_identifier(s) else s for s in path.split("/")]
    return "/".join(segments) or "/"


def sanitize_url(url: str | None, *, keep_host: bool = True) -> str:
    """Scheme + host + sanitised path; no userinfo, query or fragment."""
    if not url:
        return "/"
    try:
        parts = urlsplit(url)
    except ValueError:
        return "/"
    path = sanitize_path(parts.path)
    if not keep_host or not parts.scheme or not parts.netloc:
        return path
    host = parts.netloc.rsplit("@", 1)[-1]
    if not _HOST_RE.match(host):
        return path
    return f"{parts.scheme}://{host}{path}"


def sql_operation(statement: Any) -> str | None:
    """Leading SQL verb (`SELECT`), or None when it is not a known verb."""
    if not isinstance(statement, str):
        return None
    head = statement.lstrip(" \t\r\n(").split(None, 1)
    if not head:
        return None
    verb = head[0].upper().rstrip(";")
    return verb if verb in _SQL_VERBS else None


def safe_text(value: Any, limit: int = 200) -> str:
    """PHI-pattern redaction plus a hard length bound."""
    text = redact_text(str(value))
    return text if len(text) <= limit else text[: limit - 1] + "…"


def safe_scalar(value: Any, limit: int = 200) -> str | int | float | bool | None:
    """Scalars pass (strings scrubbed and bounded); anything else is dropped."""
    if isinstance(value, bool | int | float):
        return value
    if isinstance(value, str):
        return safe_text(value, limit)
    return None


__all__ = [
    "FILTERED",
    "ID_PLACEHOLDER",
    "safe_scalar",
    "safe_text",
    "sanitize_path",
    "sanitize_url",
    "sql_operation",
]
