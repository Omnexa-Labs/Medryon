from datetime import timedelta

from app.domain.records import now
from app.infrastructure.outbox import publish_one
from app.infrastructure.persistence.models import Outbox
from sqlalchemy import select, update


async def test_outbox_retries_keep_envelope_id_and_do_not_hold_locks(harness):
    h = harness
    await h.command("registrar", "patient.register", {"mrn": "EVENT", "display_name": "Synthetic"})
    sent = []

    async def fail(envelope):
        sent.append(envelope)
        async with h.sessions() as session:
            assert (await session.scalar(select(Outbox))).lease_token is not None
        raise ConnectionError("synthetic unavailable broker")

    assert await publish_one(h.sessions, fail)
    async with h.sessions.begin() as session:
        await session.execute(update(Outbox).values(next_attempt_at=now() - timedelta(seconds=1)))

    async def succeed(envelope):
        sent.append(envelope)

    assert await publish_one(h.sessions, succeed)
    assert sent[0] == sent[1]
    assert sent[0]["id"] == sent[1]["id"]
    assert "display_name" not in str(sent[0])
    async with h.sessions() as session:
        row = await session.scalar(select(Outbox))
        assert row.published_at is not None and row.attempts == 2
