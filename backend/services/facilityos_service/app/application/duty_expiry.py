"""Timer transition for expired local duty/eligibility; no remote transport required."""

from app.domain.policies import CLINICAL_ROLES
from app.domain.records import now

from .administration import retain_coverage
from .commands import Command, Context, digest


async def expire_member(factory, actor):
    async with factory() as uow:
        await uow.check_authority(actor)
        await uow.lock_facility(actor.facility_id, exclusive=True)
        await uow.records.lock_memberships([actor.membership_id])
        member = await uow.records.get("membership", actor.membership_id)
        at = now()
        due = (member.duty_until is not None and member.duty_until <= at) or (
            member.role in CLINICAL_ROLES
            and member.eligible_until is not None
            and member.eligible_until <= at
        )
        if not member.active or not member.on_duty or not due:
            return False
        command = Command("member.expire", f"expiry-{member.id}-{member.version}", {})
        context = Context(uow, actor, member, command, at)
        member.on_duty = False
        member.status_reason = "Duty or professional eligibility expired"
        await retain_coverage(context, member, member.status_reason)
        await context.change(member)
        await uow.commit_effect(
            actor,
            command.action,
            command.key,
            digest({"member": member.id, "version": member.version}),
            member,
            at,
        )
        return True
