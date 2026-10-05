from app.domain.errors import require
from app.domain.policies import Actor, authorize, is_eligible
from app.domain.records import now

from .access import require_resource_access
from .chart import summary
from .commands import public
from .ports import UowFactory


class Queries:
    def __init__(self, uow_factory: UowFactory):
        self.uow_factory = uow_factory

    async def prepare(self, uow, actor: Actor, action: str):
        await uow.check_authority(actor)
        await uow.lock_facility(actor.facility_id)
        await uow.records.lock_memberships([actor.membership_id])
        member = await uow.records.get("membership", actor.membership_id)
        authorize(member, actor, action, now())
        await uow.audit_read(actor, action, actor.facility_id, actor.epoch)
        return member

    async def identity(self, actor: Actor) -> dict:
        async with self.uow_factory() as uow:
            await uow.check_authority(actor)
            await uow.lock_facility(actor.facility_id)
            member = await uow.records.get("membership", actor.membership_id)
            authorize(member, actor, "membership.read", now())
            return {
                "id": member.id,
                "role": member.role,
                "service": member.service,
                "privileges": member.privileges,
                "version": member.version,
                "status": member.status,
                "display_name": member.display_name,
                "on_duty": member.on_duty
                and (member.role not in {"clinician", "nurse"} or is_eligible(member, now())),
                "credential_status": member.credential_status,
            }

    async def patients(self, actor: Actor, *, after: str | None, limit: int) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "patient.list")
            rows = await uow.records.patient_page(member, after=after, limit=limit + 1)
            return {
                "items": [public(p) for p in rows[:limit]],
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
                "freshness": {"authority": actor.authority_id, "read_at": now().isoformat()},
            }

    async def chart(self, actor: Actor, patient_id: str) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "chart.read")
            patient = await uow.records.get("patient", patient_id)
            require(patient.facility_id == actor.facility_id, "resource_unavailable", 404)
            await uow.lock_patient(patient_id, actor.facility_id)
            authorize(member, actor, "chart.read", now())
            patient = await uow.records.get("patient", patient_id)
            visits = await uow.records.accessible_visits(member, patient_id)
            require(bool(visits), "resource_unavailable", 404)
            audit_id = await uow.audit_read(
                actor, "chart.read", patient_id, patient.chart_revision, patient_id
            )
            result = {
                "structured": await summary(uow.records, patient_id, actor.facility_id, visits),
                "patient": public(patient),
                "visits": [public(v) for v in visits],
                "observations": [],
                "encounters": [],
                "drafts": [],
                "signed_notes": [],
                "tasks": [],
                "scopes": [],
                "freshness": {
                    "audit_id": audit_id,
                    "chart_revision": patient.chart_revision,
                    "authority": actor.authority_id,
                    "read_at": now().isoformat(),
                },
            }
            for visit in visits:
                for kind, key in (
                    ("observation", "observations"),
                    ("scope", "scopes"),
                    ("task", "tasks"),
                    ("encounter", "encounters"),
                    ("draft", "drafts"),
                    ("signed_note", "signed_notes"),
                ):
                    if member.role == "nurse" and kind not in {"observation", "scope"}:
                        continue
                    rows = await uow.records.find(
                        kind, visit_id=visit.id, facility_id=actor.facility_id
                    )
                    result[key].extend(public(r) for r in rows)
            return result

    async def visits(self, actor: Actor, patient_id: str, *, after: str | None, limit: int) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "visit.list")
            rows = await uow.records.accessible_visits(
                member, patient_id, after=after, limit=limit + 1
            )
            return {
                "items": [public(v) for v in rows[:limit]],
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
            }

    async def work(self, actor: Actor, *, after: str | None, limit: int) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "work.read")
            rows = await uow.records.work_page(member, after=after, limit=limit + 1)
            handoffs = await uow.records.find(
                "handoff", receiver_id=member.id, facility_id=member.facility_id, status="offered"
            )
            return {
                "items": [public(t) for t in rows[:limit]],
                "handoffs": [public(h) for h in handoffs],
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
            }

    async def roster(self, actor: Actor) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "visit.list")
            rows = await uow.records.find(
                "membership", facility_id=member.facility_id, active=True, on_duty=True
            )
            units = await uow.records.find("unit", facility_id=member.facility_id, active=True)
            unit_ids = {u.id for u in units}
            services = await uow.records.find(
                "service", facility_id=member.facility_id, active=True
            )
            return {
                "services": [
                    {"code": s.code, "display_name": s.display_name}
                    for s in services
                    if s.unit_id in unit_ids
                ],
                "items": [
                    {
                        "id": r.id,
                        "role": r.role,
                        "service": r.service,
                        "practitioner_id": r.practitioner_id,
                        "display_name": r.display_name,
                        "privileges": r.privileges,
                    }
                    for r in rows
                    if r.role == "clinician" and is_eligible(r, now())
                ],
            }

    async def operation(self, actor: Actor, id: str) -> dict:
        async with self.uow_factory() as uow:
            operation = await uow.operation(actor, id)
            member = await self.prepare(uow, actor, operation["action"])
            if operation["patient_id"]:
                await uow.lock_patient(operation["patient_id"], actor.facility_id)
            authorize(member, actor, operation["action"], now())
            resource = operation["response"]["resource"]
            record = await uow.records.get(resource["type"], resource["id"])
            if operation["action"] == "chart.review":
                authorize(member, actor, record.section + ".record", now())
            await require_resource_access(uow.records, member, operation["action"], record)
            return operation["response"]

    async def signing_material(self, actor: Actor, id: str) -> str:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "note.sign")
            intent = await uow.records.get("sign_intent", id)
            require(
                intent.facility_id == actor.facility_id and intent.author_id == member.id,
                "resource_unavailable",
                404,
            )
            scopes = await uow.records.find(
                "scope", visit_id=intent.visit_id, holder_id=member.id, ended_at=None
            )
            require(bool(scopes), "resource_unavailable", 404)
            return intent.payload_hash
