"""Patient identity control, service queue and manual triage workflows."""

from datetime import datetime

from app.domain.errors import require
from app.domain.frontdoor import (
    DEMOGRAPHICS,
    OPEN_VISIT,
    STRONG_SYSTEMS,
    DemographicChange,
    IdentityReview,
    PatientIdentifier,
    Triage,
    match_reasons,
    name_key,
    normalize_identifier,
    queue_priority,
)
from app.domain.records import Patient

from .commands import Commands, Context, public
from .queries import Queries

MAX_CANDIDATES = 20


def keys(identifiers) -> set[tuple[str, str]]:
    return {(i["system"], normalize_identifier(i["system"], i["value"])) for i in identifiers}


async def active_keys(records, patient: Patient) -> set[tuple[str, str]]:
    rows = await records.find(
        "patient_identifier",
        patient_id=patient.id,
        facility_id=patient.facility_id,
        status="active",
    )
    return {(r.system, r.normalized) for r in rows}


async def candidates(records, patient: Patient, identifiers: set[tuple[str, str]]):
    """Possible existing records with reasons. Ambiguity is reported, never resolved here."""
    rows = await records.patient_candidates(
        patient.facility_id,
        name_key=patient.name_key,
        date_of_birth=patient.date_of_birth,
        strong={i for i in identifiers if i[0] in STRONG_SYSTEMS},
        phones={i for i in identifiers if i[0] == "phone"},
        # One row may be the compared record itself.
        limit=MAX_CANDIDATES + 2,
    )
    result = []
    for row in rows:
        if row.id == patient.id:
            continue
        reasons = match_reasons(patient, identifiers, row, await active_keys(records, row))
        if reasons:
            result.append((row, reasons))
    return result


def summary(patient: Patient) -> dict:
    return {
        "id": patient.id,
        "mrn": patient.mrn,
        "display_name": patient.display_name,
        "date_of_birth": patient.date_of_birth,
        "sex": patient.sex,
        "identity_certainty": patient.identity_certainty,
        "record_status": patient.record_status,
    }


async def open_review(c: Context, patient: Patient, candidate: Patient, reasons, reason):
    existing = [
        r
        for r in await c.uow.records.identity_reviews(patient.id, patient.facility_id)
        if {r.patient_id, r.candidate_id} == {patient.id, candidate.id}
    ]
    if existing:
        return
    await c.uow.records.save(
        IdentityReview(
            facility_id=patient.facility_id,
            patient_id=patient.id,
            candidate_id=candidate.id,
            reasons=reasons,
            opened_by=c.member.id,
            opened_reason=reason,
            opened_at=c.at,
        ),
        new=True,
    )


async def add_identifier(c: Context, patient: Patient, system: str, value: str):
    identifier = PatientIdentifier(
        facility_id=patient.facility_id,
        patient_id=patient.id,
        system=system,
        value=value,
        normalized=normalize_identifier(system, value),
        recorded_by=c.member.id,
        recorded_at=c.at,
    )
    require(bool(identifier.normalized), "identifier_value_required", 422)
    require(
        (system, identifier.normalized) not in await active_keys(c.uow.records, patient),
        "identifier_already_recorded",
        409,
    )
    await c.uow.records.save(identifier, new=True)
    return identifier


async def register_identity(
    c: Context, patient: Patient, *, identifiers, acknowledged_candidates, duplicate_review_reason
):
    """Create the record only after every possible duplicate was shown and acknowledged."""
    patient.name_key = name_key(patient.display_name)
    found = await candidates(c.uow.records, patient, keys(identifiers))
    require(len(found) <= MAX_CANDIDATES, "duplicate_candidates_exceed_review", 409)
    require(
        {row.id for row, _ in found} <= set(acknowledged_candidates),
        "possible_duplicate_review_required",
        409,
    )
    require(
        not found or bool(duplicate_review_reason.strip()), "duplicate_review_reason_required", 422
    )
    await c.uow.records.save(patient, new=True)
    for identifier in identifiers:
        await add_identifier(c, patient, identifier["system"], identifier["value"])
    # Registration does not decide identity; each acknowledged pair stays open for review.
    for row, reasons in found:
        await open_review(c, patient, row, reasons, duplicate_review_reason)


