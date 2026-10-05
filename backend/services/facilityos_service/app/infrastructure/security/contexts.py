import hashlib
import secrets
from datetime import UTC, timedelta
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select

from app.domain.errors import require
from app.domain.policies import Actor
from app.domain.records import now
from app.infrastructure.persistence.control import ContextGrant, FacilityContext


def handle_hash(handle: str) -> str:
    return hashlib.sha256(handle.encode()).hexdigest()


class Contexts:
    def __init__(self, sessions, tenants=None, authorities=None):
        self.sessions, self.tenants, self.authorities = sessions, tenants, authorities or {}

    async def discover(self, principal):
        # The operator map is the only routing source. A grant is a rebuildable
        # projection: invitation acceptance/clinical authorization stay in the tenant.
        from app.infrastructure.persistence.administration_models import FacilityRow
        from app.infrastructure.persistence.models import Authority, MembershipRow

        for authority_id in self.authorities:
            async with self.tenants.lease(authority_id) as sessions, sessions() as tenant:
                authority = await tenant.get(Authority, authority_id)
                if authority is None or not authority.active:
                    continue
                rows = (
                    await tenant.scalars(
                        select(MembershipRow).where(MembershipRow.subject == principal.subject)
                    )
                ).all()
                grants = []
                for member in rows:
                    expires = member.invitation_expires_at
                    if expires and expires.tzinfo is None:
                        expires = expires.replace(tzinfo=UTC)
                    visible = member.active or (
                        member.status == "invited" and expires and expires > now()
                    )
                    facility = await tenant.get(FacilityRow, member.facility_id)
                    if not facility:
                        continue
                    grants.append(
                        dict(
                            id=str(
                                uuid5(NAMESPACE_URL, f"facilityos/grant/{authority_id}/{member.id}")
                            ),
                            subject=member.subject,
                            authority_id=authority_id,
                            epoch=authority.epoch,
                            facility_id=member.facility_id,
                            membership_id=member.id,
                            label=(
                                facility.display_name[:100]
                                + " · "
                                + member.role
                                + (" · Invitation" if member.status == "invited" else "")
                            )[:160],
                            active=bool(visible),
                        )
                    )
            async with self.sessions.begin() as control:
                if control.bind.dialect.name == "postgresql":
                    from sqlalchemy.dialects.postgresql import insert
                else:
                    from sqlalchemy.dialects.sqlite import insert
                for values in grants:
                    statement = insert(ContextGrant).values(**values)
                    await control.execute(
                        statement.on_conflict_do_update(
                            index_elements=["subject", "authority_id", "membership_id"],
                            set_={k: values[k] for k in ("label", "epoch", "active")},
                        )
                    )

    async def grants(self, principal) -> list[dict]:
        if self.tenants is not None:
            await self.discover(principal)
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
