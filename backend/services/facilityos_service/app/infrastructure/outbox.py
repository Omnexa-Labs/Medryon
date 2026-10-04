"""Claim/send/finish: no broker I/O inside domain transactions or row locks."""

from datetime import timedelta

from sqlalchemy import or_, select, update

from app.domain.records import identifier, now
from app.infrastructure.persistence.models import Outbox


async def publish_one(sessions, publish) -> bool:
    token = identifier()
    at = now()
    async with sessions.begin() as session:
        row = (
            await session.scalars(
                select(Outbox)
                .where(
                    Outbox.published_at.is_(None),
                    Outbox.next_attempt_at <= at,
                    or_(Outbox.leased_until.is_(None), Outbox.leased_until <= at),
                )
                .order_by(Outbox.next_attempt_at, Outbox.id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
        ).first()
        if row is None:
            return False
        row.lease_token = token
        row.leased_until = at + timedelta(seconds=60)
        row.attempts += 1
        event_id, envelope, attempts = row.id, dict(row.envelope), row.attempts
    try:
        await publish(envelope)
    except Exception:
        async with sessions.begin() as session:
            await session.execute(
                update(Outbox)
                .where(Outbox.id == event_id, Outbox.lease_token == token)
                .values(
                    lease_token=None,
                    leased_until=None,
                    next_attempt_at=now() + timedelta(seconds=min(300, 2 ** min(attempts, 8))),
                )
            )
    else:
        async with sessions.begin() as session:
            await session.execute(
                update(Outbox)
                .where(Outbox.id == event_id, Outbox.lease_token == token)
                .values(published_at=now(), lease_token=None, leased_until=None)
            )
    return True
