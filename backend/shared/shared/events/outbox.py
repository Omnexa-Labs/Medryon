"""Transactional outbox for domain events.

Audit finding B-20: services publish events synchronously inside the
request handler today. If the broker is unreachable after the DB commit
already succeeded, the event is lost forever — the API response went
back as 201 but the downstream world never hears about it.

The transactional outbox pattern fixes that:

  1. Inside the same SQLAlchemy session as the business write, the
     service calls `write_outbox_event(session, ...)`. The row lands in
     `outbox_events` atomically with the rest of the transaction.
  2. A background worker (`run_outbox_drain_loop`) periodically calls
     `drain_outbox(session, bus)`. It reads unpublished rows (`FOR UPDATE
     SKIP LOCKED` on Postgres), publishes each to the broker, marks them
     published on success or increments `attempts` on failure, and commits
     either way so a failing row's attempt count survives.
  3. Broker hiccups don't lose events — they sit in the outbox until
     the worker retries. Crash recovery is automatic: on restart, the
     worker drains whatever wasn't published.

The model is registered with `shared.db.Base`, so every service whose
Alembic env imports models from `shared.events` picks it up. Services
that don't want the outbox simply don't write to it — the table sits
empty (zero storage cost).
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import JSON, DateTime, Index, Integer, String, Text, and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Mapped, mapped_column

from shared.db import Base

from .bus import EventBus
from .schema import DomainEvent

_module_logger = logging.getLogger(__name__)


class OutboxEvent(Base):
    """One row per to-be-published domain event.

    Indexed on `(published_at IS NULL, created_at)` so the drain worker
    can find unpublished rows quickly even at high volume.
    """

    __tablename__ = "outbox_events"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    event_type: Mapped[str] = mapped_column(String(128), nullable=False)
    routing_key: Mapped[str] = mapped_column(String(128), nullable=False)
    source: Mapped[str] = mapped_column(String(64), nullable=False)
    subject: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Generic JSON (not JSONB) so the same model works on Postgres and the
    # SQLite test DBs. The outbox doesn't need JSONB-specific features
    # (no GIN index, no path operators) — rows are looked up by id and
    # `published_at IS NULL`.
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
    )
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (
        # Partial-index-style hint for finding work — covered by an explicit
        # `where(published_at.is_(None))` in the drain query.
        Index("ix_outbox_events_unpublished", "created_at", "published_at"),
    )


async def write_outbox_event(
    session: AsyncSession,
    *,
    event_type: str,
    source: str,
    subject: str | None = None,
    data: dict[str, Any] | None = None,
    routing_key: str | None = None,
) -> OutboxEvent:
    """Add one outbox row to the session.

    The caller's session commit makes both the business write and the
    outbox row durable atomically — that's the transactional guarantee.
    `routing_key` defaults to `event_type` to match the bus convention.
    """
    row = OutboxEvent(
        event_type=event_type,
        routing_key=routing_key or event_type,
        source=source,
        subject=subject,
        payload=data or {},
    )
    session.add(row)
    # No flush here — the caller's commit handles it.
    return row


def _dialect_name(session: AsyncSession) -> str | None:
    """Dialect of the session's bind, or None when it cannot be determined."""
    bind = session.bind
    if bind is None:
        try:
            bind = session.get_bind()
        except Exception:  # pragma: no cover - unbound session; nothing to ask
            return None
    dialect = getattr(bind, "dialect", None)
    return getattr(dialect, "name", None)


