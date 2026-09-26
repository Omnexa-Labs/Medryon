from __future__ import annotations

import jwt
import pytest
from shared.auth import (
    DEFAULT_AUDIENCE,
    DEFAULT_ISSUER,
    decode_token,
    issue_access_token,
    issue_refresh_token,
    issue_service_token,
)


def test_service_token_claims(secret):
    token = issue_service_token(service="wearable_sync", secret=secret)
    claims = decode_token(token, secret=secret, audience=DEFAULT_AUDIENCE, issuer=DEFAULT_ISSUER)
    assert claims["sub"] == "service:wearable_sync"
    assert claims["role"] == "service"
    assert claims["svc"] == "wearable_sync"
    assert claims["typ"] == "service"
    assert len(claims["jti"]) == 32
    assert claims["aud"] == DEFAULT_AUDIENCE
    assert claims["iss"] == DEFAULT_ISSUER
    # Default TTL is five minutes.
    assert claims["exp"] - claims["iat"] == 5 * 60


def test_service_token_jti_is_unique(secret):
    a = decode_token(issue_service_token(service="a", secret=secret), secret=secret)
    b = decode_token(issue_service_token(service="a", secret=secret), secret=secret)
    assert a["jti"] != b["jti"]


@pytest.mark.parametrize("name", ["", "bad:name"])
def test_service_token_rejects_bad_service_name(secret, name):
    with pytest.raises(ValueError):
        issue_service_token(service=name, secret=secret)


def test_access_token_carries_optional_jti_and_sid(secret):
    token = issue_access_token(subject="u1", role="user", secret=secret, session_id="s1", jti="j1")
    claims = decode_token(token, secret=secret)
    assert claims["sid"] == "s1"
    assert claims["jti"] == "j1"
    assert claims["typ"] == "access"
    assert "jti" not in decode_token(
        issue_access_token(subject="u1", role="user", secret=secret), secret=secret
    )


def test_require_typ_accepts_listed_typ(secret):
    token = issue_access_token(subject="u1", role="user", secret=secret)
    assert decode_token(token, secret=secret, require_typ=("access",))["sub"] == "u1"
    assert decode_token(token, secret=secret, require_typ={"access", "service"})["sub"] == "u1"


def test_require_typ_rejects_refresh_and_service_as_access(secret):
    refresh = issue_refresh_token(subject="u1", secret=secret)
    service = issue_service_token(service="x", secret=secret)
    for token in (refresh, service):
        with pytest.raises(jwt.InvalidTokenError):
            decode_token(token, secret=secret, require_typ=("access",))
    # And an access token is not a service token.
    access = issue_access_token(subject="u1", role="admin", secret=secret)
    with pytest.raises(jwt.InvalidTokenError):
        decode_token(access, secret=secret, require_typ=("service",))


def test_require_typ_rejects_missing_typ(secret):
    token = jwt.encode({"sub": "u1", "role": "admin"}, secret, algorithm="HS256")
    # Without require_typ the legacy behaviour (claims returned) is preserved.
    assert decode_token(token, secret=secret)["sub"] == "u1"
    with pytest.raises(jwt.InvalidTokenError):
        decode_token(token, secret=secret, require_typ=("access",))


def test_decode_still_refuses_empty_secret(secret):
    token = jwt.encode({"sub": "attacker", "role": "admin"}, secret, algorithm="HS256")
    with pytest.raises(ValueError):
        decode_token(token, secret="")
