"""Bounded expiry candidates; application transition rechecks each under locks."""

from sqlalchemy import and_, or_, select

from app.application.duty_expiry import expire_member
from app.domain.policies import CLINICAL_ROLES, Actor
from app.domain.records import now

from .persistence.models import Authority, MembershipRow
from .persistence.uow import SqlUnitOfWork


async def expire_due_members(sessions, authority_id):
    async with sessions() as session:
        authority = await session.get(Authority, authority_id)
        if not authority or not authority.active:
            return 0
        epoch = authority.epoch
        at = now()
        rows = (
            await session.execute(
                select(MembershipRow.id, MembershipRow.facility_id)
                .where(
                    MembershipRow.active.is_(True),
                    MembershipRow.on_duty.is_(True),
                    or_(
                        MembershipRow.duty_until <= at,
                        and_(
                            MembershipRow.role.in_(sorted(CLINICAL_ROLES)),
                            MembershipRow.eligible_until <= at,
                        ),
                    ),
                )
                .order_by(MembershipRow.id)
                .limit(100)
            )
        ).all()
    count = 0
    for id, facility_id in rows:
        actor = Actor(
            "system:facilityos-duty", id, facility_id, authority_id, epoch, "workforce_maintenance"
        )
        count += bool(await expire_member(lambda: SqlUnitOfWork(sessions), actor))
    return count
