"""`GET /readyz` — dependency-aware readiness (audit R-20).

Every service's `/healthz` is dependency-free: it says the process is up,
not that it can serve. Kubernetes / Cloud Run readiness and the deploy
smoke test need the second answer. `add_readiness_route` registers a
`/readyz` that runs `SELECT 1` against the service database plus any extra
checks (broker, upstream, …), each under its own timeout, and reports:

  200 {"status": "ready",     "checks": {"database": "ok", "rabbitmq": "ok"}}
  503 {"status": "not_ready", "checks": {"database": "ok", "rabbitmq": "failed"}}

Exception text never reaches the response — a failing DB check would
otherwise leak the DSN host and user. It is logged at WARNING instead.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

logger = logging.getLogger(__name__)

ReadinessCheck = Callable[[], Awaitable[bool]]

DEFAULT_CHECK_TIMEOUT_SECONDS = 2.0
DATABASE_CHECK_NAME = "database"


def database_check(session_factory: async_sessionmaker[AsyncSession]) -> ReadinessCheck:
    """A check that opens a session and runs `SELECT 1`."""

    async def _check() -> bool:
        async with session_factory() as session:
            result = await session.execute(text("SELECT 1"))
            return result.scalar() == 1

    return _check


async def run_checks(
    checks: dict[str, ReadinessCheck], *, timeout_seconds: float = DEFAULT_CHECK_TIMEOUT_SECONDS
) -> dict[str, str]:
    """Run every check concurrently; map name → "ok" | "failed" | "timeout"."""

    async def _one(name: str, check: ReadinessCheck) -> tuple[str, str]:
        try:
            ok = await asyncio.wait_for(check(), timeout=timeout_seconds)
        except TimeoutError:
            logger.warning("readiness.check_timeout check=%s timeout=%ss", name, timeout_seconds)
            return name, "timeout"
        except Exception as exc:
            logger.warning("readiness.check_failed check=%s error=%s", name, type(exc).__name__)
            return name, "failed"
        return name, "ok" if ok else "failed"

    results = await asyncio.gather(*(_one(name, check) for name, check in checks.items()))
    return dict(results)


def add_readiness_route(
    app: FastAPI,
    *,
    session_factory: async_sessionmaker[AsyncSession] | None = None,
    checks: dict[str, ReadinessCheck] | None = None,
    path: str = "/readyz",
    timeout_seconds: float = DEFAULT_CHECK_TIMEOUT_SECONDS,
) -> None:
    """Register `GET /readyz` on `app`.

    `session_factory` adds the `database` check; `checks` adds named extra
    checks — each an async callable returning True when healthy (raising or
    returning False counts as failed). Checks run concurrently with a
    `timeout_seconds` cap each, so a hung dependency cannot stall the probe.
    """
    all_checks: dict[str, ReadinessCheck] = {}
    if session_factory is not None:
        all_checks[DATABASE_CHECK_NAME] = database_check(session_factory)
    if checks:
        all_checks.update(checks)

    @app.get(path, tags=["meta"], include_in_schema=False)
    async def readyz() -> JSONResponse:
        results = await run_checks(all_checks, timeout_seconds=timeout_seconds)
        ready = all(state == "ok" for state in results.values())
        return JSONResponse(
            status_code=200 if ready else 503,
            content={"status": "ready" if ready else "not_ready", "checks": results},
        )


__all__ = [
    "DATABASE_CHECK_NAME",
    "DEFAULT_CHECK_TIMEOUT_SECONDS",
    "ReadinessCheck",
    "add_readiness_route",
    "database_check",
    "run_checks",
]
