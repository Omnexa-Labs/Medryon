"""Test-database helpers shared by every service's `tests/conftest.py`.

Audit §3.4: all 20 suites run on SQLite with `create_all`, so `FOR UPDATE`,
`SKIP LOCKED`, partial unique indexes and GiST exclusion constraints — the
primitives every race finding hinges on — are never exercised. This module
makes the switch a one-variable change: set `FACILITYOS_TEST_DATABASE_URL` to an
asyncpg DSN and the same fixtures run against real Postgres, creating and
dropping the schema around every test. Unset, they fall back to in-memory
SQLite exactly as before.

A per-service conftest needs about five lines:

    from shared.testing import fresh_schema, make_test_engine

    @pytest_asyncio.fixture
    async def sessionmaker():
        engine = make_test_engine()
        async with fresh_schema(engine, Base.metadata) as factory:
            yield factory
        await engine.dispose()

or, shorter, `async with temporary_database(Base.metadata) as factory: yield factory`.

The `PGUUID → CHAR(36)` compile shim that each conftest used to declare is
installed here, once, and only when the URL is SQLite (Postgres has a
native UUID type and must not be shimmed).
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import MetaData
from sqlalchemy.dialects import sqlite
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.pool import NullPool

from shared.erasure.fence import ERASURE_FENCE_TABLE, enable_erasure_guard

TEST_DATABASE_URL_ENV = "FACILITYOS_TEST_DATABASE_URL"
SQLITE_MEMORY_URL = "sqlite+aiosqlite:///:memory:"

_sqlite_uuid_shim_installed = False


def test_database_url() -> str:
    """The DSN test fixtures should use.

    `FACILITYOS_TEST_DATABASE_URL` (an `postgresql+asyncpg://` DSN pointing at a
    throwaway database) when set, otherwise in-memory SQLite.
    """
    return os.getenv(TEST_DATABASE_URL_ENV, "").strip() or SQLITE_MEMORY_URL


# The name starts with `test_`, so pytest would collect it as a test when a
# test module imports it. Tell pytest it is not one.
test_database_url.__test__ = False  # type: ignore[attr-defined]


def is_sqlite_url(url: str) -> bool:
    return url.startswith("sqlite")


def install_sqlite_uuid_shim() -> None:
    """Compile Postgres `UUID` columns as `CHAR(36)` on SQLite. Idempotent.

    Services declare `mapped_column(PGUUID(as_uuid=True))` in places; SQLite
    has no UUID type, so without this `create_all` fails. The reverse
    mapping (`ischema_names`) lets reflection round-trip in the few tests
    that inspect the schema.
    """
    global _sqlite_uuid_shim_installed
    if _sqlite_uuid_shim_installed:
        return

    @compiles(PGUUID, "sqlite")
    def _compile_uuid_sqlite(element, compiler, **kw):
        return "CHAR(36)"

    sqlite.dialect.ischema_names["UUID"] = PGUUID
    _sqlite_uuid_shim_installed = True


def make_test_engine(url: str | None = None) -> AsyncEngine:
    """An `AsyncEngine` for tests. Installs the SQLite UUID shim when relevant.

    In-memory SQLite gets aiosqlite's default `StaticPool`, so every
    session shares the one connection that holds the schema. Postgres uses
    `NullPool`: pytest-asyncio gives each test its own event loop, and a
    pooled asyncpg connection created on one loop cannot be reused on another.
    """
    url = url or test_database_url()
    if is_sqlite_url(url):
        install_sqlite_uuid_shim()
        return create_async_engine(url, connect_args={"check_same_thread": False})
    return create_async_engine(url, poolclass=NullPool)


@asynccontextmanager
async def fresh_schema(
    engine: AsyncEngine, metadata: MetaData
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """`create_all` on entry, `drop_all` on exit; yields a sessionmaker.

    On in-memory SQLite the drop is redundant (the database dies with the
    engine) but harmless; on Postgres it is what lets one shared database
    serve every test in sequence with no leftover rows or tables.
    """
    async with engine.begin() as conn:
        await conn.run_sync(metadata.create_all)
    try:
        yield async_sessionmaker(engine, expire_on_commit=False)
    finally:
        async with engine.begin() as conn:
            await conn.run_sync(metadata.drop_all)


@asynccontextmanager
async def temporary_database(
    metadata: MetaData, url: str | None = None
) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """`make_test_engine` + `fresh_schema` + `dispose`, as one context manager."""
    engine = make_test_engine(url)
    if ERASURE_FENCE_TABLE in metadata.tables:
        # The service fences erased accounts: test it the way it runs.
        enable_erasure_guard(engine)
    try:
        async with fresh_schema(engine, metadata) as factory:
            yield factory
    finally:
        await engine.dispose()


__all__ = [
    "SQLITE_MEMORY_URL",
    "TEST_DATABASE_URL_ENV",
    "fresh_schema",
    "install_sqlite_uuid_shim",
    "is_sqlite_url",
    "make_test_engine",
    "temporary_database",
    "test_database_url",
]
