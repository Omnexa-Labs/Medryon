"""Account deletion fan-out target: `POST /internal/accounts/{user_id}/purge`.

user_service's deletion executor only (platform service token). Never mapped by the
gateway. The rules are in `app/application/erasure.py`.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from shared.auth import Principal, require_service
from shared.erasure import deletion_request_id, purge_response

from app.application.erasure import RETAINED, ErasureIncomplete
from app.composition import account_erasure

from .dependencies import service_principal

router = APIRouter(prefix="/internal", tags=["internal"])
DeletionCaller = require_service("user_service", principal_dep=service_principal)


@router.post("/accounts/{user_id}/purge")
async def purge(
    user_id: UUID,
    request: Request,
    _caller: Annotated[Principal, Depends(DeletionCaller)],
    request_id: Annotated[UUID | None, Depends(deletion_request_id)],
):
    """Fence the account in the control store and every clinical store, delete its
    own rows and de-identify its memberships, and answer a signed receipt for this
    deletion request. A clinical store that cannot be erased is a 503
    `PURGE_INCOMPLETE` without a receipt (user_service retries; the purge is
    idempotent)."""
    services = request.app.state.services
    try:
        deleted = await account_erasure(services).run(
            str(user_id), str(request_id) if request_id else None
        )
    except ErasureIncomplete:
        return JSONResponse(
            status_code=503,
            content={
                "code": "PURGE_INCOMPLETE",
                "message": "a clinical store could not be purged; retry later",
            },
        )
    return purge_response(
        participant="facilityos_service",
        subject_id=user_id,
        request_id=request_id,
        deleted=deleted,
        retained=RETAINED,
        secret=request.app.state.receipt_secret,
    )
