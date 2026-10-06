from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from .frontdoor_schemas import (
    CloseInput,
    CorrectInput,
    MatchInput,
    ResolveInput,
    RetireInput,
    SearchInput,
    TriageInput,
)
from .routes import Current, Key, Limit, Match, run
from .schemas import IdentifierInput

router = APIRouter(prefix="/v1/facilityos")


# Names and identifiers travel in a request body, never in a logged URL.
@router.post("/patients/search")
async def search(body: SearchInput, current: Current):
    return await current.workspace.frontdoor.search(
        current.actor, body.query, after=body.after, limit=body.limit
    )


@router.post("/patients/matches")
async def matches(body: MatchInput, current: Current):
    return await current.workspace.frontdoor.matches(current.actor, body.model_dump())


@router.get("/patients/{id}/identity")
async def identity(id: UUID, current: Current):
    return await current.workspace.frontdoor.identity(current.actor, str(id))


@router.post("/patients/{id}/identifiers", status_code=201)
async def identify(
    id: UUID, body: IdentifierInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "patient.identify", key, body, id, match)


@router.post("/patients/{id}/demographics", status_code=201)
async def correct(id: UUID, body: CorrectInput, current: Current, key: Key, match: Match = None):
    return await run(current, "patient.correct", key, body, id, match)


@router.post("/patient-identifiers/{id}/retire")
async def retire(id: UUID, body: RetireInput, current: Current, key: Key, match: Match = None):
    return await run(current, "identifier.retire", key, body, id, match)


@router.post("/identity-reviews/{id}/resolve")
async def resolve(id: UUID, body: ResolveInput, current: Current, key: Key, match: Match = None):
    return await run(current, "identity.resolve", key, body, id, match)


@router.get("/queue")
async def queue(
    current: Current,
    service: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
    after: Annotated[str | None, Query(max_length=128)] = None,
    limit: Limit = 30,
):
    return await current.workspace.frontdoor.queue(
        current.actor, service=service, after=after, limit=limit
    )


@router.post("/visits/{id}/triage", status_code=201)
async def triage(id: UUID, body: TriageInput, current: Current, key: Key, match: Match = None):
    return await run(current, "triage.record", key, body, id, match)


@router.post("/visits/{id}/claim")
async def claim(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "visit.claim", key, id=id, match=match)


@router.post("/visits/{id}/close")
async def close(id: UUID, body: CloseInput, current: Current, key: Key, match: Match = None):
    return await run(current, "visit.close", key, body, id, match)
