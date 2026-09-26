from __future__ import annotations

import logging
from uuid import uuid4

import pytest
from fastapi import Depends, FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient
from shared.auth import (
    Principal,
    Role,
    check_jwt_secret_at_boot,
    get_current_principal,
    issue_access_token,
    issue_refresh_token,
    issue_service_token,
    make_principal_dependency,
    principal_from_claims,
    principal_uuid,
    require_roles,
    require_service,
)


def _app(dependency, *, allow_service: bool = False) -> FastAPI:
    app = FastAPI()

    @app.get("/me")
    async def me(principal: Principal = Depends(dependency)):
        return {
            "subject": principal.subject,
            "role": principal.role,
            "typ": principal.typ,
            "service": principal.service,
            "is_service": principal.is_service,
        }

    return app


async def _get(app: FastAPI, path: str = "/me", token: str | None = None, **headers):
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client:
        return await client.get(path, headers=headers)


# ── Principal dataclass ───────────────────────────────────────────────────────


def test_principal_positional_compat_and_defaults():
    p = Principal("abc", "doctor")
    assert (p.subject, p.role, p.typ, p.service, p.session_id, p.jti) == (
        "abc",
        "doctor",
        "access",
        None,
        None,
        None,
    )
    assert p.is_service is False
    with pytest.raises(AttributeError):
        p.role = "admin"  # frozen


def test_principal_from_claims_maps_service_claims():
    p = principal_from_claims(
        {"sub": "service:ehr", "role": "service", "typ": "service", "svc": "ehr", "jti": "j"}
    )
    assert p.is_service and p.service == "ehr" and p.jti == "j"
    with pytest.raises(ValueError):
        principal_from_claims({"sub": "u1"})  # refresh tokens carry no role


def test_principal_uuid():
    uid = uuid4()
    assert principal_uuid(Principal(str(uid), "user")) == uid
    with pytest.raises(HTTPException) as exc:
        principal_uuid(Principal("service:wearable_sync", "service", typ="service"))
    assert exc.value.status_code == 401
    assert exc.value.detail == "invalid principal subject"


# ── make_principal_dependency ─────────────────────────────────────────────────


async def test_dependency_503_when_secret_empty():
    app = _app(make_principal_dependency(secret="", audience=None, issuer=None))
    response = await _get(app, token="anything")
    assert response.status_code == 503
    assert response.json()["detail"] == "auth not configured"


async def test_dependency_401_on_missing_or_malformed_bearer(secret):
    app = _app(make_principal_dependency(secret=secret, audience=None, issuer=None))
    assert (await _get(app)).status_code == 401
    assert (await _get(app, Authorization="Basic abc")).status_code == 401
    assert (await _get(app, Authorization="Bearer ")).status_code == 401
    assert (await _get(app, token="not.a.jwt")).status_code == 401


async def test_dependency_accepts_access_token_and_verifies_aud_iss(secret):
    dep = make_principal_dependency(
        secret=secret, audience="medapp.platform", issuer="medapp", allowed_typs=("access",)
    )
    app = _app(dep)
    good = issue_access_token(subject="u1", role="doctor", secret=secret)
    response = await _get(app, token=good)
    assert response.status_code == 200
    assert response.json() == {
        "subject": "u1",
        "role": "doctor",
        "typ": "access",
        "service": None,
        "is_service": False,
    }
    wrong_aud = issue_access_token(subject="u1", role="doctor", secret=secret, audience="other")
    assert (await _get(app, token=wrong_aud)).status_code == 401
    wrong_secret = issue_access_token(subject="u1", role="doctor", secret="x" * 40)
    assert (await _get(app, token=wrong_secret)).status_code == 401


async def test_dependency_rejects_refresh_and_service_typ_by_default(secret):
    app = _app(make_principal_dependency(secret=secret, audience=None, issuer=None))
    assert (
        await _get(app, token=issue_refresh_token(subject="u1", secret=secret))
    ).status_code == 401
    assert (
        await _get(app, token=issue_service_token(service="ehr", secret=secret))
    ).status_code == 401


