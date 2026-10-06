"""Bounded overdue candidates; the application transition rechecks each under locks."""

from datetime import timedelta

from sqlalchemy import and_, or_, select

from app.application.escalation import open_escalation, raise_escalation
from app.domain.escalation import WAITING_CLASSES
from app.domain.policies import Actor
from app.domain.records import now

from .persistence.administration_models import ServiceRow
from .persistence.escalation_models import EscalationRow
from .persistence.models import Authority, TaskRow, VisitRow
from .persistence.order_models import ResultReviewRow
from .persistence.uow import SqlUnitOfWork


def waiting_condition(name):
    untriaged = VisitRow.acuity.is_(None)
    if name == "untriaged":
        return and_(untriaged, VisitRow.arrival_mode != "emergency")
    if name == "emergency":
        return or_(
            VisitRow.acuity == "emergency", and_(untriaged, VisitRow.arrival_mode == "emergency")
        )
    return VisitRow.acuity == name


def unescalated(kind, column):
    return ~(
        select(EscalationRow.id)
        .where(EscalationRow.subject_kind == kind, EscalationRow.subject_id == column)
        .exists()
    )


async def escalate_overdue(sessions, authority_id, *, batch=100):
    async with sessions() as session:
        authority = await session.get(Authority, authority_id)
        if not authority or not authority.active:
            return 0
        epoch, at = authority.epoch, now()
        breaches = [
            and_(
                VisitRow.facility_id == service.facility_id,
                VisitRow.service == service.code,
                waiting_condition(name),
                VisitRow.registered_at <= at - timedelta(minutes=service.waiting_limits[name]),
            )
            for service in await session.scalars(
                select(ServiceRow).where(ServiceRow.active.is_(True))
            )
            for name in WAITING_CLASSES
            if service.waiting_limits.get(name)
        ]
        due = []
        if breaches:
            rows = await session.execute(
                select(VisitRow.id, VisitRow.facility_id)
                .where(
                    VisitRow.status == "registered",
                    or_(*breaches),
                    unescalated("visit_waiting", VisitRow.id),
                )
                .order_by(VisitRow.registered_at, VisitRow.id)
                .limit(batch)
            )
            due += [("visit_waiting", *row) for row in rows]
        rows = await session.execute(
            select(TaskRow.id, TaskRow.facility_id)
            .where(
                TaskRow.required.is_(True),
                TaskRow.status != "completed",
                TaskRow.due_at <= at,
                unescalated("task_overdue", TaskRow.id),
            )
            .order_by(TaskRow.due_at, TaskRow.id)
            .limit(batch)
        )
        due += [("task_overdue", *row) for row in rows]
        waits = [
            and_(
                ResultReviewRow.facility_id == service.facility_id,
                ResultReviewRow.service == service.code,
                ResultReviewRow.created_at <= at - timedelta(minutes=service.result_limit_minutes),
            )
            for service in await session.scalars(
                select(ServiceRow).where(ServiceRow.result_limit_minutes.is_not(None))
            )
        ]
        if waits:
            rows = await session.execute(
                select(ResultReviewRow.id, ResultReviewRow.facility_id)
                .where(
                    ResultReviewRow.status == "open",
                    or_(*waits),
                    unescalated("result_unacknowledged", ResultReviewRow.id),
                )
                .order_by(ResultReviewRow.created_at, ResultReviewRow.id)
                .limit(batch)
            )
            due += [("result_unacknowledged", *row) for row in rows]
    count = 0
    for kind, id, facility_id in due:
        actor = Actor(
            "system:facilityos-escalation", "system", facility_id, authority_id, epoch, "escalation"
        )
        count += bool(await open_escalation(lambda: SqlUnitOfWork(sessions), actor, kind, id))
    return count


async def raise_unacknowledged(sessions, authority_id, *, batch=100):
    """Open escalations nobody acknowledged within the service's configured time."""
    async with sessions() as session:
        authority = await session.get(Authority, authority_id)
        if not authority or not authority.active:
            return 0
        epoch, at = authority.epoch, now()
        overdue = [
            and_(
                EscalationRow.facility_id == service.facility_id,
                EscalationRow.service == service.code,
                EscalationRow.opened_at <= at - timedelta(minutes=service.escalation_after_minutes),
            )
            for service in await session.scalars(
                select(ServiceRow).where(ServiceRow.escalation_after_minutes.is_not(None))
            )
        ]
        if not overdue:
            return 0
        rows = (
            await session.execute(
                select(EscalationRow.id, EscalationRow.facility_id)
                .where(
                    EscalationRow.status == "open",
                    EscalationRow.level == 1,
                    EscalationRow.acknowledged_at.is_(None),
                    or_(*overdue),
                )
                .order_by(EscalationRow.opened_at, EscalationRow.id)
                .limit(batch)
            )
        ).all()
    count = 0
    for id, facility_id in rows:
        actor = Actor(
            "system:facilityos-escalation", "system", facility_id, authority_id, epoch, "escalation"
        )
        count += bool(await raise_escalation(lambda: SqlUnitOfWork(sessions), actor, id))
    return count
