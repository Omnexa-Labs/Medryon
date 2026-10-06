import hashlib
import json
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime
from typing import Any

from app.domain.errors import require
from app.domain.policies import Actor, authorize
from app.domain.records import Membership, Record, now

from .access import require_resource_access
from .person import person_ids
from .ports import UnitOfWork, UowFactory


def digest(payload: Any) -> str:
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode()
    ).hexdigest()


def public(record: Record) -> dict:
    return {"type": record.kind, **asdict(record)}


@dataclass(frozen=True)
class Command:
    action: str
    key: str
    payload: dict
    target_id: str | None = None
    expected_version: int | None = None
    evidence: dict = field(default_factory=dict)


@dataclass
class Context:
    uow: UnitOfWork
    actor: Actor
    member: Membership
    command: Command
    at: datetime
    # Records of the same person as the command's patient, all locked.
    person: list[str] = field(default_factory=list)
    # Returned once with the receipt and never stored, such as a one-time code.
    once: dict = field(default_factory=dict)

    async def load(self, kind: str, id: str, *, match: bool = False) -> Record:
        record = await self.uow.records.get(kind, id)
        require(record.facility_id == self.actor.facility_id, "resource_unavailable", 404)
        if match:
            require(self.command.expected_version == record.version, "version_conflict", 412)
        return record

    async def owns(self, visit_id: str) -> Record:
        scopes = await self.uow.records.find(
            "scope", visit_id=visit_id, ended_at=None, facility_id=self.actor.facility_id
        )
        scope = next((s for s in scopes if s.holder_id == self.member.id), None)
        require(scope is not None, "resource_unavailable", 404)
        return scope

    async def change(self, record: Record) -> None:
        record.version += 1
        await self.uow.records.save(record)

    async def touch_chart(self, patient_id: str) -> None:
        # A merged view changes for every record of the person, so each frozen review is stale.
        for id in self.person if patient_id in self.person else [patient_id]:
            patient = await self.load("patient", id)
            patient.chart_revision += 1
            await self.change(patient)


Handler = Callable[[Context], Awaitable[Record]]


@dataclass(frozen=True)
class Registration:
    handler: Handler
    target_kind: str | None = None
    scope_required: bool = False


class Commands:
    def __init__(self, uow_factory: UowFactory):
        self.uow_factory = uow_factory
        self.handlers: dict[str, Registration] = {}

    def register(
        self,
        action: str,
        handler: Handler,
        target_kind: str | None = None,
        *,
        scope_required: bool = False,
    ) -> None:
        self.handlers[action] = Registration(handler, target_kind, scope_required)

    async def execute(self, actor: Actor, command: Command, *, receipt_only=False) -> dict | None:
        registration = self.handlers[command.action]
        payload_hash = digest(
            {
                "action": command.action,
                "payload": command.payload,
                "target": command.target_id,
                "version": command.expected_version,
                "context": asdict(actor),
            }
        )
        async with self.uow_factory() as uow:
            await uow.check_authority(actor)
            await uow.lock_facility(
                actor.facility_id,
                exclusive=command.action.startswith(
                    ("facility.", "unit.", "service.", "member.", "coverage.accept")
                ),
            )
            # Deterministic lock ordering prevents crossed handoff/assignment deadlocks.
            member_ids = {actor.membership_id}
            if command.action in {"visit.assign", "handoff.offer"}:
                member_ids.add(command.payload["receiver_id"])
            await uow.records.lock_memberships(sorted(member_ids))
            member = await uow.records.get("membership", actor.membership_id)
            at = now()
            authorize(member, actor, command.action, at)
            context = Context(uow, actor, member, command, at)
            target = None
            patient_id = command.payload.get("patient_id")
            if registration.target_kind:
                target = await context.load(registration.target_kind, command.target_id)
                patient_id = (
                    target.id if target.kind == "patient" else getattr(target, "patient_id", None)
                )
            if patient_id:
                # Merged records share one chart view; an identity decision spans two groups.
                pair = {patient_id, getattr(target, "candidate_id", patient_id)}
                context.person = await person_ids(uow.records, pair)
                for id in context.person:
                    await uow.lock_patient(id, actor.facility_id)
                require(
                    await person_ids(uow.records, pair) == context.person, "identity_changed", 409
                )
                # Re-read after acquiring the serialization lock.
                if target:
                    target = await context.load(registration.target_kind, command.target_id)
                if target:
                    await require_resource_access(
                        uow.records,
                        member,
                        command.action,
                        target,
                        scope_required=registration.scope_required,
                    )
            # Row-lock waits can cross eligibility/intent deadlines. Use fresh
            # time after the serialization locks, before replay or mutation.
            context.at = now()
            authorize(member, actor, command.action, context.at)
            if command.action == "chart.review":
                authorize(member, actor, command.payload["section"] + ".record", context.at)
            # Permission and resource scope are rechecked before returning a receipt.
            receipt = await uow.receipt(actor, command.action, command.key)
            if receipt:
                require(
                    receipt["payload_hash"] == payload_hash, "idempotency_payload_conflict", 409
                )
                return receipt["response"]
            if target:
                require(command.expected_version == target.version, "version_conflict", 412)
            if receipt_only:
                return None
            record = await registration.handler(context)
            response = await uow.commit_effect(
                actor, command.action, command.key, payload_hash, record, context.at
            )
            return {**response, **context.once}
