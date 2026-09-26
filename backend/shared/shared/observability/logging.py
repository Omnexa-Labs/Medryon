"""structlog configuration plus the PHI-redaction processor (audit R-20).

`configure_logging` is what every service calls from its lifespan. It now
runs `redact_phi_processor` on every event before rendering, so a log line
that accidentally interpolates a patient's phone number, email, Ghana Card
or NHIS number — or a token / OTP under a recognisable key — is scrubbed
before it reaches stdout and the log pipeline. Redaction is defence in
depth, not a licence to log PHI: the processor catches the recognisable
shapes, not free-text names or diagnoses.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Mapping
from typing import Any

import structlog

REDACTED = "[REDACTED]"

# Keys whose *values* are secrets regardless of shape. Matched as a
# case-insensitive substring of the key (`access_token`, `X-Authorization`,
# `otp_code`, `client_secret`, `password_hash`, `api_key`).
SENSITIVE_KEY_RE = re.compile(r"password|passwd|token|secret|authorization|otp|api[_-]?key", re.I)
# `code` is sensitive when it names a credential (`code`, `invite_code`,
# `reset_code`) but not when it names a classification. The allowlist is
# the set of `*_code` keys that are routinely and legitimately logged.
_CODE_KEY_RE = re.compile(r"(?:^|[_.-])code$", re.I)
_NON_SECRET_CODE_KEYS = frozenset(
    {
        "status_code",
        "error_code",
        "exit_code",
        "http_code",
        "reason_code",
        "response_code",
        "return_code",
        "country_code",
        "currency_code",
        "language_code",
        "postal_code",
        "zip_code",
        "dial_code",
    }
)

# Patterns applied to every string value, in this order. Phone runs before
# the NHIS digit-run rule so a number is labelled by its most specific type.
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# Ghana Card: GHA-XXXXXXXXX-X (nine digits, check digit).
_GHANA_CARD_RE = re.compile(r"\bGHA-?\d{9}-?\d\b", re.I)
# Ghana mobile numbers: +233 XX XXX XXXX / 233XXXXXXXXX / 0XX XXX XXXX, with
# optional spaces or dashes between groups; and generic E.164 (+ then 8-15
# digits). Bounded so we do not eat neighbouring digits from an id.
_PHONE_RE = re.compile(
    r"(?<![\w.])(?:\+?233[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{4}|0\d{2}[\s-]?\d{3}[\s-]?\d{4}|\+\d{8,15})(?![\w])"
)
# NHIS membership numbers are 8-digit (older cards 10). Any bare run of 8+
# digits not embedded in a word is treated as one. Timestamps, UUIDs and
# hex ids are not affected: they contain non-digit characters within any
# 8-char window or are bounded by alphanumerics.
_NHIS_RE = re.compile(r"(?<![\w.])\d{8,}(?![\w.])")

_STRING_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    (_EMAIL_RE, "[REDACTED:email]"),
    (_GHANA_CARD_RE, "[REDACTED:ghana_card]"),
    (_PHONE_RE, "[REDACTED:phone]"),
    (_NHIS_RE, "[REDACTED:nhis]"),
)

# Keys structlog itself owns; never rewrite them (they are not PHI and the
# renderer depends on their shape).
_PASSTHROUGH_KEYS = frozenset({"timestamp", "level", "logger", "logger_name", "request_id"})

_MAX_DEPTH = 8


def redact_text(value: str) -> str:
    """Apply every string rule to `value`."""
    for pattern, replacement in _STRING_RULES:
        value = pattern.sub(replacement, value)
    return value


def is_sensitive_key(key: Any) -> bool:
    if not isinstance(key, str):
        return False
    if SENSITIVE_KEY_RE.search(key) is not None:
        return True
    return _CODE_KEY_RE.search(key) is not None and key.lower() not in _NON_SECRET_CODE_KEYS


def redact_value(value: Any, *, key: Any = None, depth: int = 0) -> Any:
    """Recursively redact one value.

    - A sensitive key's value is replaced wholesale (any type).
    - Strings are pattern-scrubbed.
    - Mappings / lists / tuples / sets are walked (to `_MAX_DEPTH`).
    - Everything else (ints, UUIDs, datetimes, exceptions) passes through.
    """
    if is_sensitive_key(key):
        return REDACTED
    if isinstance(value, str):
        return redact_text(value)
    if depth >= _MAX_DEPTH:
        return value
    if isinstance(value, Mapping):
        return {k: redact_value(v, key=k, depth=depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_value(v, depth=depth + 1) for v in value]
    if isinstance(value, tuple):
        return tuple(redact_value(v, depth=depth + 1) for v in value)
    if isinstance(value, set | frozenset):
        return type(value)(redact_value(v, depth=depth + 1) for v in value)
    return value


def redact_phi_processor(
    logger: Any, method_name: str, event_dict: structlog.typing.EventDict
) -> structlog.typing.EventDict:
    """structlog processor: scrub PHI and secrets from every event key.

    Place it before the renderer (and after `merge_contextvars`, so bound
    context is scrubbed too). Note `event_dict` is mutated in place, which
    is what structlog expects of processors.
    """
    for key in list(event_dict):
        if key in _PASSTHROUGH_KEYS:
            continue
        event_dict[key] = redact_value(event_dict[key], key=key)
    return event_dict


def configure_logging(level: str = "INFO") -> None:
    logging.basicConfig(level=level, format="%(message)s")
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            redact_phi_processor,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(getattr(logging, level)),
        cache_logger_on_first_use=True,
    )


def get_logger(name: str | None = None) -> structlog.stdlib.BoundLogger:
    return structlog.get_logger(name)


__all__ = [
    "REDACTED",
    "SENSITIVE_KEY_RE",
    "configure_logging",
    "get_logger",
    "is_sensitive_key",
    "redact_phi_processor",
    "redact_text",
    "redact_value",
]
