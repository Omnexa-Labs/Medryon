"""Bound how often one account may try link codes. Clinical stores are never consulted."""

from datetime import UTC, timedelta

from sqlalchemy import select

from app.domain.errors import require
from app.domain.records import now
from app.infrastructure.persistence.control import LinkAttempt

MAX_ATTEMPTS = 5
WINDOW = timedelta(minutes=15)


class LinkAttempts:
    def __init__(self, sessions):
        self.sessions = sessions

    async def begin(self, subject: str) -> None:
        """Count the attempt before any code is looked up, so parallel guesses all count."""
        async with self.sessions.begin() as session:
            row = await session.scalar(
                select(LinkAttempt).where(LinkAttempt.subject == subject).with_for_update()
            )
            at = now()
            if row is None:
                session.add(LinkAttempt(subject=subject, attempts=1, window_started_at=at))
                return
            started = row.window_started_at
            if started.tzinfo is None:
                started = started.replace(tzinfo=UTC)
            if at - started >= WINDOW:
                row.attempts, row.window_started_at = 1, at
                return
            allowed = row.attempts < MAX_ATTEMPTS
            if allowed:
                row.attempts += 1
        require(allowed, "link_attempts_exceeded", 429)

    async def succeeded(self, subject: str) -> None:
        async with self.sessions.begin() as session:
            row = await session.get(LinkAttempt, subject)
            if row:
                await session.delete(row)
