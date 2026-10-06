"""In-app notices. Delivery or reading is never acknowledgement of the work itself."""

from datetime import datetime

from app.domain.errors import require
from app.domain.escalation import Notification
from app.domain.records import now

from .commands import Commands, Context, public


async def notify(records, source, recipient_id: str, category: str, at, service=None) -> None:
    """Record one notice per member, category and source; a repeat is ignored."""
    if await records.find(
        "notification", recipient_id=recipient_id, category=category, reference_id=source.id
    ):
        return
    await records.save(
        Notification(
            facility_id=source.facility_id,
            recipient_id=recipient_id,
            category=category,
            service=service or source.service,
            reference_kind=source.kind,
            reference_id=source.id,
            created_at=at,
        ),
        new=True,
    )


async def mark_read(c: Context) -> Notification:
    notice = await c.load("notification", c.command.target_id)
    require(notice.recipient_id == c.member.id, "resource_unavailable", 404)
    if notice.read_at is None:
        notice.read_at = c.at
        await c.change(notice)
    return notice


def install(commands: Commands) -> None:
    commands.register("notification.read", mark_read, "notification")


def position(value: str | None):
    if not value:
        return None
    moment, _, id = value.partition("~")
    try:
        return datetime.fromisoformat(moment), id
    except ValueError:
        require(False, "invalid_cursor", 422)


class NotificationQueries:
    def __init__(self, queries):
        self.queries = queries

    async def mine(self, actor, *, unread, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            await uow.check_authority(actor)
            await uow.lock_facility(actor.facility_id)
            member = await uow.records.get("membership", actor.membership_id)
            from app.domain.policies import authorize

            # Not audited as a clinical read: notices carry no patient content.
            authorize(member, actor, "notification.list", now())
            rows = await uow.records.notification_page(
                member.id, unread=unread, after=position(after), limit=limit + 1
            )
            last = rows[limit - 1] if len(rows) > limit else None
            return {
                "items": [public(r) for r in rows[:limit]],
                "next_cursor": f"{last.created_at.isoformat()}~{last.id}" if last else None,
                "unread": await uow.records.count(
                    "notification", recipient_id=member.id, read_at=None
                ),
            }
