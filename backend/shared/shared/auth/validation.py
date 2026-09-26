"""Startup validation for JWT secrets.

Audit finding #2: every backend service ships a `change-me` JWT secret as
its default. If any service forgets to override it, it accepts forged
tokens for every other service that shares the same default. This module
provides a single place to refuse unsafe defaults — same shape as the
agent-side helper in `agents/shared/auth.py`.

Usage:

    from shared.auth import validate_jwt_secret
    validate_jwt_secret(settings.jwt_secret, service_name=settings.service_name)

Place the call inside `create_app()` (or equivalent) so it runs once at
boot. In production (`ENV=production`) a weak default refuses to start.
Outside production it logs a loud warning — tests and local dev keep
running, but the operator knows the secret is dangerous.
"""

from __future__ import annotations

import logging
import os

_module_logger = logging.getLogger(__name__)


# Defaults that have shipped across the codebase. Refuse them at startup
# in production. Add new ones here as audits find them.
WEAK_JWT_SECRETS: frozenset[str] = frozenset(
    {
        "",
        "change-me",
        "change-me-change-me-change-me-change-me",
        "change-me-please-use-a-real-32-byte-secret",
        "change-me-in-production",
        "dev-secret-key-not-for-production",
        "dev-secret",
        "test-secret",
    }
)


# Environments where a weak secret is a refusal, not a warning.
PRODUCTION_ENVS: frozenset[str] = frozenset({"production", "prod"})

# HS256 keys shorter than this are brute-forceable offline; RFC 7518 §3.2
# requires at least the hash length (256 bits = 32 bytes).
MIN_JWT_SECRET_LENGTH = 32


def check_jwt_secret_at_boot(
    secret: str,
    *,
    env: str,
    service: str,
    logger: logging.Logger | None = None,
) -> None:
    """Boot-time JWT secret check every service should call from `create_app()`.

    Unlike `validate_jwt_secret`, the environment is a parameter (pass
    `settings.env`) so the rule is testable and not tied to one env var, and
    a secret shorter than 32 bytes counts as weak — `.env.example` shipped a
    39-char `change-me…` that cleared the old list-only check (audit §3.3).

    In production (`env in {"production", "prod"}`, case-insensitive) an
    empty, known-default or short secret raises `RuntimeError` and the
    process does not start. Everywhere else it logs a WARNING and returns so
    tests and local dev keep running.
    """
    log = logger if logger is not None else _module_logger
    problems: list[str] = []
    if not secret:
        problems.append("empty")
    else:
        if secret in WEAK_JWT_SECRETS:
            problems.append("known-default")
        if len(secret) < MIN_JWT_SECRET_LENGTH:
            problems.append(f"shorter than {MIN_JWT_SECRET_LENGTH} bytes")
    if not problems:
        return
    reason = ", ".join(problems)
    if env.strip().lower() in PRODUCTION_ENVS:
        raise RuntimeError(
            f"{service}: refusing to start in production with a jwt_secret that is "
            f"{reason}. Set the service's *_JWT_SECRET env var to a real value."
        )
    log.warning(
        "auth.weak_secret service=%s env=%s jwt_secret is %s — fine for tests, dangerous in production",
        service,
        env or "unset",
        reason,
    )


def validate_jwt_secret(jwt_secret: str, *, service_name: str) -> None:
    """Refuse to start with an unsafe JWT secret in production.

    Outside production we log a warning only — tests need fixed secrets
    and developers need fast iteration. Production failures are loud
    because that's the only place a forged-token attack actually matters.
    """
    env = os.getenv("ENV", "").lower()
    if env == "production" and jwt_secret in WEAK_JWT_SECRETS:
        raise RuntimeError(
            f"{service_name}: refusing to start in production with an empty "
            "or known-weak jwt_secret. Set the service's *_JWT_SECRET env "
            "var to a real value."
        )
    if not jwt_secret:
        _module_logger.warning(
            "auth.unconfigured service=%s jwt_secret_empty — auth will reject all requests",
            service_name,
        )
    elif jwt_secret in WEAK_JWT_SECRETS:
        _module_logger.warning(
            "auth.weak_secret service=%s — known-default jwt_secret; fine for tests, dangerous in production",
            service_name,
        )


__all__ = [
    "MIN_JWT_SECRET_LENGTH",
    "PRODUCTION_ENVS",
    "WEAK_JWT_SECRETS",
    "check_jwt_secret_at_boot",
    "validate_jwt_secret",
]
