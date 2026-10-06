from app.domain.errors import require
from app.domain.policies import eligible
from app.domain.records import Handoff, Task

from .commands import Commands, Context
from .escalation import settle


async def create_task(c: Context) -> Task:
    visit = await c.load("visit", c.command.target_id)
    require(visit.status in {"active", "completed"}, "visit_not_available", 409)
    # Initial follow-up remains with the accountable author; reassignment uses handoff.
    task = Task(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        owner_id=c.member.id,
        service=c.member.service,
        **c.command.payload,
    )
    await c.uow.records.save(task, new=True)
    return task


async def complete_task(c: Context) -> Task:
    task = await c.load("task", c.command.target_id)
    require(task.owner_id == c.member.id, "resource_unavailable", 404)
    require(task.status != "completed", "task_already_completed", 409)
    task.status = "completed"
    task.completion_evidence = c.command.payload["evidence"]
    task.completed_at = c.at
    await c.change(task)
    await settle(c, "task_overdue", task.id, "task_completed")
    return task


async def offer_handoff(c: Context) -> Handoff:
    scope = await c.load("scope", c.command.target_id)
    require(
        scope.holder_id == c.member.id and scope.ended_at is None, "responsibility_unavailable", 409
    )
    encounters = await c.uow.records.find("encounter", visit_id=scope.visit_id)
    drafts = await c.uow.records.find("draft", visit_id=scope.visit_id, status="draft")
    # This increment has no retained-author completion scope after transfer.
    # Do not orphan an unsigned author-owned record by removing the author's scope.
    require(
        not drafts and all(e.status == "signed" for e in encounters),
        "handoff_documentation_required",
        409,
    )
    receiver = await c.load("membership", c.command.payload["receiver_id"])
    eligible(receiver, c.at)
    require(
        receiver.role == "clinician"
        and receiver.id != c.member.id
        and receiver.service == scope.service
        and "handoff.accept" in receiver.privileges,
        "receiver_ineligible",
        403,
    )
    handoff = Handoff(
        facility_id=scope.facility_id,
        patient_id=scope.patient_id,
        visit_id=scope.visit_id,
        scope_id=scope.id,
        scope_version=scope.version,
        sender_id=c.member.id,
        **c.command.payload,
    )
    await c.uow.records.save(handoff, new=True)
    return handoff


async def accept_handoff(c: Context) -> Handoff:
    handoff = await c.load("handoff", c.command.target_id)
    require(handoff.receiver_id == c.member.id, "resource_unavailable", 404)
    require(handoff.status == "offered", "handoff_not_offered", 409)
    scope = await c.load("scope", handoff.scope_id)
    require(
        scope.version == handoff.scope_version
        and scope.holder_id == handoff.sender_id
        and scope.ended_at is None,
        "responsibility_changed",
        409,
    )
    scope.holder_id = c.member.id
    await c.change(scope)
    # Pending work changes owner in the same transaction; completion evidence is preserved.
    tasks = await c.uow.records.find("task", visit_id=scope.visit_id, owner_id=handoff.sender_id)
    for task in tasks:
        if task.status != "completed":
            task.owner_id = c.member.id
            await c.change(task)
    from .orders import transfer_work

    await transfer_work(c, handoff.sender_id, c.member.id, scope.visit_id)
    handoff.status = "accepted"
    handoff.accepted_at = c.at
    await c.change(handoff)
    return handoff


def install(commands: Commands) -> None:
    commands.register("task.create", create_task, "visit", scope_required=True)
    commands.register("task.complete", complete_task, "task")
    commands.register("handoff.offer", offer_handoff, "scope", scope_required=True)
    commands.register("handoff.accept", accept_handoff, "handoff")
