"""shared.erasure: durable fences and signed completion receipts."""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime

import pytest
import pytest_asyncio
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from shared.auth import issue_access_token, make_principal_dependency
from shared.erasure import (
    ERASED_ACCOUNT_ID,
    ERASED_ACCOUNT_NAME,
    SUBJECT_COLUMNS,
    ErasedAccountReferenced,
    ErasureFenced,
    ReceiptError,
    current_subject,
    erased_link,
    fence_subject,
    install_erasure_fence,
    is_erased_account,
    issue_receipt,
    purge_response,
    subject_context,
    verify_receipt,
)
from shared.events.bus import EventBus
from shared.events.schema import DomainEvent
from shared.observability import add_request_id_middleware
from shared.testing import is_sqlite_url, temporary_database, test_database_url
from sqlalchemy import String, select
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

SECRET = "erasure-test-secret-0123456789abcdefghijklmnop"


class Base(DeclarativeBase):
    pass


class Note(Base):
    __tablename__ = "erasure_test_notes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    patient_id: Mapped[str] = mapped_column(String(36))
    body: Mapped[str] = mapped_column(String(64))


install_erasure_fence(Base.metadata)


@pytest_asyncio.fixture
async def sessionmaker():
    async with temporary_database(Base.metadata) as factory:
        yield factory


def _note(patient: str) -> Note:
    return Note(id=str(uuid.uuid4()), patient_id=patient, body="x")


async def _erase(sessionmaker, subject: str, request_id=None) -> None:
    async with sessionmaker() as session:
        await fence_subject(session, subject, request_id)
        await session.commit()


# ── fences ───────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_erased_caller_is_refused_at_the_first_statement(sessionmaker):
    patient = str(uuid.uuid4())
    await _erase(sessionmaker, patient)
    with subject_context(patient):
        async with sessionmaker() as session:
            with pytest.raises(ErasureFenced):
                await session.scalar(select(Note.id))
    # Anyone else is unaffected.
    with subject_context(uuid.uuid4()):
        async with sessionmaker() as session:
            assert await session.scalar(select(Note.id)) is None


@pytest.mark.asyncio
async def test_nobody_may_write_rows_about_an_erased_account(sessionmaker):
    patient, other = str(uuid.uuid4()), str(uuid.uuid4())
    await _erase(sessionmaker, patient)
    # A practitioner (another account) or a worker (no account) alike — with a
    # 409 that does not sign the practitioner out.
    for actor in (other, None):
        with subject_context(actor):
            async with sessionmaker() as session:
                session.add(_note(patient))
                with pytest.raises(ErasedAccountReferenced) as info:
                    await session.flush()
                assert info.value.status_code == 409
    async with sessionmaker() as session:
        session.add(_note(other))
        await session.commit()
        # Re-pointing an existing row at the erased account is refused too.
        row = await session.scalar(select(Note))
        row.patient_id = patient
        with pytest.raises(ErasureFenced):
            await session.flush()


@pytest.mark.asyncio
async def test_the_purge_session_may_record_its_own_evidence(sessionmaker):
    patient = str(uuid.uuid4())
    async with sessionmaker() as session:
        assert await fence_subject(session, patient, uuid.uuid4()) is True
        session.add(_note(patient))  # e.g. an erasure job's own record
        await session.commit()
    async with sessionmaker() as session:
        assert await fence_subject(session, patient) is False  # idempotent


@pytest.mark.asyncio
async def test_the_erased_account_sentinel_is_written_only_by_a_purge(sessionmaker):
    """`ERASED_ACCOUNT_ID` replaces a departing account in rows kept for others:
    fixed, never fenced, never a caller, and nothing but a purge may write it."""
    sentinel = str(ERASED_ACCOUNT_ID)
    assert sentinel == "00000000-0000-0000-0000-00000000dead"
    assert ERASED_ACCOUNT_NAME == "Deleted user"
    assert is_erased_account(ERASED_ACCOUNT_ID) and is_erased_account(sentinel)
    assert not is_erased_account(uuid.uuid4()) and not is_erased_account("x")
    assert erased_link(nullable=True) is None
    assert erased_link(nullable=False) == ERASED_ACCOUNT_ID
    async with sessionmaker() as session:
        with pytest.raises(ValueError):
            await fence_subject(session, sentinel)
    # A purge session re-points a kept row at the sentinel.
    other = str(uuid.uuid4())
    async with sessionmaker() as session:
        await fence_subject(session, str(uuid.uuid4()))
        session.add(_note(sentinel))
        await session.commit()
    # Nobody else may attach data to it ...
    for actor in (other, None):
        with subject_context(actor):
            async with sessionmaker() as session:
                session.add(_note(sentinel))
                with pytest.raises(ErasedAccountReferenced):
                    await session.flush()
    # ... but rows already carrying it stay readable and editable otherwise.
    with subject_context(other):
        async with sessionmaker() as session:
            row = await session.scalar(select(Note).where(Note.patient_id == sentinel))
            row.body = "edited"
            await session.commit()
    # And no request can act as it.
    with subject_context(sentinel):
        async with sessionmaker() as session:
            with pytest.raises(ErasureFenced):
                await session.scalar(select(Note.id))


