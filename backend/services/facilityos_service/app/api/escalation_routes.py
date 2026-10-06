from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query
from pydantic import Field

from .routes import Current, Cursor, Key, Limit, Match, run
from .schemas import Input

router = APIRouter(prefix="/v1/facilityos")


class AcknowledgeInput(Input):
    note: Annotated[str, Field(min_length=1, max_length=2000)]


@router.get("/service-inbox")
async def inbox(current: Current, after: Cursor = None, limit: Limit = 30):
    return await current.workspace.escalation.inbox(current.actor, after=after, limit=limit)


@router.post("/escalations/{id}/acknowledge")
async def acknowledge(
    id: UUID, body: AcknowledgeInput, current: Current, key: Key, match: Match = None
):
    return await run(current, "escalation.acknowledge", key, body, id, match)


@router.get("/administration/escalations")
async def summary(current: Current):
    return await current.workspace.escalation.summary(current.actor)


@router.get("/notifications")
async def notifications(
    current: Current,
    unread: Annotated[bool, Query()] = False,
    after: Cursor = None,
    limit: Limit = 30,
):
    return await current.workspace.notifications.mine(
        current.actor, unread=unread, after=after, limit=limit
    )


@router.post("/notifications/{id}/read")
async def read_notification(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "notification.read", key, id=id, match=match)
