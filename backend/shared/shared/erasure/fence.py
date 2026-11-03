"""Durable erasure fences: once a service has purged an account, nothing may
recreate data about it — not a still-valid access token, not a request that was
already in flight, not a queued event, not a worker holding stale rows.

Every participant keeps an `erasure_fences` row per erased account in its OWN
database (`install_erasure_fence(Base.metadata)` + a migration), written by the
purge in the same transaction as the deletes (`fence_subject`). Two checks then
run on every session of an engine registered with `enable_erasure_guard`:

1. **The caller.** When the work is done on behalf of an account — a request
   whose bearer is a user (`shared.auth` sets it) or a consumed event whose
   `subject` is an account (`shared.events` sets it) — the first statement of
   every transaction checks that account's fence and refuses
   (`ErasureFenced`, 401 `account_erased`).
2. **What is written.** Before every flush, the values of account-referencing
   columns (`SUBJECT_COLUMNS`) on new and changed rows are checked; a row that
   would attach data to an erased account is refused, whoever writes it — a
   practitioner, a scheduler, a consumer. When the erased account is not the
   caller's own, the refusal is `ErasedAccountReferenced` (409) so the caller is
   not signed out.

On PostgreSQL both checks take `pg_advisory_xact_lock_shared` on the account and
`fence_subject` takes the exclusive lock first, so a purge waits for every
transaction already touching the account to commit (and then deletes what it
wrote), and every later transaction sees the fence. SQLite has no such locks;
the checks still run there, without the serialisation.

The purge itself (and an erasure job's later steps) runs in a session marked
`mark_erasure_session`, which the write check skips: a purge may record its own
evidence about the account it is erasing.

Not covered: Core bulk `insert()` statements bypass the ORM flush; services that
write account data that way must call `assert_not_fenced` themselves.
"""

from __future__ import annotations

import contextvars
import logging
import uuid
import weakref
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import (
    Column,
    DateTime,
    MetaData,
    String,
    Table,
    bindparam,
    event,
    inspect,
    select,
    text,
)
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from .sentinel import ERASED_ACCOUNT_ID_STR

logger = logging.getLogger(__name__)

ERASURE_FENCE_TABLE = "erasure_fences"

# Columns whose value names an account. A new or changed row carrying an erased
# account's id in one of them is refused. Deliberately broad: attaching anything
# to an erased account is wrong whatever the column calls it.
SUBJECT_COLUMNS = frozenset(
    {
        "user_id",
        "patient_id",
        "patient_user_id",
        "subject_patient_id",
        "subject_user_id",
        "account_id",
        "owner_id",
        "owner_user_id",
        "recipient_id",
        "recipient_user_id",
        "author_id",
        "author_user_id",
        "actor_user_id",
        "member_id",
        "member_user_id",
        "sender_id",
        "sender_user_id",
        "practitioner_user_id",
        "doctor_user_id",
        "caregiver_user_id",
        "created_by",
        "requested_by",
        "provider_user_id",
        "created_by_user_id",
        "proposed_by_user_id",
        "decided_by_user_id",
        "accessor_user_id",
        "reviewer_user_id",
        "applicant_id",
        "actor_id",
        # inbox / onboarding roles that name an account.
        "clinician_id",
        "referrer_id",
        "inviter_id",
        "contributor_id",
        "uploader_user_id",
        "submitted_by_user_id",
        "reviewed_by_user_id",
        "requested_by_user_id",
        # Outbox rows (`shared.events.OutboxEvent.subject`) and FacilityOS
        # memberships name the account here; non-UUID subjects are ignored.
        "subject",
    }
)

_subject: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "medapp_erasure_subject", default=None
)
_guarded: weakref.WeakSet[Engine] = weakref.WeakSet()
_PURGE_FLAG = "medapp_erasure_purge"


class ErasureFenced(HTTPException):
    """The CALLER's account was erased here. 401 so a stale client signs out;
    never retried (a consumed event is acked and dropped)."""

    def __init__(
        self,
        subject: str | None = None,
        *,
        status_code: int = status.HTTP_401_UNAUTHORIZED,
        detail: str = "account_erased",
    ) -> None:
        super().__init__(status_code, detail)
        self.subject = subject


