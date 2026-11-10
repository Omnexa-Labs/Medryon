from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, Request
from shared.auth import Principal

from app.composition import Workspace, workspace
from app.domain.errors import require
from app.domain.policies import Actor


async def principal(
    request: Request, authorization: Annotated[str | None, Header()] = None
) -> Principal:
    return await request.app.state.principal_dependency(authorization)


async def service_principal(
    request: Request, authorization: Annotated[str | None, Header()] = None
) -> Principal:
    """A platform token that may also be a `typ=service` token (internal routes only;
    wrap in `shared.auth.require_service`)."""
    return await request.app.state.service_principal_dependency(authorization)


@dataclass
class RequestWorkspace:
    actor: Actor
    workspace: Workspace


async def current_workspace(
    request: Request,
    user: Annotated[Principal, Depends(principal)],
    handle: Annotated[str, Header(alias="X-Facility-Context")],
) -> AsyncIterator[RequestWorkspace]:
    services = request.app.state.services
    actor = await services.contexts.resolve(user, handle)
    async with services.tenants.lease(actor.authority_id) as sessions:
        yield RequestWorkspace(
            actor,
            workspace(
                sessions,
                services.signer,
                getattr(services, "eligibility", None),
                getattr(services, "knowledge", None),
            ),
        )


def revision(if_match: str | None) -> int:
    require(if_match is not None, "resource_version_required", 428)
    value = if_match.strip('"')
    require(value.isdigit() and 0 < int(value) < 2**31, "invalid_resource_version", 422)
    return int(value)


def idempotency(key: str) -> str:
    require(
        1 <= len(key) <= 128 and key.isascii() and not any(c.isspace() for c in key),
        "invalid_idempotency_key",
    )
    return key
