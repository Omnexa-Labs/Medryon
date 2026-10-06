from datetime import datetime

from app.domain.errors import require
from app.domain.policies import CLINICAL_ROLES, Actor, authorize, is_eligible
from app.domain.records import now

from .access import require_resource_access
from .chart import summary
from .commands import public
from .ports import UowFactory


async def identity_notice(records, patient) -> dict:
    """Name related records by MRN: merged ones share this view, open ones do not yet."""
    reviews = await records.identity_reviews(patient.id, patient.facility_id)
    related = []
    for review in reviews:
        if review.status == "distinct":
            continue
        other = await records.get(
            "patient", review.candidate_id if review.patient_id == patient.id else review.patient_id
        )
        related.append({"status": review.status, "mrn": other.mrn})
    return {"record_status": patient.record_status, "related_records": related}


VISIT_PAGE = 20


def visit_cursor(visit) -> str:
    return f"{visit.registered_at.isoformat()}~{visit.id}"


def visit_position(value: str | None):
    if not value:
        return None
    moment, _, id = value.partition("~")
    try:
        return datetime.fromisoformat(moment), id
    except ValueError:
        require(False, "invalid_cursor", 422)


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
                and (member.role not in CLINICAL_ROLES or is_eligible(member, now())),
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

    async def chart(self, actor: Actor, patient_id: str, visit_id: str | None = None) -> dict:
        """One visit's records plus the longitudinal summary; older visits are paged."""
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "chart.read")
            patient = await uow.records.get("patient", patient_id)
            require(patient.facility_id == actor.facility_id, "resource_unavailable", 404)
            await uow.lock_patient(patient_id, actor.facility_id)
            authorize(member, actor, "chart.read", now())
            patient = await uow.records.get("patient", patient_id)
            visits = await uow.records.recent_visits(
                member, patient_id, after=None, limit=VISIT_PAGE + 1
            )
            require(bool(visits), "resource_unavailable", 404)
            more, visits = len(visits) > VISIT_PAGE, visits[:VISIT_PAGE]
            selected = visits[0]
            if visit_id:
                # An older visit beyond the first page is selectable while it stays authorized.
                found = await uow.records.accessible_visits(member, patient_id, visit_id=visit_id)
                require(bool(found), "resource_unavailable", 404)
                selected = found[0]
                if all(v.id != selected.id for v in visits):
                    visits.append(selected)
            audit_id = await uow.audit_read(
                actor, "chart.read", patient_id, patient.chart_revision, patient_id
            )
            result = {
                "structured": await summary(uow.records, patient_id, actor.facility_id, visits),
                "patient": public(patient),
                "visits": [public(v) for v in visits],
                "visits_next_cursor": visit_cursor(visits[VISIT_PAGE - 1]) if more else None,
                "visit_id": selected.id,
                "identity": await identity_notice(uow.records, patient),
                "triage": [],
                "routes": [],
                "orders": [],
                "specimens": [],
                "results": [],
                "result_reviews": [],
                "prescriptions": [],
                "issued_prescriptions": [],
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
            for visit in (selected,):
                for kind, key in (
                    ("triage", "triage"),
                    ("visit_route", "routes"),
                    ("order", "orders"),
                    ("specimen", "specimens"),
                    ("lab_result", "results"),
                    ("result_review", "result_reviews"),
                    ("prescription", "prescriptions"),
                    ("issued_prescription", "issued_prescriptions"),
                    ("observation", "observations"),
                    ("scope", "scopes"),
                    ("task", "tasks"),
                    ("encounter", "encounters"),
                    ("draft", "drafts"),
                    ("signed_note", "signed_notes"),
                ):
                    if member.role == "nurse" and kind not in {
                        "observation",
                        "scope",
                        "triage",
                        "visit_route",
                        "order",
                        "specimen",
                        "lab_result",
                        "prescription",
                        "issued_prescription",
                    }:
                        continue
                    rows = await uow.records.find(
                        kind, visit_id=visit.id, facility_id=actor.facility_id
                    )
                    # Nursing sees what was issued or withdrawn, never an unissued draft.
                    if member.role == "nurse" and kind == "prescription":
                        rows = [r for r in rows if r.status != "draft"]
                    result[key].extend(public(r) for r in rows)
            result["triage"].sort(key=lambda t: (t["visit_id"], t["revision"]))
            return result

    async def visits(self, actor: Actor, patient_id: str, *, after: str | None, limit: int) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "visit.list")
            rows = await uow.records.recent_visits(
                member, patient_id, after=visit_position(after), limit=limit + 1
            )
            return {
                "items": [public(v) for v in rows[:limit]],
                "next_cursor": visit_cursor(rows[limit - 1]) if len(rows) > limit else None,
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

    async def roster(self, actor: Actor, *, service=None, after=None, limit=100) -> dict:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, "visit.list")
            rows = await uow.records.roster_page(
                member.facility_id, service=service, after=after, limit=limit + 1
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
                    for r in rows[:limit]
                    if is_eligible(r, now())
                ],
                # Follows scanned rows, so a page may be short after eligibility filtering.
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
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

    async def signing_material(self, actor: Actor, action: str, kind: str, id: str) -> str:
        async with self.uow_factory() as uow:
            member = await self.prepare(uow, actor, action)
            intent = await uow.records.get(kind, id)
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
