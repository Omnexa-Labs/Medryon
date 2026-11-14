from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import Depends, FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient
from shared.db import Base, TimestampMixin, make_get_db
from shared.events import OutboxEvent, drain_outbox, run_outbox_drain_loop, write_outbox_event
from shared.testing import (
    SQLITE_MEMORY_URL,
    fresh_schema,
    make_test_engine,
    temporary_database,
    test_database_url,
)
from sqlalchemy import String, select
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column


class Widget(TimestampMixin, Base):
    __tablename__ = "shared_test_widgets"
    name: Mapped[str] = mapped_column(String(32), nullable=False)
    # Exercises the PGUUID → CHAR(36) shim on SQLite.
    owner_id: Mapped[str | None] = mapped_column(PGUUID(as_uuid=False), nullable=True)


class _FakeBus:
    def __init__(self, fail_first_n: int = 0) -> None:
        self.fail_first_n = fail_first_n
        self.published: list[tuple[str, str]] = []
        self.calls = 0

    async def publish(self, event, routing_key=None):
        self.calls += 1
        if self.calls <= self.fail_first_n:
            raise RuntimeError("simulated broker outage")
        self.published.append((event.type, routing_key))


# ── testing/db.py ─────────────────────────────────────────────────────────────


def test_test_database_url_env_override(monkeypatch):
    monkeypatch.delenv("FACILITYOS_TEST_DATABASE_URL", raising=False)
    assert test_database_url() == SQLITE_MEMORY_URL
    monkeypatch.setenv("FACILITYOS_TEST_DATABASE_URL", "postgresql+asyncpg://u:p@localhost/t ")
    assert test_database_url() == "postgresql+asyncpg://u:p@localhost/t"


async def test_fresh_schema_creates_and_drops(monkeypatch):
    monkeypatch.delenv("FACILITYOS_TEST_DATABASE_URL", raising=False)
    engine = make_test_engine()
    async with fresh_schema(engine, Base.metadata) as factory, factory() as session:
        session.add(Widget(name="w", owner_id="0" * 8 + "-0000-4000-8000-000000000000"))
        await session.commit()
        assert (await session.scalars(select(Widget))).one().name == "w"
    # Tables are gone after exit — the select must fail.
    async with engine.connect() as conn:
        with pytest.raises(Exception):  # noqa: B017 — driver-specific OperationalError
            await conn.execute(select(Widget))
    await engine.dispose()


async def test_temporary_database_roundtrip():
    async with temporary_database(Base.metadata) as factory:
        async with factory() as session:
            session.add(Widget(name="a"))
            await session.commit()
        async with factory() as session:
            assert len((await session.scalars(select(Widget))).all()) == 1


# ── make_get_db ───────────────────────────────────────────────────────────────


async def test_make_get_db_commits_on_success_and_rolls_back_on_error():
    async with temporary_database(Base.metadata) as factory:
        get_db = make_get_db(factory)
        app = FastAPI()

        @app.post("/ok")
        async def ok(db: AsyncSession = Depends(get_db, scope="function")):
            db.add(Widget(name="kept"))
            return {"ok": True}

        @app.post("/boom")
        async def boom(db: AsyncSession = Depends(get_db, scope="function")):
            db.add(Widget(name="lost"))
            await db.flush()
            raise HTTPException(409, "nope")

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client:
            assert (await client.post("/ok")).status_code == 200
            assert (await client.post("/boom")).status_code == 409

        async with factory() as session:
            names = (await session.scalars(select(Widget.name))).all()
        assert names == ["kept"]


@pytest.mark.parametrize("fail_commit", [False, True])
async def test_transaction_finishes_before_success_is_sent(fail_commit):
    """Inspect response.start: ASGITransport hides commit-after-response races."""
    events = []

    class Session:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def commit(self):
            await asyncio.sleep(0.01)
            events.append("commit")
            if fail_commit:
                raise RuntimeError("synthetic commit failure")

        async def rollback(self):
            events.append("rollback")

    app = FastAPI()
    get_db = make_get_db(Session)

    @app.post("/write")
    async def write(db=Depends(get_db, scope="function")):
        return {"saved": True}

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        if message["type"] == "http.response.start":
            events.append(message["status"])

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/write",
        "raw_path": b"/write",
        "query_string": b"",
        "headers": [],
        "client": ("127.0.0.1", 1234),
        "server": ("127.0.0.1", 8000),
        "root_path": "",
    }
    if fail_commit:
        with pytest.raises(RuntimeError):
            await app(scope, receive, send)
        assert events == ["commit", "rollback", 500]
    else:
        await app(scope, receive, send)
        assert events == ["commit", 200]


