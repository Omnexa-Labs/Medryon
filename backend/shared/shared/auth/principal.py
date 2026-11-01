import logging
import os
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from fastapi import Header, HTTPException, status

from ..erasure.fence import set_request_subject
from .jwt import TYP_ACCESS, TYP_SERVICE, decode_token

logger = logging.getLogger(__name__)

# Type of the async FastAPI dependency `make_principal_dependency` returns.
PrincipalDependency = Callable[..., Awaitable["Principal"]]


@dataclass(frozen=True)
class Principal:
    """The verified identity behind a request.

    `subject` and `role` are positional for compatibility with the ~60 call
    sites that construct `Principal(subject=..., role=...)`; everything else
    defaults so existing code and test doubles keep working unchanged.

    - `typ`: the token's `typ` claim (`access` for users, `service` for
      service-to-service calls). Routes that must never accept a service
      identity check `principal.is_service` or use `require_roles`.
    - `service`: the calling service's name (`svc` claim) when `typ == "service"`.
    - `session_id` / `jti`: `sid` / `jti` claims, for revocation checks.
    """

    subject: str
    role: str
    typ: str = TYP_ACCESS
    service: str | None = None
    session_id: str | None = None
    jti: str | None = None
    # Populated only by the live delegated-care resolver, never from JWT claims.
    care: Any | None = None

    @property
    def is_service(self) -> bool:
        return self.typ == TYP_SERVICE


def principal_from_claims(claims: dict[str, Any]) -> Principal:
    """Build a `Principal` from verified JWT claims.

    Raises `ValueError` when `sub` or `role` is missing or not a string —
    callers map that to 401. Refresh tokens carry no `role`, so they fail
    here even if a verifier forgot to pin `typ`.
    """
    sub = claims.get("sub")
    role = claims.get("role")
    if not isinstance(sub, str) or not sub or not isinstance(role, str) or not role:
        raise ValueError("token is missing sub/role")
    typ = claims.get("typ")
    svc = claims.get("svc")
    sid = claims.get("sid")
    jti = claims.get("jti")
    return Principal(
        subject=sub,
        role=role,
        typ=typ if isinstance(typ, str) else TYP_ACCESS,
        service=svc if isinstance(svc, str) else None,
        session_id=str(sid) if sid is not None else None,
        jti=str(jti) if jti is not None else None,
    )


def bearer_token(authorization: str | None) -> str:
    """Extract the token from an `Authorization: Bearer …` header or raise 401."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "missing bearer token")
    return token


def principal_uuid(principal: Principal) -> uuid.UUID:
    """`UUID(principal.subject)` that fails as 401, not 500.

    Service tokens (`sub="service:<name>"`) and any malformed subject used to
    surface as an unhandled `ValueError` in a dozen `_principal_uuid` copies
    (audit §3.2, doctor `availability_service.py:23`).
    """
    try:
        return uuid.UUID(principal.subject)
    except (ValueError, AttributeError, TypeError) as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid principal subject") from exc


def make_principal_dependency(
    *,
    secret: str,
    algorithm: str = "HS256",
    audience: str | None,
    issuer: str | None,
    allowed_typs: tuple[str, ...] = (TYP_ACCESS,),
    allow_service: bool = False,
) -> PrincipalDependency:
    """Build a service's `get_current_principal` from its own settings.

    Replaces the 14 hand-rolled copies in `*/app/deps.py` (three of which
    returned dicts). Usage in `deps.py`:

        get_current_principal = make_principal_dependency(
            secret=settings.jwt_secret,
            algorithm=settings.jwt_algorithm,
            audience=settings.jwt_audience,
            issuer=settings.jwt_issuer,
        )

    Behaviour, in order:
      - `secret` empty → 503 "auth not configured". Same contract as the
        env-var default below: an unset secret is an operator error, and a
        503 keeps the service visibly broken instead of forgeable (and
        instead of a 500 from `decode_token`'s ValueError).
      - Missing / malformed `Authorization` → 401 "missing bearer token".
      - Any verification failure (signature, exp, aud, iss, typ) → 401
        "invalid token". `typ` must be in `allowed_typs`, extended with
        `"service"` when `allow_service=True`.
      - `aud` / `iss` are verified whenever the caller passes them; pass
        `None` explicitly to opt out (both keyword-only so the choice is
        visible at the call site).
    """
    typs = tuple(dict.fromkeys((*allowed_typs, TYP_SERVICE) if allow_service else allowed_typs))

    async def get_current_principal(
        authorization: str | None = Header(default=None),
    ) -> Principal:
        if not secret:
            logger.warning("auth.unconfigured principal dependency invoked with an empty secret")
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "auth not configured")
        token = bearer_token(authorization)
        try:
            claims = decode_token(
                token,
                secret=secret,
                algorithm=algorithm,
                audience=audience,
                issuer=issuer,
                require_typ=typs,
            )
            principal = principal_from_claims(claims)
        except Exception as exc:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token") from exc
        if not principal.is_service:
            # Erasure fences (shared.erasure): this request's DB work is done on
            # behalf of this account, so an erased account's token stops working
            # at the first statement in every service that purged it.
            set_request_subject(principal.subject)
        return principal

    return get_current_principal


async def get_current_principal(
    authorization: str | None = Header(default=None),
) -> Principal:
    """Default shared FastAPI dependency for JWT verification.

    Every service is expected to override this with its own
    `get_current_principal` (build it with `make_principal_dependency`) —
    services do this in their `app/deps.py`. If a service forgets to
    override and this dependency runs, it reads the secret from
    `MEDAPP_DEFAULT_JWT_SECRET`. An unset / empty value returns 503
    rather than silently verifying against `"change-me"` as the previous
    version did (audit finding #2).

    Audit finding B-2: when `MEDAPP_DEFAULT_JWT_AUDIENCE` /
    `MEDAPP_DEFAULT_JWT_ISSUER` env vars are set, the token's `aud` and
    `iss` claims are verified by PyJWT. Default is no verification so
    existing services with no aud/iss configured keep working during
    the rollout — production environments should set both.

    Only `typ == "access"` tokens are accepted here: a refresh or service
    token presented as a bearer is a 401.
    """
    secret = os.getenv("MEDAPP_DEFAULT_JWT_SECRET", "")
    if not secret:
        logger.warning(
            "auth.unconfigured shared get_current_principal invoked with no "
            "MEDAPP_DEFAULT_JWT_SECRET; service likely forgot to override "
            "the dependency"
        )
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "auth not configured")
    dependency = make_principal_dependency(
        secret=secret,
        algorithm=os.getenv("MEDAPP_DEFAULT_JWT_ALGORITHM", "HS256"),
        audience=os.getenv("MEDAPP_DEFAULT_JWT_AUDIENCE") or None,
        issuer=os.getenv("MEDAPP_DEFAULT_JWT_ISSUER") or None,
    )
    return await dependency(authorization)
