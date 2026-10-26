from enum import StrEnum

from fastapi import Depends, HTTPException, status

from .principal import Principal, PrincipalDependency, get_current_principal


class Role(StrEnum):
    """Every role string a service compares against (audit §3.1).

    `USER` and `PATIENT` are both live: user_service issues `user`, the
    clinical services' consent code and the mobile app say `patient`.
    Treat them as synonyms until user_service standardises (R-18).
    """

    USER = "user"
    PATIENT = "patient"
    DOCTOR = "doctor"
    NURSE = "nurse"
    PHARMACIST = "pharmacist"
    # Verified allied professional (pharmacist, dietitian, midwife,
    # physiotherapist, mental health); the profession lives in allied_service.
    ALLIED = "allied"
    HOSPITAL_ADMIN = "hospital_admin"
    PHARMACY_ADMIN = "pharmacy_admin"
    LAB_PARTNER = "lab_partner"
    HMS_STAFF = "hms_staff"
    ADMIN = "admin"
    PLATFORM_ADMIN = "platform_admin"
    # Service-to-service identity (`typ="service"` tokens). Never granted to a
    # human; routes that accept it should use `require_service`, not a role check.
    SERVICE = "service"


def _role_values(allowed: tuple[Role | str, ...]) -> frozenset[str]:
    return frozenset(str(r.value if isinstance(r, Role) else r) for r in allowed)


def require_roles(
    *allowed: Role | str,
    principal_dep: PrincipalDependency = get_current_principal,
):
    """Dependency factory: 403 unless the principal's role is in `allowed`.

    Pass the service's own principal dependency so the check runs against
    the service's secret and settings:

        require_admin = require_roles(Role.ADMIN, principal_dep=get_current_principal)

        @router.get("/admin/things")
        async def things(principal: Principal = Depends(require_admin)): ...

    Service principals (`typ="service"`) never pass a role check — their
    `role` is `"service"`, which is only accepted if listed explicitly.
    """
    roles = _role_values(allowed)

    async def _checker(principal: Principal = Depends(principal_dep)) -> Principal:
        if principal.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "insufficient role")
        return principal

    return _checker


def require_service(
    *services: str,
    principal_dep: PrincipalDependency,
):
    """Dependency factory for internal routes: accept only service tokens.

    The principal must have `typ == "service"` and, when `services` is
    non-empty, a `service` (the `svc` claim) in that set. Anything else —
    including an admin user's access token — is 403. `principal_dep` is
    required (no env-var default) because the default `get_current_principal`
    only admits `typ="access"`; build one with
    `make_principal_dependency(..., allow_service=True)`:

        internal = require_service("wearable_sync", principal_dep=get_principal_or_service)

        @router.post("/internal/vitals")
        async def ingest(caller: Principal = Depends(internal)): ...
    """
    allowed = frozenset(services)

    async def _checker(principal: Principal = Depends(principal_dep)) -> Principal:
        if not principal.is_service or not principal.service:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "service token required")
        if allowed and principal.service not in allowed:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "service not permitted")
        return principal

    return _checker
