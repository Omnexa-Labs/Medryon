"""The worker records that its timers ran, so a stopped worker is visible."""

from app.domain.records import now

from .persistence.operations_models import HeartbeatRow

TIMERS = "timers"


async def beat(sessions, component: str = TIMERS) -> None:
    async with sessions.begin() as session:
        row = await session.get(HeartbeatRow, component)
        if row:
            row.beat_at = now()
        else:
            session.add(HeartbeatRow(component=component, beat_at=now()))
