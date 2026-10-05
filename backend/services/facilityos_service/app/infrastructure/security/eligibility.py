"""Pinned-issuer eligibility assertions; no remote key discovery or local self-verification."""

import hashlib
from datetime import UTC, datetime

import jwt

from app.domain.administration import EligibilityEvidence
from app.domain.errors import RuleViolation, require


class SignedEligibilityVerifier:
    def __init__(self, keys=None, issuer="medapp.provider-network", max_age_seconds=86400):
        self.keys, self.issuer, self.max_age_seconds = keys or {}, issuer, max_age_seconds

    def verify(self, assertion):
        require(bool(self.keys), "eligibility_issuer_not_configured", 503)
        try:
            header = jwt.get_unverified_header(assertion)
            key = self.keys.get(header.get("kid"))
            require(
                key is not None and header.get("alg") == "EdDSA",
                "eligibility_signature_invalid",
                403,
            )
            claims = jwt.decode(
                assertion,
                key,
                algorithms=["EdDSA"],
                issuer=self.issuer,
                audience="medapp.facilityos.eligibility",
                options={"require": ["exp", "iat", "nbf", "iss", "aud", "sub"]},
            )
            require(
                0 < claims["exp"] - claims["iat"] <= self.max_age_seconds,
                "eligibility_lease_invalid",
                403,
            )
            require(
                type(claims["sequence"]) is int and claims["sequence"] > 0,
                "eligibility_claims_invalid",
                403,
            )
            require(
                claims["status"] in {"active", "suspended", "revoked"},
                "eligibility_claims_invalid",
                403,
            )
            for field in ("facility_id", "role", "service", "practitioner_id", "reference"):
                require(
                    isinstance(claims[field], str) and 0 < len(claims[field]) <= 160,
                    "eligibility_claims_invalid",
                    403,
                )
            require(
                isinstance(claims["actions"], list)
                and len(claims["actions"]) <= 50
                and all(isinstance(v, str) for v in claims["actions"]),
                "eligibility_claims_invalid",
                403,
            )
            return EligibilityEvidence(
                subject=claims["sub"],
                facility_id=claims["facility_id"],
                role=claims["role"],
                service=claims["service"],
                practitioner_id=claims["practitioner_id"],
                reference=claims["reference"],
                sequence=claims["sequence"],
                status=claims["status"],
                expires_at=datetime.fromtimestamp(claims["exp"], UTC),
                actions=claims["actions"],
                issuer=self.issuer,
                key_id=header["kid"],
                assertion_hash=hashlib.sha256(assertion.encode()).hexdigest(),
            )
        except (jwt.PyJWTError, KeyError, TypeError, ValueError, OverflowError) as exc:
            raise RuleViolation("eligibility_assertion_invalid", 403) from exc
