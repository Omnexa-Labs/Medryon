"""Specimen collection, laboratory reporting and verification."""

import secrets

from app.domain.errors import require
from app.domain.orders import LabReport, LabResult, Specimen

from .commands import Commands, Context, public
from .frontdoor import summary
from .orders import create_review
from .queries import Queries

ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


async def collect(c: Context) -> Specimen:
    order = await c.load("order", c.command.target_id)
    p = c.command.payload
    require(order.status == "requested", "order_not_awaiting_specimen", 409)
    patient = await c.load("patient", order.patient_id)
    # The collector states who they collected from; a different patient blocks the specimen.
    require(
        p["confirmed_mrn"].strip().casefold() == patient.mrn.casefold()
        and p["confirmed_name"].strip().casefold() == patient.display_name.casefold(),
        "patient_identity_mismatch",
        409,
    )
    require(p["collected_at"] <= c.at, "future_effective_time", 422)
    specimen = Specimen(
        facility_id=order.facility_id,
        patient_id=order.patient_id,
        visit_id=order.visit_id,
        order_id=order.id,
        specimen_type=p["specimen_type"] or order.specimen_type,
        accession=c.at.strftime("%y%m%d")
        + "-"
        + "".join(secrets.choice(ALPHABET) for _ in range(7)),
        collected_by=c.member.id,
        collected_at=p["collected_at"],
    )
    await c.uow.records.save(specimen, new=True)
    order.status = "collected"
    await c.change(order)
    return specimen


async def receive(c: Context) -> Specimen:
    specimen = await c.load("specimen", c.command.target_id)
    require(specimen.status == "collected", "specimen_not_collected", 409)
    # The laboratory confirms the label it holds, not the one on the screen.
    require(
        c.command.payload["accession"].strip().upper() == specimen.accession,
        "specimen_identity_mismatch",
        409,
    )
    order = await c.load("order", specimen.order_id)
    require(order.status == "collected", "order_not_awaiting_specimen", 409)
    specimen.status, specimen.received_by, specimen.received_at = "received", c.member.id, c.at
    await c.change(specimen)
    order.status = "in_progress"
    await c.change(order)
    return specimen


async def reject(c: Context) -> Specimen:
    """An unusable specimen returns the order to collection with the reason kept."""
    specimen = await c.load("specimen", c.command.target_id)
    order = await c.load("order", specimen.order_id)
    require(
        specimen.status in {"collected", "received"}
        and order.status in {"collected", "in_progress"},
        "specimen_not_rejectable",
        409,
    )
    for report in await c.uow.records.find("lab_report", order_id=order.id, status="preliminary"):
        require(report.specimen_id != specimen.id, "specimen_has_report", 409)
    specimen.status, specimen.rejected_by, specimen.rejected_at = "rejected", c.member.id, c.at
    specimen.rejected_reason = c.command.payload["reason"]
    await c.change(specimen)
    order.status = "requested"
    await c.change(order)
    from .notifications import notify

    await notify(
        c.uow.records, specimen, order.owner_id, "specimen_rejected", c.at, order.requester_service
    )
    return specimen


async def record_report(c: Context) -> LabReport:
    """Enter values for a received specimen, or an amendment to a reported order."""
    order = await c.load("order", c.command.target_id)
    p = c.command.payload
    require(order.status in {"in_progress", "reported"}, "order_not_in_laboratory", 409)
    require(
        (order.status == "reported") == bool(p["amendment_reason"].strip()),
        "amendment_reason_required",
        422,
    )
    specimens = await c.uow.records.find("specimen", order_id=order.id, status="received")
    require(bool(specimens), "specimen_not_received", 409)
    report = LabReport(
        facility_id=order.facility_id,
        patient_id=order.patient_id,
        visit_id=order.visit_id,
        order_id=order.id,
        specimen_id=specimens[0].id,
        entered_by=c.member.id,
        entered_at=c.at,
        **p,
    )
    await c.uow.records.save(report, new=True)
    return report


async def update_report(c: Context) -> LabReport:
    report = await c.load("lab_report", c.command.target_id)
    require(report.status == "preliminary", "report_already_verified", 409)
    report.values, report.comment = c.command.payload["values"], c.command.payload["comment"]
    await c.change(report)
    return report


async def verify(c: Context) -> LabResult:
    """The verified version, its owned review and any critical escalation commit together."""
    report = await c.load("lab_report", c.command.target_id)
    require(report.status == "preliminary", "report_already_verified", 409)
    order = await c.load("order", report.order_id)
    earlier = await c.uow.records.find("lab_result", order_id=order.id)
    result = LabResult(
        facility_id=order.facility_id,
        patient_id=order.patient_id,
        visit_id=order.visit_id,
        order_id=order.id,
        specimen_id=report.specimen_id,
        report_id=report.id,
        revision=len(earlier) + 1,
        status="amended" if earlier else "final",
        values=report.values,
        comment=report.comment,
        # Set by the laboratory professional per value; no threshold is computed here.
        critical=any(v["flag"] == "critical" for v in report.values),
        entered_by=report.entered_by,
        verified_by=c.member.id,
        verifier_name=c.member.display_name or c.member.role,
        self_verified=report.entered_by == c.member.id,
        amendment_reason=report.amendment_reason,
        verified_at=c.at,
    )
    await c.uow.records.save(result, new=True)
    report.status = "verified"
    await c.change(report)
    if order.status != "reported":
        order.status = "reported"
        await c.change(order)
    await create_review(c, order, result)
    await c.touch_chart(order.patient_id)
    return result


def install(commands: Commands) -> None:
    commands.register("specimen.collect", collect, "order")
    commands.register("specimen.receive", receive, "specimen")
    commands.register("specimen.reject", reject, "specimen")
    commands.register("result.record", record_report, "order")
    commands.register("result.update", update_report, "lab_report")
    commands.register("result.verify", verify, "lab_report")


class LaboratoryQueries:
    def __init__(self, queries: Queries):
        self.queries = queries

    async def worklist(self, actor, *, after, limit, reported=False) -> dict:
        """The member's laboratory service: open orders oldest first, or reported newest first.

        Reported orders carry the laboratory's own latest result so it can be amended.
        """
        from .escalation import position

        async with self.queries.uow_factory() as uow:
            member = await self.queries.prepare(uow, actor, "lab.read")
            rows = await uow.records.lab_page(
                actor.facility_id,
                service=member.service,
                after=position(after),
                limit=limit + 1,
                reported=reported,
            )
            items = []
            for order in rows[:limit]:
                patient = await uow.records.get("patient", order.patient_id)
                filters = {"order_id": order.id, "facility_id": actor.facility_id}
                results = await uow.records.find("lab_result", **filters)
                items.append(
                    {
                        # The laboratory identifies the patient; it reads no chart.
                        "order": public(order),
                        "patient": summary(patient),
                        "specimens": [
                            public(s) for s in await uow.records.find("specimen", **filters)
                        ],
                        "reports": [
                            public(r)
                            for r in await uow.records.find(
                                "lab_report", status="preliminary", **filters
                            )
                        ],
                        "result": public(max(results, key=lambda r: r.revision))
                        if results
                        else None,
                    }
                )
            last = rows[limit - 1] if len(rows) > limit else None
            return {
                "items": items,
                "next_cursor": f"{last.requested_at.isoformat()}~{last.id}" if last else None,
            }
