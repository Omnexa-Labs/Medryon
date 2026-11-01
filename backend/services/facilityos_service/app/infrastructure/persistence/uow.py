from datetime import UTC, datetime

from fastapi.encoders import jsonable_encoder
from shared.erasure import fence_subject, is_fenced
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.application.commands import public
from app.domain.errors import require
from app.domain.policies import Actor
from app.domain.records import Record, identifier, now

from .administration_models import FacilityRow
from .models import Audit, Authority, Outbox, PatientRow, Receipt
from .repository import SqlRepository


class SqlUnitOfWork:
    def __init__(self, sessions: async_sessionmaker):
        self.sessions = sessions

    async def __aenter__(self):
        self.session = self.sessions()
        await self.session.begin()
        self.records = SqlRepository(self.session)
        return self

    async def __aexit__(self, exc_type, exc, tb):
        try:
            if exc_type is None:
                await self.session.commit()
            else:
                await self.session.rollback()
        finally:
            await self.session.close()

    async def check_authority(self, actor: Actor) -> None:
        authority = (
            await self.session.scalars(
                select(Authority)
                .where(Authority.id == actor.authority_id)
                .with_for_update(read=True)
            )
        ).first()
        require(
            authority is not None and authority.active and authority.epoch == actor.epoch,
            "authority_changed",
            409,
        )

    async def authority_epoch(self, authority_id: str) -> int | None:
        authority = await self.session.get(Authority, authority_id)
        return authority.epoch if authority and authority.active else None

    async def heartbeat(self, component: str):
        from .operations_models import HeartbeatRow

        row = await self.session.get(HeartbeatRow, component)
        if row is None:
            return None
        return row.beat_at if row.beat_at.tzinfo else row.beat_at.replace(tzinfo=UTC)

    async def lock_facility(self, facility_id: str, *, exclusive=False) -> None:
        row = await self.session.scalar(
            select(FacilityRow.id)
            .where(FacilityRow.id == facility_id, FacilityRow.facility_id == facility_id)
            .with_for_update(read=not exclusive)
        )
        require(row is not None, "facility_setup_required", 409)

    async def lock_row(self, kind: str, id: str) -> None:
        from .models import MODEL_TYPES

        model = MODEL_TYPES[kind]
        row = await self.session.scalar(select(model.id).where(model.id == id).with_for_update())
        require(row is not None, "resource_unavailable", 404)

    async def fence_subject(self, subject: str, request_id: str | None) -> None:
        """Fence an erased account in this clinical store, first in the purge's
        transaction (shared.erasure: waits for transactions touching it on PostgreSQL)."""
        await fence_subject(self.session, subject, request_id)

    async def is_erased(self, subject: str) -> bool:
        """`fos_membership.subject` is not a column the shared write check knows, so
        workflows that attach a membership to an account ask explicitly."""
        return await is_fenced(self.session, subject)

    async def lock_patient(self, patient_id: str, facility_id: str) -> None:
        patient = (
            await self.session.execute(
                select(PatientRow.id)
                .where(PatientRow.id == patient_id, PatientRow.facility_id == facility_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        require(patient is not None, "resource_unavailable", 404)

    async def receipt(self, actor: Actor, action: str, key: str) -> dict | None:
        receipt = (
            await self.session.scalars(
                select(Receipt).where(
                    Receipt.authority_id == actor.authority_id,
                    Receipt.actor == actor.subject,
                    Receipt.action == action,
                    Receipt.key == key,
                )
            )
        ).first()
        if receipt is None:
            return None
        require(
            receipt.facility_id == actor.facility_id
            and receipt.membership_id == actor.membership_id,
            "resource_unavailable",
            404,
        )
        return {"payload_hash": receipt.payload_hash, "response": receipt.response}

    async def commit_effect(
        self, actor: Actor, action: str, key: str, payload_hash: str, record: Record, at: datetime
    ) -> dict:
        operation_id = identifier()
        patient_id = record.id if record.kind == "patient" else getattr(record, "patient_id", None)
        response = jsonable_encoder(
            {
                "operation_id": operation_id,
                "state": "committed",
                "resource": public(record),
                "authority": {"id": actor.authority_id, "epoch": actor.epoch},
                "delivery": {"events": "pending", "medapp": "not_enabled"},
            }
        )
        self.session.add(
            Receipt(
                id=operation_id,
                authority_id=actor.authority_id,
                actor=actor.subject,
                membership_id=actor.membership_id,
                facility_id=actor.facility_id,
                action=action,
                key=key,
                payload_hash=payload_hash,
                patient_id=patient_id,
                response=response,
                created_at=at,
            )
        )
        self.session.add(
            Audit(
                id=identifier(),
                operation_id=operation_id,
                actor=actor.subject,
                membership_id=actor.membership_id,
                facility_id=actor.facility_id,
                patient_id=patient_id,
                action=action,
                resource_id=record.id,
                resource_version=record.version,
                payload_hash=payload_hash,
                at=at,
            )
        )
        event_id = identifier()
        # Minimal provenance envelope, not the full chart or signature challenge.
        envelope = {
            "specversion": "1.0",
            "id": event_id,
            "type": f"medapp.facilityos.{action}.v1",
            "source": actor.authority_id,
            "subject": f"{record.kind}/{record.id}",
            "time": at.isoformat(),
            "data": {
                "operation_id": operation_id,
                "facility_id": actor.facility_id,
                "patient_id": patient_id,
                "resource_type": record.kind,
                "resource_id": record.id,
                "resource_version": record.version,
                "authority_epoch": actor.epoch,
            },
        }
        self.session.add(
            Outbox(id=event_id, envelope=envelope, created_at=at, next_attempt_at=at, attempts=0)
        )
        await self.session.flush()
        return response

    async def operation(self, actor: Actor, operation_id: str) -> dict:
        receipt = await self.session.get(Receipt, operation_id)
        require(
            receipt is not None
            and receipt.authority_id == actor.authority_id
            and receipt.actor == actor.subject
            and receipt.facility_id == actor.facility_id
            and receipt.membership_id == actor.membership_id,
            "resource_unavailable",
            404,
        )
        return {
            "action": receipt.action,
            "patient_id": receipt.patient_id,
            "response": receipt.response,
        }

    async def audit_read(
        self,
        actor: Actor,
        action: str,
        resource_id: str,
        version: int,
        patient_id: str | None = None,
    ) -> str:
        from app.application.commands import digest

        id = identifier()
        self.session.add(
            Audit(
                id=id,
                operation_id=id,
                actor=actor.subject,
                membership_id=actor.membership_id,
                facility_id=actor.facility_id,
                patient_id=patient_id,
                action="query." + action,
                resource_id=resource_id,
                resource_version=version,
                payload_hash=digest(
                    {"resource": resource_id, "version": version, "purpose": actor.purpose}
                ),
                at=now(),
            )
        )
        await self.session.flush()
        return id
