"""Request-id propagation (audit R-20).

The gateway stamps `X-Request-Id` on every proxied call; until now no
service read it, so a gateway log line and the service's log line for the
same request could not be joined. This middleware:

  1. Accepts an inbound `X-Request-Id` if it is well-formed (≤128 chars of
     `[A-Za-z0-9._-]`), otherwise generates a `uuid4`. Validation matters
     because the value is echoed back and written to logs — an attacker-
     controlled header must not be a log-injection or header-splitting vector.
  2. Stores it on `request.state.request_id`.
  3. Binds it into structlog's contextvars for the lifetime of the request,
     so every `structlog` line emitted while handling it carries
     `request_id=…` (and `ServiceClient` forwards it to upstream calls).
  4. Echoes it on the response.

Pure ASGI (not `BaseHTTPMiddleware`) so the contextvar is set in the same
task that runs the route, and so streaming responses are untouched.
"""

from __future__ import annotations

import re
from uuid import uuid4

import structlog
from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from shared.erasure.fence import reset_request_subject

REQUEST_ID_HEADER = "X-Request-Id"
MAX_REQUEST_ID_LENGTH = 128
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


def valid_request_id(value: str | None) -> str | None:
    """Return `value` if it is an acceptable request id, else None."""
    if value is None:
        return None
    value = value.strip()
    if len(value) > MAX_REQUEST_ID_LENGTH or not _REQUEST_ID_RE.fullmatch(value):
        return None
    return value


def get_request_id() -> str | None:
    """The current request's id from structlog contextvars, if bound."""
    value = structlog.contextvars.get_contextvars().get("request_id")
    return str(value) if value is not None else None


class RequestIdMiddleware:
    def __init__(self, app: ASGIApp, *, header_name: str = REQUEST_ID_HEADER) -> None:
        self.app = app
        self.header_name = header_name

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        inbound = Headers(scope=scope).get(self.header_name)
        request_id = valid_request_id(inbound) or str(uuid4())
        # `Request.state` is a view over `scope["state"]`.
        scope.setdefault("state", {})["request_id"] = request_id
        header_name = self.header_name

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers[header_name] = request_id
            await send(message)

        structlog.contextvars.bind_contextvars(request_id=request_id)
        # Request-scoped context: the erasure subject the principal dependency
        # binds (shared.erasure) must never outlive or leak between requests.
        reset_request_subject()
        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            structlog.contextvars.unbind_contextvars("request_id")
            reset_request_subject()


def add_request_id_middleware(app, *, header_name: str = REQUEST_ID_HEADER) -> None:
    """`app.add_middleware(RequestIdMiddleware)` with the header name wired."""
    app.add_middleware(RequestIdMiddleware, header_name=header_name)


__all__ = [
    "MAX_REQUEST_ID_LENGTH",
    "REQUEST_ID_HEADER",
    "RequestIdMiddleware",
    "add_request_id_middleware",
    "get_request_id",
    "valid_request_id",
]