class ErasedAccountReferenced(ErasureFenced):
    """A write would attach data to ANOTHER account that was erased (e.g. a
    patient booking a professional who has left). 409: the caller's own session
    is fine and must not be signed out."""

    def __init__(self, subject: str | None = None) -> None:
        super().__init__(
            subject, status_code=status.HTTP_409_CONFLICT, detail="referenced_account_erased"
        )


def install_erasure_fence(metadata: MetaData) -> Table:
    """Add the `erasure_fences` table to a service's metadata (idempotent)."""
    if ERASURE_FENCE_TABLE in metadata.tables:
        return metadata.tables[ERASURE_FENCE_TABLE]
    return Table(
        ERASURE_FENCE_TABLE,
        metadata,
        # The erased account's id. No other identifier is kept.
        Column("subject_id", String(64), primary_key=True),
        # The deletion request that erased it (receipt correlation, replay).
        Column("request_id", String(64), nullable=True),
        Column("fenced_at", DateTime(timezone=True), nullable=False),
    )


# A free-standing copy for queries (each service's metadata holds its own).
_FENCES = install_erasure_fence(MetaData())


def enable_erasure_guard(engine: AsyncEngine | Engine) -> None:
    """Check fences on every session bound to `engine` (call once, in `db.py`)."""
    _guarded.add(getattr(engine, "sync_engine", engine))


def guarded(engine: AsyncEngine | Engine) -> bool:
    return getattr(engine, "sync_engine", engine) in _guarded


def _normal(subject: object) -> str | None:
    if isinstance(subject, uuid.UUID):
        return str(subject)
    if isinstance(subject, str):
        try:
            return str(uuid.UUID(subject))
        except ValueError:
            return None
    return None


def current_subject() -> str | None:
    return _subject.get()


def set_request_subject(subject: str | None) -> None:
    """Bind the account a request acts for (`shared.auth`). Only account ids
    bind; service subjects (`service:<name>`) are ignored. The request-scoped
    middleware (`shared.observability.request_id`) resets it per request."""
    _subject.set(_normal(subject))


def reset_request_subject() -> None:
    _subject.set(None)


@contextmanager
def subject_context(subject: object) -> Iterator[str | None]:
    """Do work on behalf of `subject` (a consumed event, one worker item)."""
    token = _subject.set(_normal(subject))
    try:
        yield _subject.get()
    finally:
        _subject.reset(token)


def mark_erasure_session(session: AsyncSession | Session) -> None:
    """This session performs an erasure: the write check does not apply to it."""
    sync = getattr(session, "sync_session", session)
    sync.info[_PURGE_FLAG] = True


def _lock_key(subject: str) -> str:
    return f"medapp.erasure:{subject}"


def _lock_shared(connection: Connection, subjects: Iterable[str]) -> None:
    if connection.dialect.name != "postgresql":
        return
    for subject in sorted(set(subjects)):
        connection.execute(
            text("SELECT pg_advisory_xact_lock_shared(hashtext(:k))"), {"k": _lock_key(subject)}
        )


def _fenced_among(connection: Connection, subjects: Iterable[str]) -> list[str]:
    wanted = sorted(set(subjects))
    if not wanted:
        return []
    rows = connection.execute(
        text(f"SELECT subject_id FROM {ERASURE_FENCE_TABLE} WHERE subject_id IN :ids").bindparams(
            bindparam("ids", expanding=True)
        ),
        {"ids": wanted},
    )
    return [row[0] for row in rows]


@event.listens_for(Session, "after_begin")
def _check_caller(session: Session, transaction, connection: Connection) -> None:
    subject = _subject.get()
    if subject is None or connection.engine not in _guarded or session.info.get(_PURGE_FLAG):
        return
    if subject == ERASED_ACCOUNT_ID_STR:
        # The erased-account sentinel is never a caller (no token carries it).
        raise ErasureFenced(subject)
    _lock_shared(connection, [subject])
    if _fenced_among(connection, [subject]):
        logger.info("erasure.fenced_caller")
        raise ErasureFenced(subject)


