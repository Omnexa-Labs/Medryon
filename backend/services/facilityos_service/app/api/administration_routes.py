from uuid import UUID

from fastapi import APIRouter

from .administration_schemas import (
    DutyInput,
    FacilityInput,
    InviteInput,
    PrivilegeInput,
    RespondInput,
    ReviewInput,
    ServiceInput,
    ServiceUpdate,
    StatusInput,
    UnitInput,
    UnitUpdate,
)
from .routes import Current, Key, Limit, Match, run

router = APIRouter(prefix="/v1/facilityos", tags=["Facility administration"])


@router.get("/administration/configuration")
async def configuration(current: Current):
    return await current.workspace.administration.configuration(current.actor)


@router.patch("/administration/facilities/{id}")
async def configure(id: UUID, body: FacilityInput, current: Current, key: Key, match: Match = None):
    return await run(current, "facility.configure", key, body, id, match)


@router.post("/administration/units", status_code=201)
async def create_unit(body: UnitInput, current: Current, key: Key):
    return await run(current, "unit.create", key, body)


@router.patch("/administration/units/{id}")
async def update_unit(id: UUID, body: UnitUpdate, current: Current, key: Key, match: Match = None):
    return await run(current, "unit.update", key, body, id, match)


@router.post("/administration/services", status_code=201)
async def create_service(body: ServiceInput, current: Current, key: Key):
    return await run(current, "service.create", key, body)


@router.patch("/administration/services/{id}")
async def update_service(
    id: UUID, body: ServiceUpdate, current: Current, key: Key, match: Match = None
):
    return await run(current, "service.update", key, body, id, match)


@router.get("/administration/members")
async def members(current: Current, after: UUID | None = None, limit: Limit = 30):
    return await current.workspace.administration.staff(
        current.actor, after=str(after) if after else None, limit=limit
    )


@router.get("/administration/members/{id}")
async def member(id: UUID, current: Current, after: UUID | None = None, limit: Limit = 30):
    return await current.workspace.administration.detail(
        current.actor, str(id), after=str(after) if after else None, limit=limit
    )


@router.post("/administration/members", status_code=201)
async def invite(body: InviteInput, current: Current, key: Key):
    return await run(current, "member.invite", key, body)


@router.post("/members/{id}/respond")
async def respond(id: UUID, body: RespondInput, current: Current, key: Key, match: Match = None):
    return await run(current, "member.respond", key, body, id, match)


@router.post("/administration/members/{id}/status")
async def status(id: UUID, body: StatusInput, current: Current, key: Key, match: Match = None):
    return await run(current, "member.status", key, body, id, match)


@router.post("/administration/members/{id}/privileges")
async def privileges(
    id: UUID, body: PrivilegeInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "member.privileges", key, body, id, match)


@router.post("/administration/members/{id}/duty")
async def duty(id: UUID, body: DutyInput, current: Current, key: Key, match: Match = None):
    return await run(current, "member.duty", key, body, id, match)


@router.post("/administration/members/{id}/reviews", status_code=201)
async def review(id: UUID, body: ReviewInput, current: Current, key: Key, match: Match = None):
    return await run(current, "member.review", key, body, id, match)


@router.get("/coverage")
async def coverage(current: Current, after: UUID | None = None, limit: Limit = 30):
    return await current.workspace.administration.coverage(
        current.actor, after=str(after) if after else None, limit=limit
    )


@router.post("/coverage/{id}/accept")
async def accept_coverage(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "coverage.accept", key, id=id, match=match)
