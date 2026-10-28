from collections.abc import Iterable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import jwt

# Audit finding B-2: every MedApp-issued token includes an `aud` (audience)
# and `iss` (issuer) claim so a token minted for the platform can be
# distinguished from any other JWT a service might encounter. Single
# platform audience by design — the cross-deployment risk (a staging
# token landing in prod) is what `aud` is closing, not within-platform
# cross-service confusion (which the `typ` claim already addresses).
DEFAULT_AUDIENCE = "medapp.platform"
DEFAULT_ISSUER = "medapp"

# The `typ` claim values this module mints. Every verifier should pin the set
# it accepts (`decode_token(..., require_typ=...)`) so a refresh token or a
# service token can never stand in for a user's access token (audit §3.1).
TYP_ACCESS = "access"
TYP_REFRESH = "refresh"
TYP_SERVICE = "service"

# Role carried by service-to-service tokens. Distinct from every human role so
# a service identity can never satisfy a `role == "admin"` check by accident
# (audit R-2: wearable_sync used to mint `role="admin"` for itself).
SERVICE_ROLE = "service"


def issue_access_token(
    *,
    subject: str,
    role: str,
    secret: str,
    algorithm: str = "HS256",
    ttl_minutes: int = 15,
    audience: str = DEFAULT_AUDIENCE,
    issuer: str = DEFAULT_ISSUER,
    session_id: str | None = None,
    jti: str | None = None,
) -> str:
    now = datetime.now(tz=UTC)
    payload: dict[str, Any] = {
        "sub": subject,
        "role": role,
        "aud": audience,
        "iss": issuer,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_minutes)).timestamp()),
        "typ": TYP_ACCESS,
    }
    if session_id is not None:
        payload["sid"] = session_id
    if jti is not None:
        payload["jti"] = jti
    return jwt.encode(payload, secret, algorithm=algorithm)


def issue_refresh_token(
    *,
    subject: str,
    secret: str,
    algorithm: str = "HS256",
    ttl_days: int = 30,
    audience: str = DEFAULT_AUDIENCE,
    issuer: str = DEFAULT_ISSUER,
) -> str:
    now = datetime.now(tz=UTC)
    payload = {
        "sub": subject,
        "aud": audience,
        "iss": issuer,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=ttl_days)).timestamp()),
        "typ": TYP_REFRESH,
    }
    return jwt.encode(payload, secret, algorithm=algorithm)


def issue_service_token(
    *,
    service: str,
    secret: str,
    algorithm: str = "HS256",
    ttl_minutes: int = 5,
    audience: str = DEFAULT_AUDIENCE,
    issuer: str = DEFAULT_ISSUER,
) -> str:
    """Mint a short-lived service-to-service token (audit R-2).

    Claims: `sub="service:<name>"`, `role="service"`, `svc=<name>`,
    `typ="service"`, a random `jti`, plus aud/iss/iat/exp. The receiving
    service decides *what* a given caller may do from `svc` (e.g. EHR lets
    `wearable_sync` write vitals and nothing else) — the token carries an
    identity, not a permission grant. Five minutes is the default TTL because
    callers mint one per outbound call; there is nothing to refresh.
    """
    if not service or ":" in service:
        raise ValueError("service name must be non-empty and must not contain ':'")
    now = datetime.now(tz=UTC)
    payload: dict[str, Any] = {
        "sub": f"service:{service}",
        "role": SERVICE_ROLE,
        "svc": service,
        "typ": TYP_SERVICE,
        "jti": uuid4().hex,
        "aud": audience,
        "iss": issuer,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_minutes)).timestamp()),
    }
    return jwt.encode(payload, secret, algorithm=algorithm)


def decode_token(
    token: str,
    *,
    secret: str,
    algorithm: str = "HS256",
    audience: str | None = None,
    issuer: str | None = None,
    require_typ: Iterable[str] | None = None,
) -> dict[str, Any]:
    """Verify a JWT and return its claims.

    `algorithm` is pinned as a single-element list — `alg=none` cannot
    sneak through (audit finding B-3).

    `audience` and `issuer` are verified by PyJWT only when supplied —
    callers pass them when they want strict cross-deployment isolation.
    Pass `None` to skip the check. Current default keeps backward compat
    during the rollout; production callers should set both via env vars
    (`MEDAPP_DEFAULT_JWT_AUDIENCE` / `MEDAPP_DEFAULT_JWT_ISSUER`).

    `require_typ`, when given, is the set of acceptable `typ` claim values;
    any other (or missing) `typ` raises `jwt.InvalidTokenError`, which the
    callers' existing `except Exception` → 401 handling already covers. Pass
    `("access",)` for user-facing routes and `("service",)` for internal ones.
    """
    # AN EMPTY SECRET IS NEVER A VALID CONFIGURATION, AND PyJWT WILL HAPPILY
    # VERIFY AGAINST ONE. Measured, not assumed:
    #
    #   jwt.decode(jwt.encode({"sub": "attacker", "role": "admin"}, "", "HS256"),
    #              "", algorithms=["HS256"])
    #   -> {"sub": "attacker", "role": "admin"}
    #
    # PyJWT 2.12 emits `InsecureKeyLengthWarning` for a 0-byte HMAC key and then
    # proceeds. So a service whose `*_JWT_SECRET` env var is missing does not
    # reject requests — it accepts a token that ANYONE can mint, for ANY subject,
    # with ANY role, including admin. No account and no credential required.
    #
    # Sixteen services default `jwt_secret: str = ""` in their config and call
    # this function directly from their `deps.py`. Only `api_gateway` calls
    # `validate_jwt_secret` at boot, and that only RAISES in production — so a
    # dev, CI or staging deployment with one unset variable was silently
    # forgeable, and `validation.py`'s own comment claimed the opposite ("auth
    # will reject all requests").
    #
    # The guard lives HERE rather than in each service's startup because this is
    # the one function every service funnels through. A boot check protects the
    # services that remember to call it; this protects all of them.
    #
    # Deliberately a hard failure and not a 401: an unset secret is an operator
    # error, not a bad credential, and returning 401 would let a misconfigured
    # service look merely unauthorised while being wide open to a forged token.
    if not secret:
        raise ValueError(
            "refusing to verify a JWT against an empty secret — PyJWT would "
            "accept any forged token. Set the service's *_JWT_SECRET env var."
        )

    options = {
        "verify_aud": audience is not None,
        "verify_iss": issuer is not None,
    }
    claims = jwt.decode(
        token,
        secret,
        algorithms=[algorithm],
        audience=audience,
        issuer=issuer,
        options=options,
    )
    # Hosted evaluation is restricted to the operator's invited roster. This
    # does not trust a token-supplied test flag, change its role, or admit a
    # service/refresh token as a human. Ordinary deployments are unchanged.
    from shared.deployment_profile import hosted_test_profile

    profile = hosted_test_profile()
    if (
        profile.enabled
        and claims.get("typ") == TYP_ACCESS
        and (
            not isinstance(claims.get("role"), str)
            or profile.participant(claims.get("sub"), claims.get("role")) is None
        )
    ):
        raise jwt.InvalidTokenError("account is not in the hosted test cohort")
    if require_typ is not None:
        allowed = frozenset(require_typ)
        typ = claims.get("typ")
        if not isinstance(typ, str) or typ not in allowed:
            raise jwt.InvalidTokenError(
                f"token typ {typ!r} not accepted here (expected one of {sorted(allowed)})"
            )
    return claims