async def drain_outbox(
    session: AsyncSession,
    bus: EventBus,
    *,
    batch_size: int = 100,
    max_attempts: int = 10,
    commit: bool = True,
    retry_attention: bool = False,
) -> int:
    """Publish unpublished rows from the outbox. Returns count published.

    Loops through up to `batch_size` rows per call. For each row:
      - Construct a DomainEvent and publish via the bus.
      - On success: stamp `published_at`, clear `last_error`.
      - On failure: increment `attempts`, record `last_error` (512 chars),
        move on. Rows with `attempts >= max_attempts` are skipped on future
        calls until an operator intervenes (set `attempts` back to 0, or
        delete).

    With `commit=True` (the default) the session is committed once at the
    end **whether or not anything was published**, so failed attempts are
    persisted too. This is deliberate: wearable_sync used to commit only
    `if published`, which rolled back `attempts`/`last_error` and retried a
    poison row every 5 s forever (audit §3.2). Pass `commit=False` to manage
    the transaction yourself — then you must commit after every call,
    including ones that return 0.

    On Postgres the batch is selected `FOR UPDATE SKIP LOCKED`, so several
    drain workers (or replicas) can run concurrently without double-
    publishing: each takes the rows nobody else holds. On SQLite (tests)
    the plain select is used — SQLite has no row locks and the session's
    write lock serialises drains anyway.
    """
    retryable = OutboxEvent.attempts < max_attempts
    if retry_attention:
        # Trusted opaque care intents remain recoverable after a long broker
        # outage. Keep the existing poison-event cap for every other event.
        retryable = or_(
            retryable,
            and_(
                OutboxEvent.event_type == "care.attention.required",
                OutboxEvent.last_attempt_at <= datetime.now(UTC) - timedelta(minutes=15),
            ),
        )
    stmt = (
        select(OutboxEvent)
        .where(OutboxEvent.published_at.is_(None))
        .where(retryable)
        .order_by(OutboxEvent.created_at.asc())
        .limit(batch_size)
    )
    if _dialect_name(session) == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)
    rows = (await session.scalars(stmt)).all()

    published = 0
    for row in rows:
        # The outbox row's id is the event's id: a retried publish and a
        # redelivered message carry the same id, so a consumer can tell a
        # duplicate from a new event.
        event = DomainEvent(
            id=row.id,
            type=row.event_type,
            source=row.source,
            subject=row.subject,
            data=row.payload or {},
            time=row.created_at,
        )
        try:
            await bus.publish(event, routing_key=row.routing_key)
        except Exception as exc:
            row.attempts += 1
            row.last_attempt_at = datetime.now(UTC)
            row.last_error = str(exc)[:512]
            _module_logger.warning(
                "outbox.publish_failed event_type=%s attempts=%s error=%s",
                row.event_type,
                row.attempts,
                exc,
            )
            await session.flush()
            continue
        row.published_at = datetime.now(UTC)
        row.last_attempt_at = row.published_at
        row.last_error = None
        published += 1
        await session.flush()

    if commit:
        await session.commit()
    if published > 0:
        _module_logger.info("outbox.drained published=%s of %s", published, len(rows))
    return published


async def run_outbox_drain_loop(
    session_factory: async_sessionmaker[AsyncSession],
    bus_getter: Callable[[], EventBus | None],
    interval_seconds: float = 5.0,
    logger: logging.Logger | None = None,
    *,
    batch_size: int = 100,
    max_attempts: int = 10,
    retry_attention: bool = False,
) -> None:
    """Drain the outbox every `interval_seconds` until cancelled.

    Start it from the lifespan and cancel it on shutdown:

        task = asyncio.create_task(
            run_outbox_drain_loop(
                SessionLocal, lambda: getattr(app.state, "event_bus", None), 5, logger
            ),
            name="outbox-drain",
        )
        ...
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task

    `bus_getter` is called each iteration so a bus that only connects after
    boot (or is `None` while RabbitMQ is unreachable) is picked up on the
    next tick — the rows stay in the outbox meanwhile. Any exception from a
    drain is logged and the loop keeps going; `CancelledError` propagates.
    """
    log = logger if logger is not None else _module_logger
    while True:
        await asyncio.sleep(interval_seconds)
        bus = bus_getter()
        if bus is None:
            continue
        try:
            async with session_factory() as session:
                try:
                    await drain_outbox(
                        session,
                        bus,
                        batch_size=batch_size,
                        max_attempts=max_attempts,
                        retry_attention=retry_attention,
                    )
                except Exception:
                    await session.rollback()
                    raise
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("outbox.drain_loop.iteration_failed")


__all__ = ["OutboxEvent", "drain_outbox", "run_outbox_drain_loop", "write_outbox_event"]
