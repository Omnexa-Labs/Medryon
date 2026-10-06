"""Overdue waiting and continuing work raised to its service; ownership never moves here."""

from datetime import datetime, timedelta

from app.domain.errors import require
from app.domain.escalation import Escalation, task_due, waiting_due
from app.domain.records import now

from .commands import Commands, Context, digest, public
from .notifications import notify
from .queries import Queries

MAX_RECIPIENTS = 50
# The worker beats about once a second; this long without one means timers are not running.
TIMER_STALE_SECONDS = 120


async def timers(uow) -> dict:
    """Whether escalation timers are running. Without them nothing new is raised."""
    last = await uow.heartbeat("timers")
    running = last is not None and (now() - last).total_seconds() < TIMER_STALE_SECONDS
    return {"running": running, "last_beat_at": last}


SUBJECTS = {
    "visit_waiting": "visit",
    "task_overdue": "task",
    "result_unacknowledged": "result_review",
}


async def announce(records, escalation, extra, at, category="escalation_opened") -> None:
    """Tell on-duty clinical staff of the service, and the accountable owner, to look."""
    staff = await records.find(
        "membership",
        facility_id=escalation.facility_id,
        service=escalation.service,
        active=True,
        on_duty=True,
    )
    recipients = [m.id for m in staff if m.role in ("clinician", "nurse")][:MAX_RECIPIENTS]
    for recipient in dict.fromkeys([*recipients, *extra]):
        await notify(records, escalation, recipient, category, at)


async def open_escalation(factory, actor, subject_kind: str, subject_id: str) -> bool:
    """Timer transition. The condition is rechecked under the patient lock before it is recorded."""
    kind = SUBJECTS[subject_kind]
    async with factory() as uow:
        await uow.check_authority(actor)
        await uow.lock_facility(actor.facility_id)
        subject = await uow.records.get(kind, subject_id)
        require(subject.facility_id == actor.facility_id, "resource_unavailable", 404)
        await uow.lock_patient(subject.patient_id, actor.facility_id)
        subject = await uow.records.get(kind, subject_id)
        due_at, minutes = None, None
        if kind == "task":
            due_at = task_due(subject)
        elif kind == "result_review":
            # A result nobody acknowledged within the time the requesting service configured.
            services = await uow.records.find(
                "service", facility_id=actor.facility_id, code=subject.service
            )
            minutes = services[0].result_limit_minutes if services else None
            if subject.status == "open" and minutes:
                due_at = subject.created_at + timedelta(minutes=minutes)
        else:
            services = await uow.records.find(
                "service", facility_id=actor.facility_id, code=subject.service, active=True
            )
            due_at, minutes = (
                waiting_due(subject, services[0].waiting_limits) if services else None
            ) or (None, None)
        at = now()
        if due_at is None or due_at > at:
            return False
        if await uow.records.find("escalation", subject_kind=subject_kind, subject_id=subject_id):
            return False
        escalation = Escalation(
            facility_id=actor.facility_id,
            patient_id=subject.patient_id,
            visit_id=subject.id if kind == "visit" else subject.visit_id,
            service=subject.service,
            subject_kind=subject_kind,
            subject_id=subject_id,
            due_at=due_at,
            limit_minutes=minutes,
            opened_at=at,
        )
        await uow.records.save(escalation, new=True)
        await announce(uow.records, escalation, [] if kind == "visit" else [subject.owner_id], at)
        await uow.commit_effect(
            actor,
            "escalation.open",
            f"{subject_kind}-{subject_id}",
            digest({"subject": subject_id, "kind": subject_kind, "due_at": due_at}),
            escalation,
            at,
        )
        return True


async def raise_escalation(factory, actor, escalation_id: str) -> bool:
    """Timer transition: nobody acknowledged in the configured time, so raise it further."""
    async with factory() as uow:
        await uow.check_authority(actor)
        await uow.lock_facility(actor.facility_id)
        escalation = await uow.records.get("escalation", escalation_id)
        require(escalation.facility_id == actor.facility_id, "resource_unavailable", 404)
        await uow.lock_patient(escalation.patient_id, actor.facility_id)
        escalation = await uow.records.get("escalation", escalation_id)
        services = await uow.records.find(
            "service", facility_id=actor.facility_id, code=escalation.service
        )
        minutes = services[0].escalation_after_minutes if services else None
        at = now()
        if (
            escalation.status != "open"
            or escalation.level != 1
            or escalation.acknowledged_at is not None
            or not minutes
            or (at - escalation.opened_at).total_seconds() < minutes * 60
        ):
            return False
        lead = None
        if services[0].escalation_lead_id:
            lead = await uow.records.get("membership", services[0].escalation_lead_id)
        # A lead who cannot currently act is not a destination; administration is told instead.
        routed = lead is not None and lead.active and lead.service == escalation.service
        escalation.level, escalation.escalated_at = 2, at
        escalation.escalated_to = lead.id if routed else None
        escalation.version += 1
        await uow.records.save(escalation)
        if routed:
            await notify(uow.records, escalation, lead.id, "escalation_raised", at)
        else:
            for admin in await uow.records.find(
                "membership", facility_id=actor.facility_id, role="administrator", active=True
            ):
                await notify(uow.records, escalation, admin.id, "escalation_unrouted", at)
        await uow.commit_effect(
            actor,
            "escalation.raise",
            f"raise-{escalation.id}",
            digest({"escalation": escalation.id, "level": 2}),
            escalation,
            at,
        )
        return True


