"""Deletion completion receipts: what a participant proves when it says "done".

user_service's deletion executor used to count any 2xx — or a 404 — as a
participant having forgotten an account, so a missing route, a proxy's error
page or a service deployed without its purge router all looked like success.
Now a participant's completion is an explicit receipt in its response body:

    {"receipt": {"claims": {...}, "signature": "<hex>"}}

`claims` name the participant, the account (`subject_id`) and the deletion
request (`request_id`), state `completed`, and carry the per-category counts
it deleted, what it deliberately retained (category + reason, never content)
and external stores it cleared. The signature is HMAC-SHA256 over the
canonical claims with a key derived for THAT participant
(`HMAC(secret, "medapp.deletion-receipt.v1:<participant>")`), so a receipt
cannot be produced by anything that does not hold the platform secret, nor
replayed for another participant, account or request.

The root secret is the platform's shared service-token secret (every service
already holds it to accept user_service's purge call). That authenticates the
receipt to the same level as the service token that requested the purge; it
does not isolate participants from each other — a compromised service could
forge another's receipt. Per-participant keys are the stronger follow-up.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import Header, HTTPException, status

RECEIPT_VERSION = 1
STATE_COMPLETED = "completed"
# Every participant receives the deletion request id in this header (and,
# where it always did, in the JSON body).
REQUEST_ID_HEADER = "X-MedApp-Deletion-Request"


class ReceiptError(ValueError):
    """Why a participant's answer is not proof of completion (`code`)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _key(secret: str, participant: str) -> bytes:
    if not secret:
        raise ReceiptError("receipt_secret_unconfigured")
    return hmac.new(
        secret.encode(),
        f"medapp.deletion-receipt.v{RECEIPT_VERSION}:{participant}".encode(),
        hashlib.sha256,
    ).digest()


def _canonical(claims: dict[str, Any]) -> bytes:
    return json.dumps(claims, sort_keys=True, separators=(",", ":"), default=str).encode()


def _id(value: object) -> str | None:
    if value is None:
        return None
    return str(uuid.UUID(str(value)))


def issue_receipt(
    *,
    participant: str,
    subject_id: object,
    request_id: object | None,
    deleted: dict[str, int],
    secret: str,
    retained: list[dict[str, str]] | None = None,
    external: dict[str, str] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """A signed completion receipt. `retained`: `[{"category", "reason"}]`;
    `external`: `{store: outcome}` for stores outside the service's database."""
    claims = {
        "v": RECEIPT_VERSION,
        "participant": participant,
        "subject_id": _id(subject_id),
        "request_id": _id(request_id),
        "state": STATE_COMPLETED,
        "fenced": True,
        "deleted": {str(k): int(v) for k, v in sorted(deleted.items())},
        "retained": list(retained or []),
        "external": dict(sorted((external or {}).items())),
        "issued_at": (now or datetime.now(UTC)).astimezone(UTC).isoformat(),
    }
    signature = hmac.new(_key(secret, participant), _canonical(claims), hashlib.sha256)
    return {"claims": claims, "signature": signature.hexdigest()}


def verify_receipt(
    receipt: object,
    *,
    participant: str,
    subject_id: object,
    request_id: object,
    secret: str,
) -> dict[str, Any]:
    """The verified claims, or `ReceiptError` naming what is wrong."""
    if receipt is None:
        raise ReceiptError("receipt_missing")
    if not isinstance(receipt, dict):
        raise ReceiptError("receipt_malformed")
    claims, signature = receipt.get("claims"), receipt.get("signature")
    if not isinstance(claims, dict) or not isinstance(signature, str):
        raise ReceiptError("receipt_malformed")
    expected = hmac.new(_key(secret, participant), _canonical(claims), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise ReceiptError("receipt_signature_invalid")
    if claims.get("v") != RECEIPT_VERSION or claims.get("participant") != participant:
        raise ReceiptError("receipt_participant_mismatch")
    if claims.get("subject_id") != _id(subject_id):
        raise ReceiptError("receipt_account_mismatch")
    if claims.get("request_id") != _id(request_id):
        raise ReceiptError("receipt_request_mismatch")
    if claims.get("state") != STATE_COMPLETED or claims.get("fenced") is not True:
        raise ReceiptError("receipt_not_completed")
    if not isinstance(claims.get("deleted"), dict):
        raise ReceiptError("receipt_malformed")
    return claims


def deletion_request_id(
    x_medapp_deletion_request: str | None = Header(default=None, alias=REQUEST_ID_HEADER),
) -> uuid.UUID | None:
    """FastAPI dependency: the deletion request a purge call belongs to."""
    if x_medapp_deletion_request is None:
        return None
    try:
        return uuid.UUID(x_medapp_deletion_request)
    except ValueError:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"{REQUEST_ID_HEADER} is not a UUID"
        ) from None


def resolve_deletion_request_id(header: uuid.UUID | None, body: object) -> uuid.UUID | None:
    """The request id from the header, else a JSON body's `request_id`.

    A malformed body value, or one that disagrees with the header, is a 400 —
    never a 500 that rolls the purge back and is retried forever.
    """
    raw = body.get("request_id") if isinstance(body, dict) else None
    from_body: uuid.UUID | None = None
    if raw is not None:
        try:
            from_body = uuid.UUID(str(raw))
        except ValueError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "request_id is not a UUID") from None
    if header is not None and from_body is not None and header != from_body:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"{REQUEST_ID_HEADER} and request_id disagree"
        )
    return header or from_body


def purge_response(
    *,
    participant: str,
    subject_id: object,
    request_id: object | None,
    deleted: dict[str, int],
    secret: str,
    retained: list[dict[str, str]] | None = None,
    external: dict[str, str] | None = None,
    subject_key: str = "user_id",
) -> dict[str, Any]:
    """The body a purge route answers: the historical `{user_id, deleted}` plus
    `request_id` and the signed `receipt`."""
    return {
        subject_key: str(subject_id),
        "request_id": _id(request_id),
        "deleted": deleted,
        "receipt": issue_receipt(
            participant=participant,
            subject_id=subject_id,
            request_id=request_id,
            deleted=deleted,
            secret=secret,
            retained=retained,
            external=external,
        ),
    }


__all__ = [
    "RECEIPT_VERSION",
    "REQUEST_ID_HEADER",
    "STATE_COMPLETED",
    "ReceiptError",
    "deletion_request_id",
    "issue_receipt",
    "purge_response",
    "resolve_deletion_request_id",
    "verify_receipt",
]
