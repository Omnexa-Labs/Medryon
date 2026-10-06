from datetime import timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import AwareDatetime, Field

from app.domain.records import now

from .routes import Current, Cursor, Key, Limit, Match, run
from .schemas import Identifier, Input

router = APIRouter(prefix="/v1/facilityos")
Reason = Annotated[str, Field(min_length=1, max_length=2000)]
Service = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_-]{0,63}$")]


class SessionInput(Input):
    service: Service
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    capacity: Annotated[int, Field(ge=1, le=500)]
    clinician_id: Identifier | None = None
    note: Annotated[str, Field(max_length=2000)] = ""


class SessionUpdate(Input):
    capacity: Annotated[int, Field(ge=1, le=500)]
    status: Literal["open", "closed"]
    note: Annotated[str, Field(max_length=2000)]


class BookInput(Input):
    patient_id: Identifier
    session_id: Identifier
    reason: Reason


class ReasonInput(Input):
    reason: Reason


class RescheduleInput(ReasonInput):
    session_id: Identifier


class RouteInput(ReasonInput):
    to_service: Service
    capacity_override: Annotated[str, Field(max_length=2000)] = ""


@router.get("/sessions")
async def sessions(
    current: Current,
    service: Annotated[str | None, Query(min_length=1, max_length=64)] = None,
    starting: AwareDatetime | None = None,
    after: Cursor = None,
    limit: Limit = 30,
):
    return await current.workspace.scheduling.sessions(
        current.actor,
        service=service,
        # Sessions still running count as available to check in.
        starting=starting or now() - timedelta(hours=12),
        after=after,
        limit=limit,
    )


@router.post("/sessions", status_code=201)
async def create_session(body: SessionInput, current: Current, key: Key):
    return await run(current, "session.create", key, body)


@router.patch("/sessions/{id}")
async def update_session(
    id: UUID, body: SessionUpdate, current: Current, key: Key, match: Match = None
):
    return await run(current, "session.update", key, body, id, match)


@router.get("/sessions/{id}/appointments")
async def session_appointments(
    id: UUID, current: Current, after: UUID | None = None, limit: Limit = 30
):
    return await current.workspace.scheduling.session_appointments(
        current.actor, str(id), after=str(after) if after else None, limit=limit
    )


@router.get("/patients/{id}/appointments")
async def patient_appointments(
    id: UUID, current: Current, after: UUID | None = None, limit: Limit = 30
):
    return await current.workspace.scheduling.patient_appointments(
        current.actor, str(id), after=str(after) if after else None, limit=limit
    )


@router.post("/appointments", status_code=201)
async def book(body: BookInput, current: Current, key: Key):
    return await run(current, "appointment.book", key, body)


@router.post("/appointments/{id}/cancel")
async def cancel(id: UUID, body: ReasonInput, current: Current, key: Key, match: Match = None):
    return await run(current, "appointment.cancel", key, body, id, match)


@router.post("/appointments/{id}/no-show")
async def no_show(id: UUID, body: ReasonInput, current: Current, key: Key, match: Match = None):
    return await run(current, "appointment.no_show", key, body, id, match)


@router.post("/appointments/{id}/reschedule", status_code=201)
async def reschedule(
    id: UUID, body: RescheduleInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "appointment.reschedule", key, body, id, match)


@router.post("/appointments/{id}/check-in")
async def check_in(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "appointment.checkin", key, id=id, match=match)


@router.post("/visits/{id}/route", status_code=201)
async def route(id: UUID, body: RouteInput, current: Current, key: Key, match: Match = None):
    return await run(current, "visit.route", key, body, id, match)
