import asyncio
from datetime import timedelta

import pytest
from app.api.chart_schemas import AllergyInput, ConditionInput, HistoryInput, MedicationInput
from app.domain.errors import RuleViolation
from app.domain.records import identifier, now
from app.infrastructure.persistence.chart_models import AllergyRow
from app.infrastructure.persistence.models import MembershipRow, ScopeRow, VisitRow
from sqlalchemy import select, update
from test_clinical_journey import intent, journey, sign

SCHEMAS = {
    "allergy": AllergyInput,
    "medication": MedicationInput,
    "history": HistoryInput,
    "condition": ConditionInput,
}
EXTRA = {
    "allergy": {"reaction": "Synthetic reported rash", "severity": "unknown"},
    "medication": {"dose": "Unknown", "route": "Unknown", "frequency": "Unknown"},
    "history": {"category": "medical", "detail": "Synthetic patient account"},
    "condition": {"classification": "problem"},
}


def payload(kind="allergy", **changes):
    return SCHEMAS[kind](
        **(
            dict(
                label="Synthetic " + kind,
                source="patient",
                source_detail="Patient interview",
                effective_at=now() - timedelta(minutes=1),
            )
            | EXTRA[kind]
            | changes
        )
    ).model_dump()


async def record(h, visit, kind="allergy", role="clinician", data=None, key=None):
    return await h.command(role, kind + ".record", data or payload(kind), visit["id"], 2, key)


async def chart(h, patient, role="clinician"):
    return await h.workspace.queries.chart(h.actors[role], patient["id"])


async def review(h, visit, section, facts_hash, decision="reviewed", key=None):
    return await h.command(
        "clinician",
        "chart.review",
        dict(
            section=section,
            facts_hash=facts_hash,
            decision=decision,
            source="patient",
            source_detail="Reviewed with patient",
        ),
        visit["id"],
        2,
        key,
    )


@pytest.mark.parametrize("kind", SCHEMAS)
async def test_typed_fact_provenance_correction_and_signing_staleness(harness, kind):
    h = harness
    patient, visit, _, _, draft = await journey(h)
    frozen = await intent(h, draft)
    data = payload(kind)
    first = await record(h, visit, kind, data=data, key="first")
    assert first == await record(h, visit, kind, data=data, key="first")
    fact = first["resource"]
    assert fact["performer_id"] == h.members["clinician"].id
    assert fact["certainty"] == "unconfirmed" and fact["revision"] == 1
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, frozen)
    corrected = await record(
        h,
        visit,
        kind,
        data={
            **data,
            "label": "Corrected report",
            "amends_id": fact["id"],
            "correction_reason": "Patient clarified label",
        },
    )
    with pytest.raises(RuleViolation, match="fact_already_superseded"):
        await record(
            h,
            visit,
            kind,
            data={**data, "amends_id": fact["id"], "correction_reason": "Stale correction"},
        )
    current = (await chart(h, patient))["structured"][kind]["items"]
    assert [r["id"] for r in current] == [corrected["resource"]["id"]]
    history = await h.workspace.chart.history(
        h.actors["clinician"], kind, fact["id"], after=0, limit=1
    )
    assert history["items"][0]["label"] == data["label"] and history["next_cursor"] == "1"
    tail = await h.workspace.chart.history(
        h.actors["clinician"], kind, fact["id"], after=1, limit=1
    )
    assert tail["items"][0]["revision"] == 2 and tail["next_cursor"] is None


async def test_negative_unknown_and_stale_section_review(harness):
    h = harness
    patient, visit, _, _, draft = await journey(h)
    before = (await chart(h, patient))["structured"]["allergy"]
    assert before["items"] == [] and before["reviews"] == []
    negative = await review(h, visit, "allergy", before["facts_hash"], "none_reported")
    assert negative["resource"]["fact_ids"] == []
    frozen = await intent(h, draft)
    await record(h, visit)
    after = (await chart(h, patient))["structured"]["allergy"]
    assert after["reviews"][0]["stale"] is True
    with pytest.raises(RuleViolation, match="chart_review_stale"):
        await review(h, visit, "allergy", before["facts_hash"])
    with pytest.raises(RuleViolation, match="current_facts_require_resolution"):
        await review(h, visit, "allergy", after["facts_hash"], "none_reported")
    await review(h, visit, "allergy", after["facts_hash"], "unable_to_review")
    assert (await chart(h, patient))["structured"]["allergy"]["reviews"][0][
        "decision"
    ] == "unable_to_review"
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, frozen)