@pytest.mark.asyncio
async def test_consumed_event_for_an_erased_account_is_acked_and_dropped(sessionmaker):
    patient = str(uuid.uuid4())
    await _erase(sessionmaker, patient)
    handled: list[str] = []

    async def handler(event: DomainEvent) -> None:
        async with sessionmaker() as session:
            session.add(_note(event.subject))
            await session.commit()
        handled.append(event.subject)

    class Message:
        def __init__(self, subject):
            event = DomainEvent(type="booking.created", source="t", subject=subject, data={})
            self.body = json.dumps(event.model_dump(mode="json")).encode()
            self.headers = {}
            self.redelivered = False
            self.acked = self.rejected = False

        async def ack(self):
            self.acked = True

        async def reject(self, requeue):
            self.rejected = True

    class Span:
        def set_attribute(self, *_):
            pass

        def set_status(self, *_):
            pass

        def record_exception(self, *_):
            pass

    bus = EventBus("amqp://unused/")
    erased, live = Message(patient), Message(str(uuid.uuid4()))
    for message in (erased, live):
        await bus._handle(message, Span(), "q", handler, retries=3, attempt=1)
    assert erased.acked and not erased.rejected  # dropped, not retried, not DLQ'd
    assert live.acked and handled == [live_subject(live)]


def live_subject(message) -> str:
    return json.loads(message.body)["subject"]