async def settle(c: Context, subject_kind: str, subject_id: str, resolution: str) -> None:
    """Close the escalation in the transaction that ends the overdue condition."""
    for escalation in await c.uow.records.find(
        "escalation", subject_kind=subject_kind, subject_id=subject_id, status="open"
    ):
        escalation.status, escalation.resolved_at = "resolved", c.at
        escalation.resolution = resolution
        await c.change(escalation)


async def acknowledge(c: Context) -> Escalation:
    """A named member records that they have seen it. This is not acceptance of the work."""
    escalation = await c.load("escalation", c.command.target_id)
    require(escalation.status == "open", "escalation_resolved", 409)
    require(escalation.acknowledged_by is None, "escalation_already_acknowledged", 409)
    escalation.acknowledged_by, escalation.acknowledged_at = c.member.id, c.at
    escalation.acknowledgement_note = c.command.payload["note"]
    await c.change(escalation)
    return escalation


def install(commands: Commands) -> None:
    commands.register("escalation.acknowledge", acknowledge, "escalation")


def position(value: str | None):
    if not value:
        return None
    moment, _, id = value.partition("~")
    try:
        return datetime.fromisoformat(moment), id
    except ValueError:
        require(False, "invalid_cursor", 422)


class EscalationQueries:
    def __init__(self, queries: Queries):
        self.queries = queries

    async def inbox(self, actor, *, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            member = await self.queries.prepare(uow, actor, "inbox.read")
            rows = await uow.records.escalation_page(
                actor.facility_id, service=member.service, after=position(after), limit=limit + 1
            )
            names = {}

            async def name(id):
                if id and id not in names:
                    names[id] = (await uow.records.get("membership", id)).display_name
                return names.get(id)

            items = []
            for row in rows[:limit]:
                patient = await uow.records.get("patient", row.patient_id)
                item = {
                    **public(row),
                    "acknowledged_by_name": await name(row.acknowledged_by),
                    "escalated_to_name": await name(row.escalated_to),
                    "patient": {"id": patient.id, "mrn": patient.mrn},
                    "visit": None,
                    "task": None,
                    "review": None,
                }
                if row.subject_kind == "result_unacknowledged":
                    # A colleague sees that a result waits and who owns it, never its values.
                    review = await uow.records.get("result_review", row.subject_id)
                    item["review"] = {
                        "id": review.id,
                        "version": review.version,
                        "critical": review.critical,
                        "owner_name": await name(review.owner_id),
                        "mine": review.owner_id == member.id,
                    }
                elif row.subject_kind == "visit_waiting":
                    # The same waiting projection this service already reads in its queue.
                    visit = await uow.records.get("visit", row.subject_id)
                    item["patient"]["display_name"] = patient.display_name
                    item["visit"] = {
                        "id": visit.id,
                        "acuity": visit.acuity,
                        "arrival_mode": visit.arrival_mode,
                        "registered_at": visit.registered_at,
                    }
                else:
                    # Enough to reach the accountable owner; no task or chart content.
                    task = await uow.records.get("task", row.subject_id)
                    item["task"] = {
                        "id": task.id,
                        "due_at": task.due_at,
                        "owner_name": await name(task.owner_id),
                        "mine": task.owner_id == member.id,
                    }
                items.append(item)
            last = rows[limit - 1] if len(rows) > limit else None
            return {
                "items": items,
                "next_cursor": f"{last.due_at.isoformat()}~{last.id}" if last else None,
                "timers": await timers(uow),
            }

    async def summary(self, actor) -> dict:
        """Counts for administration, so an unseen service inbox is visible without patient data."""
        async with self.queries.uow_factory() as uow:
            await self.queries.prepare(uow, actor, "workforce.read")
            return {
                "timers": await timers(uow),
                "items": [
                    {
                        "service": service,
                        "open": total,
                        "unacknowledged": total - acknowledged,
                        "oldest_due_at": oldest,
                        "raised": raised,
                        # Raised with no service lead able to receive it.
                        "unrouted": unrouted,
                    }
                    for service, total, acknowledged, oldest, raised, unrouted in (
                        await uow.records.escalation_counts(actor.facility_id)
                    )
                ],
            }