async def correct_demographics(c: Context) -> DemographicChange:
    """Correct registered details. The earlier values and the reason are kept."""
    patient = await c.load("patient", c.command.target_id)
    p = c.command.payload
    before = {name: getattr(patient, name) for name in DEMOGRAPHICS}
    after = {name: p[name] for name in DEMOGRAPHICS}
    require(before != after, "no_change", 422)
    for name, value in after.items():
        setattr(patient, name, value)
    patient.name_key = name_key(patient.display_name)
    await c.change(patient)
    change = DemographicChange(
        facility_id=patient.facility_id,
        patient_id=patient.id,
        before=before,
        after=after,
        reason=p["reason"],
        changed_by=c.member.id,
        changed_at=c.at,
    )
    await c.uow.records.save(change, new=True)
    # Corrected details can match a record the original ones did not.
    found = await candidates(c.uow.records, patient, await active_keys(c.uow.records, patient))
    for row, reasons in found[:MAX_CANDIDATES]:
        await open_review(c, patient, row, reasons, "Details corrected: " + p["reason"])
    return change


async def identify(c: Context) -> PatientIdentifier:
    patient = await c.load("patient", c.command.target_id)
    p = c.command.payload
    identifier = await add_identifier(c, patient, p["system"], p["value"])
    if p["system"] in STRONG_SYSTEMS:
        own = {(identifier.system, identifier.normalized)}
        for row, reasons in await candidates(c.uow.records, patient, own):
            if "identifier" in reasons:
                await open_review(c, patient, row, ["identifier"], "Identifier already recorded")
    return identifier


async def retire_identifier(c: Context) -> PatientIdentifier:
    identifier = await c.load("patient_identifier", c.command.target_id)
    require(identifier.status == "active", "identifier_already_retired", 409)
    identifier.status = "retired"
    identifier.retired_by, identifier.retired_at = c.member.id, c.at
    identifier.retired_reason = c.command.payload["reason"]
    await c.change(identifier)
    return identifier


async def resolve_review(c: Context) -> IdentityReview:
    """Decide or reopen a pair.

    A duplicate decision merges the chart view of both records and stops new visits on
    the retired one. No evidence moves, so reopening the decision splits the view again.
    """
    review = await c.load("identity_review", c.command.target_id)
    p = c.command.payload
    decision, surviving = p["decision"], p.get("surviving_id")
    require(
        decision != review.status and (review.status == "open") != (decision == "open"),
        "identity_review_transition_invalid",
        409,
    )
    pair = {review.patient_id, review.candidate_id}
    if review.status == "duplicate":
        retired = await c.load("patient", next(iter(pair - {review.surviving_id})))
        if retired.duplicate_of == review.surviving_id:
            retired.record_status, retired.duplicate_of = "active", None
            await c.change(retired)
    if decision == "duplicate":
        require(surviving in pair, "surviving_record_required", 422)
        kept = await c.load("patient", surviving)
        retired = await c.load("patient", next(iter(pair - {surviving})))
        require(
            kept.record_status == "active" and retired.record_status == "active",
            "patient_record_duplicate",
            409,
        )
        retired.record_status, retired.duplicate_of = "duplicate", kept.id
        await c.change(retired)
    review.status = decision
    review.surviving_id = surviving if decision == "duplicate" else None
    review.history = [
        *review.history,
        {
            "decision": decision,
            "surviving_id": review.surviving_id,
            "reason": p["reason"],
            "decided_by": c.member.id,
            "decided_at": c.at.isoformat(),
        },
    ]
    await c.change(review)
    # The combined facts changed for every record involved, before and after the decision.
    await c.touch_chart(review.patient_id)
    return review


async def record_triage(c: Context) -> Triage:
    visit = await c.load("visit", c.command.target_id)
    p = c.command.payload
    require(visit.status in OPEN_VISIT, "visit_closed", 409)
    previous = await c.uow.records.find("triage", visit_id=visit.id, facility_id=visit.facility_id)
    # A changed category after the first assessment must explain itself.
    require(not previous or bool(p["acuity_reason"].strip()), "retriage_reason_required", 422)
    triage = Triage(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        revision=len(previous) + 1,
        performer_id=c.member.id,
        performer_role=c.member.role,
        performer_name=c.member.display_name or c.member.role,
        recorded_at=c.at,
        **p,
    )
    await c.uow.records.save(triage, new=True)
    visit.acuity, visit.triaged_at = triage.acuity, c.at
    visit.queue_priority = queue_priority(visit.arrival_mode, triage.acuity)
    await c.change(visit)
    await c.touch_chart(visit.patient_id)
    return triage


def install(commands: Commands) -> None:
    commands.register("patient.identify", identify, "patient")
    commands.register("patient.correct", correct_demographics, "patient")
    commands.register("identifier.retire", retire_identifier, "patient_identifier")
    commands.register("identity.resolve", resolve_review, "identity_review")
    commands.register("triage.record", record_triage, "visit")


