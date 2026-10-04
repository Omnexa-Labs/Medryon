import hashlib
import secrets
from datetime import UTC, timedelta

from sqlalchemy import select

from app.domain.errors import require
from app.domain.policies import Actor
from app.domain.records import now
from app.infrastructure.persistence.control import ContextGrant, FacilityContext


def handle_hash(handle: str) -> str:
    return hashlib.sha256(handle.encode()).hexdigest()


class Contexts:
    def __init__(self, sessions):
        self.sessions = sessions

    async def grants(self, principal) -> list[dict]:
        async with self.sessions() as session:
            grants = await session.scalars(
                select(ContextGrant).where(
                    ContextGrant.subject == principal.subject, ContextGrant.active.is_(True)
                )
            )
            return [{"id": g.id, "label": g.label} for g in grants]

    async def create(self, principal, grant_id: str) -> dict:
        require(bool(principal.session_id), "facility_session_required", 403)
        async with self.sessions.begin() as session:
            grant = await session.get(ContextGrant, grant_id)
            require(
                grant is not None and grant.active and grant.subject == principal.subject,
                "resource_unavailable",
                404,
            )
            handle = secrets.token_urlsafe(32)
            expires_at = now() + timedelta(minutes=15)
            session.add(
                FacilityContext(
                    handle_hash=handle_hash(handle),
                    grant_id=grant.id,
                    subject=principal.subject,
                    session_id=principal.session_id,
                    expires_at=expires_at,
                    revoked=False,
                )
            )
            return {"handle": handle, "label": grant.label, "expires_at": expires_at.isoformat()}

    async def resolve(self, principal, handle: str) -> Actor:
        require(bool(principal.session_id), "facility_session_required", 403)
        async with self.sessions() as session:
            context = await session.get(FacilityContext, handle_hash(handle))
            require(
                context is not None and not context.revoked, "facility_context_unavailable", 403
            )
            expires = context.expires_at
            if expires.tzinfo is None:
                expires = expires.replace(tzinfo=UTC)
            require(
                context.subject == principal.subject
                and context.session_id == principal.session_id
                and expires > now(),
                "facility_context_unavailable",
                403,
            )
            grant = await session.get(ContextGrant, context.grant_id)
            require(
                grant is not None and grant.active and grant.subject == principal.subject,
                "facility_context_unavailable",
                403,
            )
            return Actor(
                principal.subject,
                grant.membership_id,
                grant.facility_id,
                grant.authority_id,
                grant.epoch,
            )
