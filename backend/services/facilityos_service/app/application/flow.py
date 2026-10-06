from app.domain.errors import require
from app.domain.escalation import waiting_class
from app.domain.frontdoor import queue_priority
from app.domain.policies import eligible
from app.domain.records import Encounter, Scope, Visit

from .commands import Commands, Context
from .escalation import settle


async def create_visit(c: Context) -> Visit:
    from .administration import enabled_service

    await enabled_service(c.uow.records, c.actor.facility_id, c.command.payload["service"])
    patient = await c.load("patient", c.command.payload["patient_id"])
    require(patient.record_status == "active", "patient_record_duplicate", 409)
    # A repeated check-in is the same waiting arrival, not a second place in the queue.
    waiting = await c.uow.records.find(
        "visit", patient_id=patient.id, service=c.command.payload["service"], status="registered"
    )
    require(not waiting, "waiting_visit_exists", 409)
    from .scheduling import require_queue_capacity

    await require_queue_capacity(
        c,
        c.command.payload["service"],
        c.command.payload.get("arrival_mode") == "emergency",
        c.command.payload.get("capacity_override", ""),
    )
    visit = Visit(facility_id=patient.facility_id, **c.command.payload)
    visit.queue_priority = queue_priority(visit.arrival_mode, None)
    await c.uow.records.save(visit, new=True)
    return visit


async def take_responsibility(c: Context, visit: Visit, receiver) -> Scope:
    require(visit.status == "registered", "visit_already_assigned", 409)
    eligible(receiver, c.at)
    require(
        receiver.role == "clinician"
        and receiver.service == visit.service
        and "encounter.start" in receiver.privileges,
        "receiver_ineligible",
        403,
    )
    existing = await c.uow.records.find(
        "scope", visit_id=visit.id, service=visit.service, ended_at=None
    )
    require(not existing, "responsibility_already_exists", 409)
    services = await c.uow.records.find(
        "service", facility_id=visit.facility_id, code=visit.service
    )
    limit = services[0].clinician_capacity if services else None
    # The receiver's membership row is locked, so concurrent assignments count in turn.
    if limit is not None and waiting_class(visit) != "emergency":
        require(await c.uow.records.active_load(receiver.id) < limit, "clinician_at_capacity", 409)
    scope = Scope(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        service=visit.service,
        holder_id=receiver.id,
    )
    await c.uow.records.save(scope, new=True)
    visit.status = "active"
    await c.change(visit)
    await settle(c, "visit_waiting", visit.id, "responsibility_accepted")
    return scope


async def assign_visit(c: Context) -> Scope:
    visit = await c.load("visit", c.command.target_id)
    require(visit.status == "registered", "visit_already_assigned", 409)
    receiver = await c.load("membership", c.command.payload["receiver_id"])
    return await take_responsibility(c, visit, receiver)


async def claim_visit(c: Context) -> Scope:
    """A waiting patient is taken by an eligible clinician of the same service."""
    visit = await c.load("visit", c.command.target_id)
    return await take_responsibility(c, visit, c.member)


async def close_visit(c: Context) -> Visit:
    visit = await c.load("visit", c.command.target_id)
    # Accepted responsibility ends through the clinician's disposition instead.
    require(visit.status == "registered", "visit_already_assigned", 409)
    visit.status = c.command.payload["outcome"]
    visit.disposition = c.command.payload["reason"]
    await c.change(visit)
    await settle(c, "visit_waiting", visit.id, "visit_closed")
    return visit


async def start_encounter(c: Context) -> Encounter:
    visit = await c.load("visit", c.command.target_id)
    require(visit.status == "active", "visit_not_active", 409)
    scope = await c.owns(visit.id)
    encounter = Encounter(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        scope_id=scope.id,
        author_id=c.member.id,
    )
    await c.uow.records.save(encounter, new=True)
    return encounter


async def complete_visit(c: Context) -> Visit:
    visit = await c.load("visit", c.command.target_id)
    require(visit.status == "active", "visit_not_active", 409)
    encounters = await c.uow.records.find("encounter", visit_id=visit.id)
    require(
        any(e.status == "signed" for e in encounters)
        and all(e.status in {"signed", "interrupted"} for e in encounters),
        "signed_documentation_required",
        409,
    )
    drafts = await c.uow.records.find("draft", visit_id=visit.id, status="draft")
    require(not drafts, "unsigned_draft_remains", 409)
    # Continuing work retains its named service/individual owner after disposition.
    tasks = await c.uow.records.find("task", visit_id=visit.id)
    for task in tasks:
        if task.required and task.status != "completed":
            owner = await c.load("membership", task.owner_id)
            require(owner.active and bool(task.service), "continuing_work_unowned", 409)
    visit.status = "completed"
    visit.disposition = c.command.payload["disposition"]
    await c.change(visit)
    return visit


def install(commands: Commands) -> None:
    commands.register("visit.create", create_visit)
    commands.register("visit.assign", assign_visit, "visit")
    commands.register("visit.claim", claim_visit, "visit")
    commands.register("visit.close", close_visit, "visit")
    commands.register("encounter.start", start_encounter, "visit", scope_required=True)
    commands.register("visit.complete", complete_visit, "visit", scope_required=True)