def _referenced_subjects(session: Session) -> set[str]:
    found: set[str] = set()
    for obj in (*session.new, *session.dirty):
        state = inspect(obj)
        for attr in state.mapper.column_attrs:
            if attr.key not in SUBJECT_COLUMNS and not any(
                c.name in SUBJECT_COLUMNS for c in attr.columns
            ):
                continue
            if state.pending:
                value = getattr(obj, attr.key, None)
            else:
                history = state.attrs[attr.key].history
                if not history.added:
                    continue
                value = history.added[0]
            normal = _normal(value)
            if normal is not None:
                found.add(normal)
    return found


@event.listens_for(Session, "before_flush")
def _check_writes(session: Session, flush_context, instances) -> None:
    if session.info.get(_PURGE_FLAG):
        return
    bind = session.get_bind()
    engine = getattr(bind, "engine", bind)
    if engine not in _guarded:
        return
    subjects = _referenced_subjects(session)
    if not subjects:
        return
    if ERASED_ACCOUNT_ID_STR in subjects:
        # Only a purge writes the erased-account sentinel; nothing else may
        # attach new data to it (it stands for every erased account).
        logger.info("erasure.sentinel_write")
        raise ErasedAccountReferenced(ERASED_ACCOUNT_ID_STR)
    connection = session.connection()
    _lock_shared(connection, subjects)
    fenced = _fenced_among(connection, subjects)
    if fenced:
        logger.info("erasure.fenced_write subjects=%s", len(fenced))
        caller = _subject.get()
        if caller is not None and caller in fenced:
            raise ErasureFenced(caller)
        raise ErasedAccountReferenced(fenced[0])


async def fence_subject(
    session: AsyncSession, subject: object, request_id: object | None = None
) -> bool:
    """Erase-side: fence `subject` in this transaction, before deleting anything.

    Takes the exclusive advisory lock (waits for transactions already touching
    the account), records the fence if absent, and marks the session as an
    erasure session. Returns True when the fence is new. Idempotent.
    """
    normal = _normal(subject)
    if normal is None:
        raise ValueError("erasure fences are keyed by account id")
    if normal == ERASED_ACCOUNT_ID_STR:
        raise ValueError("the erased-account sentinel is never fenced")
    mark_erasure_session(session)
    connection = await session.connection()
    if connection.dialect.name == "postgresql":
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": _lock_key(normal)}
        )
    held = await session.scalar(select(_FENCES.c.subject_id).where(_FENCES.c.subject_id == normal))
    if held is not None:
        return False
    await session.execute(
        _FENCES.insert().values(
            subject_id=normal,
            request_id=str(request_id) if request_id is not None else None,
            fenced_at=datetime.now(UTC),
        )
    )
    return True


async def _lock_shared_async(session: AsyncSession, subject: str) -> None:
    connection = await session.connection()
    if connection.dialect.name == "postgresql":
        await session.execute(
            text("SELECT pg_advisory_xact_lock_shared(hashtext(:k))"), {"k": _lock_key(subject)}
        )


async def is_fenced(session: AsyncSession, subject: object) -> bool:
    """Whether `subject` is erased here. On PostgreSQL it takes the shared lock
    first, so a purge in progress is waited for (and then seen) rather than
    raced: a worker that checks, then writes, in one transaction cannot slip a
    row in under a purge that has not committed yet."""
    normal = _normal(subject)
    if normal is None:
        return False
    await _lock_shared_async(session, normal)
    return (
        await session.scalar(select(_FENCES.c.subject_id).where(_FENCES.c.subject_id == normal))
        is not None
    )


async def assert_not_fenced(session: AsyncSession, subject: object) -> None:
    """For writes the flush check cannot see (Core bulk inserts)."""
    if await is_fenced(session, subject):
        raise ErasureFenced(_normal(subject))


__all__ = [
    "ERASURE_FENCE_TABLE",
    "SUBJECT_COLUMNS",
    "ErasedAccountReferenced",
    "ErasureFenced",
    "assert_not_fenced",
    "current_subject",
    "enable_erasure_guard",
    "fence_subject",
    "guarded",
    "install_erasure_fence",
    "is_fenced",
    "mark_erasure_session",
    "reset_request_subject",
    "set_request_subject",
    "subject_context",
]
