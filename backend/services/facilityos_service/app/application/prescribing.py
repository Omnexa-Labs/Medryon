"""Prescribing: draft, frozen review with what could be checked, institutional issue."""

from datetime import date, timedelta

from app.domain.chart import current_concern
from app.domain.errors import require
from app.domain.prescribing import (
    CHECKS,
    IssuedPrescription,
    Prescription,
    PrescriptionIntent,
    name_matches,
)
from app.domain.records import identifier

from .chart import heads, snapshot
from .commands import Commands, Context, digest
from .ports import MedicationKnowledge, Signer


def signature_payload(prescription, intent, authority: str, epoch: int) -> dict:
    return {
        "authority": authority,
        "epoch": epoch,
        "facility_id": prescription.facility_id,
        "patient_id": prescription.patient_id,
        "visit_id": prescription.visit_id,
        "prescriber_id": prescription.prescriber_id,
        "prescription_id": prescription.id,
        "prescription_version": prescription.version,
        "items": prescription.items,
        "valid_until": prescription.valid_until,
        "repeats_allowed": prescription.repeats_allowed,
        "note": prescription.note,
        "replaces_id": prescription.replaces_id,
        "safety": intent.safety,
        "challenge": intent.challenge,
        "chart_revision": intent.chart_revision,
        "scope_id": intent.scope_id,
        "scope_version": intent.scope_version,
        "membership_version": intent.membership_version,
        "signing_key_id": intent.signing_key_id,
        "signing_scheme": intent.signing_scheme,
        "signing_approval_reference": intent.signing_approval_reference,
    }


async def medication_identity(knowledge: MedicationKnowledge | None, items: list[dict]) -> dict:
    names = [str(item.get("medication") or "") for item in items if item.get("medication")]
    if not names:
        return {"status": "not_applicable", "reason": None, "source": None, "medicines": []}
    if knowledge is None:
        return {
            "status": "unavailable",
            "reason": "not_configured",
            "source": None,
            "medicines": [],
        }
    return await knowledge.identify(names)


async def safety_review(
    c: Context, prescription: Prescription, knowledge: MedicationKnowledge | None = None
) -> dict:
    """What the prescriber is shown, taken from the chart at this moment.

    It lists recorded facts and says which checks do not exist. It never says "safe".
    """
    identity = await medication_identity(knowledge, prescription.items)
    records, facility = c.uow.records, prescription.facility_id
    allergy_heads = await heads(records, "allergy", c.person, facility)
    allergies = [a for a in allergy_heads if current_concern(a)]
    medications = [
        m for m in await heads(records, "medication", c.person, facility) if current_concern(m)
    ]
    reviews = [
        r
        for r in await records.chart_reviews(
            prescription.patient_id, facility, [prescription.visit_id]
        )
        if r.section == "allergy"
    ]
    review = "not_reviewed"
    if reviews:
        review = (
            "review_out_of_date"
            if reviews[0].facts_hash != snapshot(allergy_heads)
            else reviews[0].decision
        )
    return {
        "allergies": [
            {
                "id": a.id,
                "label": a.label,
                "reaction": a.reaction,
                "severity": a.severity,
                "certainty": a.certainty,
            }
            for a in allergies
        ],
        "allergy_review": review,
        "medications": [
            {"id": m.id, "label": m.label, "dose": m.dose, "frequency": m.frequency}
            for m in medications
        ],
        "name_matches": name_matches(prescription.items, allergies),
        "medication_identity": identity,
        "checks": {
            **CHECKS,
            "medication_identity": "rxnorm_via_medapp_gateway"
            if identity["status"] == "checked"
            else "unavailable",
        },
    }


async def own_encounter(c: Context, visit, encounter_id):
    if encounter_id:
        encounter = await c.load("encounter", encounter_id)
        require(
            encounter.visit_id == visit.id and encounter.author_id == c.member.id,
            "patient_context_mismatch",
            409,
        )


async def draft(c: Context) -> Prescription:
    visit = await c.load("visit", c.command.target_id)
    p = c.command.payload
    require(visit.status == "active", "visit_not_active", 409)
    await own_encounter(c, visit, p.get("encounter_id"))
    if p.get("replaces_id"):
        replaced = await c.load("prescription", p["replaces_id"])
        require(
            replaced.visit_id == visit.id and replaced.status == "issued",
            "prescription_not_replaceable",
            409,
        )
    prescription = Prescription(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        prescriber_id=c.member.id,
        created_at=c.at,
        **p,
    )
    await c.uow.records.save(prescription, new=True)
    return prescription


async def editable(c: Context) -> Prescription:
    prescription = await c.load("prescription", c.command.target_id)
    require(
        prescription.prescriber_id == c.member.id and prescription.status == "draft",
        "prescription_not_editable",
        409,
    )
    return prescription


async def update(c: Context) -> Prescription:
    prescription = await editable(c)
    for name, value in c.command.payload.items():
        setattr(prescription, name, value)
    await c.change(prescription)
    return prescription