async def test_nursing_reports_cannot_overwrite_clinical_confirmation(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    data = payload(certainty="confirmed")
    confirmed = (await record(h, visit, data=data))["resource"]
    for data2 in [data, payload(source="clinician")]:
        with pytest.raises(RuleViolation, match="clinical_confirmation_required"):
            await record(h, visit, role="nurse", data=data2)
    with pytest.raises(RuleViolation, match="clinical_confirmation_required"):
        await record(
            h,
            visit,
            role="nurse",
            data=payload(amends_id=confirmed["id"], correction_reason="Overwrite"),
        )
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await record(h, visit, kind="condition", role="nurse")
    reported = (await record(h, visit, role="nurse"))["resource"]
    await record(
        h,
        visit,
        role="nurse",
        data=payload(amends_id=reported["id"], correction_reason="Clarified report"),
    )
    assert len((await chart(h, patient, "nurse"))["structured"]["allergy"]["items"]) == 2


async def test_entered_in_error_preserves_content_and_rejects_forged_tombstone(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    data = payload()
    first = (await record(h, visit, data=data))["resource"]
    tombstone = {
        **data,
        "amends_id": first["id"],
        "correction_reason": "Wrong patient report",
        "status": "entered_in_error",
    }
    with pytest.raises(RuleViolation, match="error_marker_content_changed"):
        await record(h, visit, data={**tombstone, "label": "Silently replaced"})
    await record(h, visit, data=tombstone)
    current = (await chart(h, patient))["structured"]["allergy"]
    assert current["items"][0]["status"] == "entered_in_error"
    await review(h, visit, "allergy", current["facts_hash"], "none_reported")
    async with h.sessions() as s:
        assert (await s.get(AllergyRow, first["id"])).status == "active"


async def test_diagnosis_requires_own_open_encounter_but_allows_later_correction(harness):
    h = harness
    patient, visit, _, encounter, draft = await journey(h)
    data = payload("condition", classification="encounter_diagnosis", encounter_id=encounter["id"])
    diagnosis = (await record(h, visit, "condition", data=data))["resource"]
    await sign(h, await intent(h, draft))
    with pytest.raises(RuleViolation, match="open_encounter_required"):
        await record(h, visit, "condition", data=data)
    await record(
        h,
        visit,
        "condition",
        data={
            **data,
            "amends_id": diagnosis["id"],
            "correction_reason": "Later clarification",
            "certainty": "refuted",
        },
    )
    assert (await chart(h, patient))["structured"]["condition"]["items"][0][
        "certainty"
    ] == "refuted"


async def test_summary_across_visits_keeps_old_notes_scoped(harness):
    h = harness
    patient, visit, _scope, _, draft = await journey(h)
    first = (await record(h, visit))["resource"]
    await sign(h, await intent(h, draft))
    # Another encounter is assigned to cover: longitudinal facts, not the old visit notes.
    other = (
        await h.command(
            "registrar",
            "visit.create",
            {"patient_id": patient["id"], "service": "outpatient", "reason": "Return visit"},
        )
    )["resource"]
    await h.command(
        "registrar", "visit.assign", {"receiver_id": h.members["cover"].id}, other["id"], 1
    )
    covered = await chart(h, patient, "cover")
    assert covered["structured"]["allergy"]["items"][0]["id"] == first["id"]
    assert covered["signed_notes"] == [] and [v["id"] for v in covered["visits"]] == [other["id"]]
    await record(
        h,
        other,
        role="cover",
        data=payload(amends_id=first["id"], correction_reason="Return visit update"),
    )
    async with h.sessions.begin() as s:
        await s.execute(
            update(ScopeRow).where(ScopeRow.visit_id == other["id"]).values(ended_at=now())
        )
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.chart.history(
            h.actors["cover"], "allergy", first["id"], after=0, limit=30
        )


async def test_privilege_revocation_blocks_review_retry_and_receipt(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    summary = (await chart(h, patient))["structured"]["allergy"]
    receipt = await review(
        h, visit, "allergy", summary["facts_hash"], "none_reported", key="review"
    )
    async with h.sessions.begin() as s:
        await s.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["clinician"].id)
            .values(
                privileges=[p for p in h.members["clinician"].privileges if p != "allergy.record"]
            )
        )
    for call in [
        review(h, visit, "allergy", summary["facts_hash"], "none_reported", key="review"),
        h.workspace.queries.operation(h.actors["clinician"], receipt["operation_id"]),
    ]:
        with pytest.raises(RuleViolation, match="privilege_disallowed"):
            await call


async def test_cross_patient_correction_and_closed_visit_and_service_denial(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    original = (await record(h, visit))["resource"]
    other = (
        await h.command(
            "registrar", "patient.register", {"mrn": "OTHER", "display_name": "Other synthetic"}
        )
    )["resource"]
    v = (
        await h.command(
            "registrar",
            "visit.create",
            {"patient_id": other["id"], "service": "outpatient", "reason": "Other"},
        )
    )["resource"]
    await h.command(
        "registrar", "visit.assign", {"receiver_id": h.members["clinician"].id}, v["id"], 1
    )
    with pytest.raises(RuleViolation, match="patient_context_mismatch"):
        await record(
            h, v, data=payload(amends_id=original["id"], correction_reason="Wrong patient")
        )
    async with h.sessions.begin() as s:
        await s.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["nurse"].id)
            .values(service="different")
        )
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await record(h, visit, role="nurse")
    async with h.sessions.begin() as s:
        await s.execute(
            update(VisitRow).where(VisitRow.id == visit["id"]).values(status="completed")
        )
    with pytest.raises(RuleViolation, match="visit_closed"):
        await record(h, visit)


