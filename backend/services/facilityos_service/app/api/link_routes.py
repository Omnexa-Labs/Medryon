"""MedAPP account links: staff start and end them; the account holder confirms or revokes."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from shared.auth import Principal

from app.domain.errors import require

from .dependencies import principal
from .routes import Current, Key, Match, run
from .schemas import Input

router = APIRouter(prefix="/v1/facilityos")
Holder = Annotated[Principal, Depends(principal)]


class EndInput(Input):
    reason: Annotated[str, Field(min_length=1, max_length=2000)]


class ConfirmInput(Input):
    code: Annotated[str, Field(min_length=10, max_length=16)]


@router.post("/patients/{id}/medapp-link", status_code=201)
async def request_link(id: UUID, current: Current, key: Key, match: Match = None):
    return await run(current, "link.request", key, id=id, match=match)


@router.post("/patient-links/{id}/end")
async def end_link(id: UUID, body: EndInput, current: Current, key: Key, match: Match = None):
    return await run(current, "link.end", key, body, id, match)


async def tenants(request: Request):
    """Each operator-configured clinical authority; a caller never names a database."""
    from app.composition import workspace

    services = request.app.state.services
    for authority_id in services.authorities:
        async with services.tenants.lease(authority_id) as sessions:
            yield authority_id, workspace(sessions, services.signer).links


@router.post("/me/links/confirm")
async def confirm(body: ConfirmInput, request: Request, holder: Holder):
    attempts = request.app.state.services.link_attempts
    await attempts.begin(holder.subject)
    async for authority_id, links in tenants(request):
        if link := await links.confirm(authority_id, holder.subject, body.code):
            await attempts.succeeded(holder.subject)
            return link
    require(False, "link_code_unavailable", 409)


@router.get("/me/links")
async def mine(request: Request, holder: Holder):
    items = []
    async for _, links in tenants(request):
        items += await links.mine(holder.subject)
    return {"items": items}


@router.post("/me/links/{id}/revoke")
async def revoke(id: UUID, request: Request, holder: Holder):
    async for authority_id, links in tenants(request):
        if await links.revoke(authority_id, holder.subject, str(id)):
            return {"status": "ended"}
    require(False, "resource_unavailable", 404)