async def cancel(c: Context) -> Prescription:
    """Withdraw a draft or an issued prescription. The issued record itself is never changed."""
    prescription = await c.load("prescription", c.command.target_id)
    require(prescription.status in {"draft", "issued"}, "prescription_not_cancellable", 409)
    prescription.status, prescription.ended_at = "cancelled", c.at
    prescription.ended_by, prescription.ended_reason = c.member.id, c.command.payload["reason"]
    await c.change(prescription)
    await c.touch_chart(prescription.patient_id)
    return prescription


def install(
    commands: Commands, signer: Signer, knowledge: MedicationKnowledge | None = None
) -> None:
    async def freeze(c: Context) -> PrescriptionIntent:
        prescription = await editable(c)
        require(
            date.fromisoformat(prescription.valid_until) > c.at.date(),
            "prescription_validity_past",
            422,
        )
        scope = await c.owns(prescription.visit_id)
        patient = await c.load("patient", prescription.patient_id)
        intent = PrescriptionIntent(
            facility_id=prescription.facility_id,
            patient_id=prescription.patient_id,
            visit_id=prescription.visit_id,
            prescription_id=prescription.id,
            author_id=c.member.id,
            challenge=identifier(),
            payload_hash="",
            prescription_version=prescription.version,
            chart_revision=patient.chart_revision,
            scope_id=scope.id,
            scope_version=scope.version,
            membership_version=c.member.version,
            signing_key_id=signer.key_id,
            signing_scheme=signer.scheme,
            signing_approval_reference=signer.approval_reference,
            safety=await safety_review(c, prescription, knowledge),
            expires_at=c.at + timedelta(minutes=5),
        )
        intent.payload_hash = digest(
            signature_payload(prescription, intent, c.actor.authority_id, c.actor.epoch)
        )
        await c.uow.records.save(intent, new=True)
        return intent

    async def issue(c: Context) -> IssuedPrescription:
        intent = await c.load("prescription_intent", c.command.target_id)
        p = c.command.payload
        require(
            intent.author_id == c.member.id
            and intent.status == "frozen"
            and intent.expires_at > c.at,
            "sign_intent_unavailable",
            409,
        )
        require(
            p["professional_confirmation"] and p["safety_acknowledged"],
            "professional_confirmation_required",
        )
        require(p["challenge"] == intent.challenge, "sign_challenge_mismatch", 409)
        # Prescribing a medication named like a recorded allergy needs a stated reason.
        require(
            not intent.safety["name_matches"] or bool(p["override_reason"].strip()),
            "allergy_match_override_required",
            422,
        )
        require(
            (signer.key_id, signer.scheme, signer.approval_reference)
            == (intent.signing_key_id, intent.signing_scheme, intent.signing_approval_reference),
            "signing_authority_changed",
            409,
        )
        prescription = await c.load("prescription", intent.prescription_id)
        scope = await c.owns(prescription.visit_id)
        patient = await c.load("patient", prescription.patient_id)
        visit = await c.load("visit", prescription.visit_id)
        require(visit.status == "active", "visit_not_active", 409)
        require(
            prescription.status == "draft"
            and prescription.version == intent.prescription_version
            and patient.chart_revision == intent.chart_revision
            and scope.id == intent.scope_id
            and scope.version == intent.scope_version
            and c.member.version == intent.membership_version,
            "sign_context_changed",
            409,
        )
        require(
            digest(signature_payload(prescription, intent, c.actor.authority_id, c.actor.epoch))
            == intent.payload_hash,
            "sign_content_changed",
            409,
        )
        issued = IssuedPrescription(
            facility_id=prescription.facility_id,
            patient_id=prescription.patient_id,
            visit_id=prescription.visit_id,
            prescription_id=prescription.id,
            intent_id=intent.id,
            prescriber_id=c.member.id,
            prescriber_name=c.member.display_name or c.member.role,
            items=prescription.items,
            valid_until=prescription.valid_until,
            repeats_allowed=prescription.repeats_allowed,
            note=prescription.note,
            safety=intent.safety,
            safety_override_reason=p["override_reason"],
            payload_hash=intent.payload_hash,
            # Obtained by the signing workflow before this transaction opened.
            signature=c.command.evidence["signature"],
            signing_key_id=signer.key_id,
            signing_scheme=signer.scheme,
            signing_approval_reference=signer.approval_reference,
            replaces_id=prescription.replaces_id,
            issued_at=c.at,
        )
        await c.uow.records.save(issued, new=True)
        prescription.status = "issued"
        await c.change(prescription)
        intent.status = "consumed"
        await c.change(intent)
        if prescription.replaces_id:
            replaced = await c.load("prescription", prescription.replaces_id)
            require(replaced.status == "issued", "prescription_not_replaceable", 409)
            replaced.status, replaced.ended_at, replaced.ended_by = "replaced", c.at, c.member.id
            replaced.ended_reason = "Replaced by a new prescription"
            await c.change(replaced)
        await c.touch_chart(patient.id)
        return issued

    commands.register("prescription.draft", draft, "visit", scope_required=True)
    commands.register("prescription.update", update, "prescription", scope_required=True)
    commands.register("prescription.freeze", freeze, "prescription", scope_required=True)
    commands.register("prescription.issue", issue, "prescription_intent", scope_required=True)
    commands.register("prescription.cancel", cancel, "prescription", scope_required=True)