async def test_dependency_allow_service(secret):
    app = _app(
        make_principal_dependency(secret=secret, audience=None, issuer=None, allow_service=True)
    )
    response = await _get(app, token=issue_service_token(service="wearable_sync", secret=secret))
    assert response.status_code == 200
    body = response.json()
    assert body["is_service"] is True
    assert body["service"] == "wearable_sync"
    assert body["role"] == "service"
    # Access tokens still work alongside.
    ok = issue_access_token(subject="u1", role="user", secret=secret)
    assert (await _get(app, token=ok)).status_code == 200


async def test_env_default_dependency(monkeypatch, secret):
    monkeypatch.delenv("MEDAPP_DEFAULT_JWT_SECRET", raising=False)
    app = _app(get_current_principal)
    token = issue_access_token(subject="u1", role="user", secret=secret)
    assert (await _get(app, token=token)).status_code == 503

    monkeypatch.setenv("MEDAPP_DEFAULT_JWT_SECRET", secret)
    assert (await _get(app, token=token)).status_code == 200
    # Verifies typ == "access".
    refresh = issue_refresh_token(subject="u1", secret=secret)
    assert (await _get(app, token=refresh)).status_code == 401


# ── require_roles / require_service ───────────────────────────────────────────


async def test_require_roles_with_custom_principal_dep(secret):
    dep = make_principal_dependency(secret=secret, audience=None, issuer=None)
    app = FastAPI()

    admin_only = require_roles(Role.ADMIN, "platform_admin", principal_dep=dep)

    @app.get("/admin")
    async def admin(principal: Principal = Depends(admin_only)):
        return {"role": principal.role}

    for role, expected in (("admin", 200), ("platform_admin", 200), ("doctor", 403)):
        token = issue_access_token(subject="u1", role=role, secret=secret)
        assert (await _get(app, "/admin", token=token)).status_code == expected
    assert (await _get(app, "/admin")).status_code == 401


def test_role_enum_covers_service_role_strings():
    values = {r.value for r in Role}
    assert {
        "user",
        "patient",
        "doctor",
        "nurse",
        "pharmacist",
        "hospital_admin",
        "pharmacy_admin",
        "lab_partner",
        "hms_staff",
        "admin",
        "platform_admin",
        "service",
    } <= values


async def test_require_service(secret):
    dep = make_principal_dependency(secret=secret, audience=None, issuer=None, allow_service=True)
    app = FastAPI()

    any_service_dep = require_service(principal_dep=dep)
    wearables_only_dep = require_service("wearable_sync", principal_dep=dep)

    @app.post("/internal/any")
    async def any_service(caller: Principal = Depends(any_service_dep)):
        return {"service": caller.service}

    @app.post("/internal/wearables")
    async def only_wearables(caller: Principal = Depends(wearables_only_dep)):
        return {"service": caller.service}

    async def post(path, token):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client:
            return await client.post(path, headers={"Authorization": f"Bearer {token}"})

    wearable = issue_service_token(service="wearable_sync", secret=secret)
    other = issue_service_token(service="lab", secret=secret)
    admin = issue_access_token(subject="u1", role="admin", secret=secret)

    assert (await post("/internal/any", wearable)).status_code == 200
    assert (await post("/internal/any", other)).status_code == 200
    assert (await post("/internal/any", admin)).status_code == 403
    assert (await post("/internal/wearables", wearable)).json() == {"service": "wearable_sync"}
    assert (await post("/internal/wearables", other)).status_code == 403
    assert (await post("/internal/wearables", admin)).status_code == 403


# ── boot check ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("env", ["production", "prod", "PRODUCTION"])
@pytest.mark.parametrize(
    "bad", ["", "change-me", "short-secret", "change-me-change-me-change-me-change-me"]
)
def test_boot_check_raises_in_production(env, bad):
    with pytest.raises(RuntimeError):
        check_jwt_secret_at_boot(bad, env=env, service="svc")


def test_boot_check_accepts_strong_secret_in_production(secret):
    check_jwt_secret_at_boot(secret, env="production", service="svc")


def test_boot_check_warns_outside_production(caplog):
    logger = logging.getLogger("test.boot")
    with caplog.at_level(logging.WARNING, logger="test.boot"):
        check_jwt_secret_at_boot("", env="development", service="svc", logger=logger)
        check_jwt_secret_at_boot("short", env="", service="svc", logger=logger)
    assert len([r for r in caplog.records if r.levelno == logging.WARNING]) == 2
    assert "svc" in caplog.records[0].getMessage()