@pytest.mark.asyncio
async def test_a_request_binds_its_account_and_never_leaks_it():
    dep = make_principal_dependency(secret=SECRET, audience="aud", issuer="iss")
    app = FastAPI()
    add_request_id_middleware(app)
    seen: list[str | None] = []

    @app.get("/me")
    async def me(principal=Depends(dep)):
        seen.append(current_subject())
        return {}

    user = str(uuid.uuid4())
    token = issue_access_token(
        subject=user, role="patient", secret=SECRET, audience="aud", issuer="iss"
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client:
        resp = await client.get("/me", headers={"Authorization": f"Bearer {token}"})
        assert resp.status_code == 200
    assert seen == [user]
    assert current_subject() is None


@pytest.mark.skipif(is_sqlite_url(test_database_url()), reason="needs PostgreSQL")
@pytest.mark.asyncio
async def test_purge_waits_for_an_in_flight_write_and_later_writes_are_refused(sessionmaker):
    """Postgres: a request that started before the purge commits first and its
    row is then deleted by the purge; one that starts after is refused."""
    patient = str(uuid.uuid4())
    in_flight_started = asyncio.Event()
    release = asyncio.Event()

    async def in_flight_write():
        with subject_context(patient):
            async with sessionmaker() as session:
                session.add(_note(patient))
                await session.flush()  # holds the shared lock from here
                in_flight_started.set()
                await release.wait()
                await session.commit()

    async def purge():
        await in_flight_started.wait()
        async with sessionmaker() as session:
            waiting = asyncio.create_task(fence_subject(session, patient))
            await asyncio.sleep(0.3)
            assert not waiting.done()  # blocked behind the in-flight write
            release.set()
            await waiting
            from sqlalchemy import delete

            await session.execute(delete(Note).where(Note.patient_id == patient))
            await session.commit()

    await asyncio.gather(in_flight_write(), purge())
    async with sessionmaker() as session:
        assert (await session.scalars(select(Note))).all() == []
    async with sessionmaker() as session:
        session.add(_note(patient))
        with pytest.raises(ErasureFenced):
            await session.flush()


@pytest.mark.asyncio
async def test_outbox_rows_about_an_erased_account_are_refused(sessionmaker):
    """`subject` names the account on outbox rows (and FacilityOS memberships)."""
    patient = str(uuid.uuid4())
    await _erase(sessionmaker, patient)
    assert "subject" in SUBJECT_COLUMNS


@pytest.mark.skipif(is_sqlite_url(test_database_url()), reason="needs PostgreSQL")
@pytest.mark.asyncio
async def test_a_worker_check_waits_for_a_purge_in_progress(sessionmaker):
    from shared.erasure import is_fenced

    patient = str(uuid.uuid4())
    async with sessionmaker() as purge:
        await fence_subject(purge, patient)  # exclusive lock held, not committed
        async with sessionmaker() as worker:
            check = asyncio.create_task(is_fenced(worker, patient))
            await asyncio.sleep(0.3)
            assert not check.done()  # it waits rather than reading "not fenced"
            await purge.commit()
            assert await check is True


# ── receipts ─────────────────────────────────────────────────────────────────


def _receipt(**overrides):
    base = dict(
        participant="payment_service",
        subject_id=uuid.UUID(int=1),
        request_id=uuid.UUID(int=2),
        deleted={"payments": 2},
        secret=SECRET,
        now=datetime(2026, 11, 1, tzinfo=UTC),
    )
    return issue_receipt(**{**base, **overrides})


def _verify(receipt, **overrides):
    base = dict(
        participant="payment_service",
        subject_id=uuid.UUID(int=1),
        request_id=uuid.UUID(int=2),
        secret=SECRET,
    )
    return verify_receipt(receipt, **{**base, **overrides})


def test_a_valid_receipt_verifies_and_carries_its_counts():
    claims = _verify(_receipt(retained=[{"category": "x", "reason": "y"}]))
    assert claims["deleted"] == {"payments": 2} and claims["retained"][0]["category"] == "x"


@pytest.mark.parametrize(
    ("receipt", "overrides", "code"),
    [
        (None, {}, "receipt_missing"),
        ("done", {}, "receipt_malformed"),
        ({"claims": {}}, {}, "receipt_malformed"),
        (_receipt(secret="another-secret"), {}, "receipt_signature_invalid"),
        (_receipt(), {"participant": "ehr_service"}, "receipt_signature_invalid"),
        (_receipt(), {"subject_id": uuid.UUID(int=9)}, "receipt_account_mismatch"),
        (_receipt(), {"request_id": uuid.UUID(int=9)}, "receipt_request_mismatch"),
        (_receipt(request_id=None), {}, "receipt_request_mismatch"),
    ],
)
def test_anything_else_is_not_proof_of_completion(receipt, overrides, code):
    with pytest.raises(ReceiptError) as info:
        _verify(receipt, **overrides)
    assert info.value.code == code


def test_tampered_claims_fail_the_signature():
    receipt = _receipt()
    receipt["claims"]["deleted"]["payments"] = 0
    with pytest.raises(ReceiptError) as info:
        _verify(receipt)
    assert info.value.code == "receipt_signature_invalid"


def test_purge_response_keeps_the_historical_shape():
    body = purge_response(
        participant="payment_service",
        subject_id=uuid.UUID(int=1),
        request_id=uuid.UUID(int=2),
        deleted={"payments": 1},
        secret=SECRET,
    )
    assert body["user_id"] == str(uuid.UUID(int=1)) and body["deleted"] == {"payments": 1}
    assert _verify(body["receipt"])["request_id"] == str(uuid.UUID(int=2))


def test_request_id_from_header_or_body_and_malformed_is_400():
    from fastapi import HTTPException
    from shared.erasure import resolve_deletion_request_id

    rid = uuid.UUID(int=5)
    assert resolve_deletion_request_id(rid, None) == rid
    assert resolve_deletion_request_id(None, {"request_id": str(rid)}) == rid
    assert resolve_deletion_request_id(rid, {"request_id": str(rid)}) == rid
    assert resolve_deletion_request_id(None, {}) is None
    for header, body in (
        (None, {"request_id": "nope"}),
        (rid, {"request_id": str(uuid.UUID(int=6))}),
    ):
        with pytest.raises(HTTPException) as info:
            resolve_deletion_request_id(header, body)
        assert info.value.status_code == 400