async def test_api_rejects_untrusted_fields_partial_codes_and_naive_time(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    headers = {**h.headers["clinician"], "Idempotency-Key": "fact", "If-Match": "2"}
    data = AllergyInput(**payload()).model_dump(mode="json")
    path = f"/v1/facilityos/visits/{visit['id']}/allergies"
    for changes in [
        {"performer_id": identifier()},
        {"code": "NO_SYSTEM"},
        {"effective_at": "2026-01-01T00:00:00"},
        {"status": "entered_in_error"},
        {"correction_reason": "No predecessor"},
    ]:
        r = await h.client.post(path, headers=headers, json={**data, **changes})
        assert r.status_code == 422, r.text
    r = await h.client.post(path, headers=headers, json=data)
    assert r.status_code == 201, r.text
    fact = r.json()["resource"]
    history_path = f"/v1/facilityos/chart-facts/allergy/{fact['id']}/history"
    assert (await h.client.get(history_path, headers=h.headers["nurse"])).status_code == 200
    for role, status in [("cover", 404), ("registrar", 403), ("administrator", 403)]:
        assert (await h.client.get(history_path, headers=h.headers[role])).status_code == status
    future = {**data, "effective_at": (now() + timedelta(days=1)).isoformat()}
    r = await h.client.post(path, headers={**headers, "Idempotency-Key": "future"}, json=future)
    assert r.status_code == 422


async def test_concurrent_corrections_do_not_branch(harness, postgres_only):
    h = harness
    _patient, visit, *_ = await journey(h)
    first = (await record(h, visit))["resource"]
    data = payload(amends_id=first["id"], correction_reason="Concurrent clarification")
    result = await asyncio.gather(
        record(h, visit, data=data),
        record(h, visit, role="nurse", data=data),
        return_exceptions=True,
    )
    # The nurse cannot amend clinical authorship; clinician remains the only successor.
    assert sum(isinstance(r, RuleViolation) for r in result) == 1
    initial = (await record(h, visit, role="nurse"))["resource"]
    data = payload(amends_id=initial["id"], correction_reason="Concurrent permitted edit")
    result = await asyncio.gather(
        record(h, visit, data=data),
        record(h, visit, role="nurse", data=data),
        return_exceptions=True,
    )
    assert (
        sum(isinstance(r, RuleViolation) and r.code == "fact_already_superseded" for r in result)
        == 1
    )
    async with h.sessions() as s:
        assert (
            len(
                (
                    await s.scalars(select(AllergyRow).where(AllergyRow.root_id == initial["id"]))
                ).all()
            )
            == 2
        )
