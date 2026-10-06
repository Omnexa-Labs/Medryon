from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, Query, Request
from shared.auth import Principal

from app.application.commands import Command
from app.application.signing import SIGNED

from .dependencies import RequestWorkspace, current_workspace, idempotency, principal, revision
from .schemas import (
    ContextInput,
    DispositionInput,
    EditNoteInput,
    EvidenceInput,
    HandoffInput,
    NoteInput,
    ObservationInput,
    PatientInput,
    ReceiverInput,
    SignInput,
    TaskInput,
    VisitInput,
)

router = APIRouter(prefix="/v1/facilityos")
Current = Annotated[RequestWorkspace, Depends(current_workspace)]
Key = Annotated[str, Header(alias="Idempotency-Key")]
Match = Annotated[str | None, Header(alias="If-Match")]
Limit = Annotated[int, Query(ge=1, le=100)]
# Opaque position returned as next_cursor by an ordered list.
Cursor = Annotated[str | None, Query(max_length=128)]


@router.get("/contexts")
async def list_contexts(request: Request, user: Annotated[Principal, Depends(principal)]):
    return {"items": await request.app.state.services.contexts.grants(user)}


@router.post("/contexts")
async def select_context(
    body: ContextInput, request: Request, user: Annotated[Principal, Depends(principal)]
):
    services = request.app.state.services
    context = await services.contexts.create(user, body.grant_id)
    actor = await services.contexts.resolve(user, context["handle"])
    from app.composition import workspace

    async with services.tenants.lease(actor.authority_id) as sessions:
        context["membership"] = await workspace(sessions, services.signer).queries.identity(actor)
    return context


async def run(current, action, key, body=None, id=None, match=None):
    command = Command(
        action,
        idempotency(key),
        body.model_dump() if body else {},
        str(id) if id else None,
        revision(match) if id else None,
    )
    runner = current.workspace.signing if action in SIGNED else current.workspace.commands
    return await runner.execute(current.actor, command)


@router.get("/patients")
async def patients(current: Current, after: UUID | None = None, limit: Limit = 30):
    return await current.workspace.queries.patients(
        current.actor, after=str(after) if after else None, limit=limit
    )


@router.post("/patients", status_code=201)
async def register_patient(body: PatientInput, current: Current, key: Key):
    return await run(current, "patient.register", key, body)


@router.get("/patients/{id}/chart")
async def chart(id: UUID, current: Current, visit: UUID | None = None):
    return await current.workspace.queries.chart(
        current.actor, str(id), str(visit) if visit else None
    )


@router.get("/patients/{id}/visits")
async def patient_visits(id: UUID, current: Current, after: Cursor = None, limit: Limit = 30):
    return await current.workspace.queries.visits(current.actor, str(id), after=after, limit=limit)


@router.get("/workforce")
async def workforce(
    current: Current,
    service: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
    after: UUID | None = None,
    limit: Limit = 100,
):
    return await current.workspace.queries.roster(
        current.actor, service=service, after=str(after) if after else None, limit=limit
    )


@router.post("/visits", status_code=201)
async def create_visit(body: VisitInput, current: Current, key: Key):
    return await run(current, "visit.create", key, body)


@router.post("/visits/{id}/assign")
async def assign(id: UUID, body: ReceiverInput, current: Current, key: Key, match: Match = None):
    return await run(current, "visit.assign", key, body, id, match)


@router.post("/visits/{id}/observations", status_code=201)
async def observation(
    id: UUID, body: ObservationInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "observation.record", key, body, id, match)


@router.post("/visits/{id}/encounters", status_code=201)
async def encounter(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "encounter.start", key, id=id, match=match)


@router.post("/encounters/{id}/notes", status_code=201)
async def note(id: UUID, body: NoteInput, current: Current, key: Key, match: Match = None):
    return await run(current, "note.edit", key, body, id, match)


@router.patch("/notes/{id}")
async def edit_note(id: UUID, body: EditNoteInput, current: Current, key: Key, match: Match = None):
    return await run(current, "note.update", key, body, id, match)


@router.post("/notes/{id}/sign-intents", status_code=201)
async def freeze_note(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "note.freeze", key, id=id, match=match)


@router.post("/sign-intents/{id}/finalize")
async def sign_note(id: UUID, body: SignInput, current: Current, key: Key, match: Match = None):
    return await run(current, "note.sign", key, body, id, match)


@router.post("/visits/{id}/tasks", status_code=201)
async def task(id: UUID, body: TaskInput, current: Current, key: Key, match: Match = None):
    return await run(current, "task.create", key, body, id, match)


@router.post("/tasks/{id}/complete")
async def complete_task(
    id: UUID, body: EvidenceInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "task.complete", key, body, id, match)


@router.get("/my-work")
async def work(current: Current, after: UUID | None = None, limit: Limit = 30):
    return await current.workspace.queries.work(
        current.actor, after=str(after) if after else None, limit=limit
    )


@router.post("/responsibility-scopes/{id}/handoffs", status_code=201)
async def offer_handoff(
    id: UUID, body: HandoffInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "handoff.offer", key, body, id, match)


@router.post("/handoffs/{id}/accept")
async def accept_handoff(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "handoff.accept", key, id=id, match=match)


@router.post("/visits/{id}/complete")
async def complete_visit(
    id: UUID, body: DispositionInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "visit.complete", key, body, id, match)


@router.get("/operations/{id}")
async def operation(id: UUID, current: Current):
    return await current.workspace.queries.operation(current.actor, str(id))