# ── outbox ────────────────────────────────────────────────────────────────────


async def test_drain_outbox_persists_failed_attempts_without_caller_commit():
    async with temporary_database(Base.metadata) as factory:
        async with factory() as session:
            await write_outbox_event(
                session, event_type="vitals.recorded", source="test", data={"x": 1}
            )
            await session.commit()

        bus = _FakeBus(fail_first_n=1)
        async with factory() as session:
            # No commit by the caller: drain_outbox commits itself (default).
            assert await drain_outbox(session, bus) == 0

        async with factory() as session:
            row = (await session.scalars(select(OutboxEvent))).one()
            assert row.published_at is None
            assert row.attempts == 1
            assert "simulated broker outage" in row.last_error

        async with factory() as session:
            assert await drain_outbox(session, bus) == 1
        async with factory() as session:
            row = (await session.scalars(select(OutboxEvent))).one()
            assert row.published_at is not None
            assert row.last_error is None
        assert bus.published == [("vitals.recorded", "vitals.recorded")]


async def test_drain_outbox_commit_false_leaves_transaction_to_caller():
    async with temporary_database(Base.metadata) as factory:
        async with factory() as session:
            await write_outbox_event(session, event_type="e", source="t")
            await session.commit()
        async with factory() as session:
            assert await drain_outbox(session, _FakeBus(fail_first_n=5), commit=False) == 0
            await session.rollback()
        async with factory() as session:
            assert (await session.scalars(select(OutboxEvent))).one().attempts == 0


async def test_drain_outbox_skips_rows_past_max_attempts_and_respects_batch():
    async with temporary_database(Base.metadata) as factory:
        async with factory() as session:
            for i in range(3):
                await write_outbox_event(session, event_type=f"e{i}", source="t")
            await session.commit()
        bus = _FakeBus()
        async with factory() as session:
            assert await drain_outbox(session, bus, batch_size=2) == 2
        async with factory() as session:
            assert await drain_outbox(session, bus, max_attempts=0) == 0
        async with factory() as session:
            assert await drain_outbox(session, bus) == 1


async def test_drain_outbox_on_sqlite_does_not_use_for_update(monkeypatch):
    """The SKIP LOCKED branch is Postgres-only; SQLite must not crash."""
    monkeypatch.delenv("FACILITYOS_TEST_DATABASE_URL", raising=False)
    async with temporary_database(Base.metadata) as factory, factory() as session:
        assert session.bind.dialect.name == "sqlite"
        assert await drain_outbox(session, _FakeBus()) == 0


async def test_run_outbox_drain_loop_publishes_and_cancels():
    async with temporary_database(Base.metadata) as factory:
        async with factory() as session:
            await write_outbox_event(session, event_type="loop.event", source="t")
            await session.commit()

        bus = _FakeBus()
        buses = iter([None, bus])
        task = asyncio.create_task(
            run_outbox_drain_loop(
                factory, lambda: next(buses, bus), 0.01, logging.getLogger("test.outbox")
            )
        )
        for _ in range(100):
            await asyncio.sleep(0.02)
            if bus.published:
                break
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        assert bus.published == [("loop.event", "loop.event")]


async def test_attention_catches_up_after_long_broker_outage_without_uncapping_other_events():
    async with temporary_database(Base.metadata) as factory:
        async with factory() as db:
            care = await write_outbox_event(
                db,
                event_type="care.attention.required",
                source="lab_service",
                data={"intent_id": "synthetic"},
            )
            other = await write_outbox_event(
                db, event_type="other.event", source="lab_service", data={}
            )
            for row in (care, other):
                row.attempts = 10
                row.last_attempt_at = datetime.now(UTC) - timedelta(minutes=16)
            await db.commit()
        bus = _FakeBus()
        async with factory() as db:
            assert await drain_outbox(db, bus) == 0
            assert await drain_outbox(db, bus, retry_attention=True) == 1
            assert bus.published == [("care.attention.required", "care.attention.required")]
            assert (await db.get(OutboxEvent, other.id)).published_at is None