def cursor(visit) -> str:
    return f"{visit.queue_priority}~{visit.registered_at.isoformat()}~{visit.id}"


def position(value: str | None):
    if not value:
        return None
    parts = value.split("~")
    require(len(parts) == 3 and parts[0].isdigit(), "invalid_cursor", 422)
    try:
        return int(parts[0]), datetime.fromisoformat(parts[1]), parts[2]
    except ValueError:
        require(False, "invalid_cursor", 422)


def latest(triages):
    return max(triages, key=lambda t: t.revision, default=None)


class FrontDoorQueries:
    def __init__(self, queries: Queries):
        self.queries = queries

    async def search(self, actor, text: str, *, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            member = await self.queries.prepare(uow, actor, "patient.list")
            rows = await uow.records.patient_search(
                member,
                tokens=name_key(text).split(),
                mrn=text.casefold(),
                identifiers=sorted(
                    {normalize_identifier(s, text) for s in ("phone", "national_id")} - {""}
                ),
                after=after,
                limit=limit + 1,
            )
            return {
                "items": [public(p) for p in rows[:limit]],
                "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
            }

    async def matches(self, actor, payload: dict) -> dict:
        """Preview before registration, so a duplicate is seen before it is created."""
        async with self.queries.uow_factory() as uow:
            await self.queries.prepare(uow, actor, "patient.match")
            probe = Patient(
                facility_id=actor.facility_id,
                mrn="",
                display_name=payload["display_name"],
                date_of_birth=payload.get("date_of_birth"),
                name_key=name_key(payload["display_name"]),
            )
            found = await candidates(uow.records, probe, keys(payload.get("identifiers", [])))
            return {
                "items": [
                    {"patient": summary(row), "reasons": reasons}
                    for row, reasons in found[:MAX_CANDIDATES]
                ],
                "truncated": len(found) > MAX_CANDIDATES,
            }

    async def identity(self, actor, patient_id: str) -> dict:
        async with self.queries.uow_factory() as uow:
            await self.queries.prepare(uow, actor, "identity.read")
            patient = await uow.records.get("patient", patient_id)
            require(patient.facility_id == actor.facility_id, "resource_unavailable", 404)
            await uow.audit_read(actor, "identity.read", patient_id, patient.version, patient_id)
            identifiers = await uow.records.find(
                "patient_identifier", patient_id=patient_id, facility_id=actor.facility_id
            )
            reviews = []
            for review in await uow.records.identity_reviews(patient_id, actor.facility_id):
                other = await uow.records.get(
                    "patient",
                    review.candidate_id if review.patient_id == patient_id else review.patient_id,
                )
                reviews.append({**public(review), "other": summary(other)})
            links = await uow.records.find(
                "patient_link", patient_id=patient_id, facility_id=actor.facility_id
            )
            return {
                "patient": public(patient),
                "identifiers": [public(i) for i in identifiers],
                # Staff see that a link exists and its history, never the account identity.
                "links": [
                    {
                        k: v
                        for k, v in public(link).items()
                        if k not in {"code_hash", "medapp_subject"}
                    }
                    for link in sorted(links, key=lambda x: x.requested_at)
                ],
                "reviews": reviews,
                "changes": [
                    public(change)
                    for change in sorted(
                        await uow.records.find(
                            "demographic_change",
                            patient_id=patient_id,
                            facility_id=actor.facility_id,
                        ),
                        key=lambda change: change.changed_at,
                    )
                ],
            }

    async def queue(self, actor, *, service, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            member = await self.queries.prepare(uow, actor, "queue.read")
            # Clinical staff see their own service; registration sees the facility front door.
            if member.role != "registrar":
                service = member.service
            rows = await uow.records.queue_page(
                actor.facility_id, service=service, after=position(after), limit=limit + 1
            )
            items = []
            for visit in rows[:limit]:
                patient = await uow.records.get("patient", visit.patient_id)
                triage = latest(
                    await uow.records.find(
                        "triage", visit_id=visit.id, facility_id=actor.facility_id
                    )
                )
                items.append(
                    {
                        "visit": public(visit),
                        "patient": summary(patient),
                        # Registration sees the category that orders the queue, not the assessment.
                        "triage": public(triage) if triage and member.role != "registrar" else None,
                    }
                )
            return {
                "items": items,
                "next_cursor": cursor(rows[limit - 1]) if len(rows) > limit else None,
            }
