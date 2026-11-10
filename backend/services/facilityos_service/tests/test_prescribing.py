from datetime import timedelta

import pytest
from app.api.prescribing_routes import IssueInput, PrescriptionInput
from app.domain.errors import RuleViolation
from app.domain.prescribing import name_matches, words
from app.domain.records import now
from app.infrastructure.persistence.repository import SqlRepository
from test_clinical_journey import intent, journey, sign
from test_structured_chart import payload

ROOT = "/v1/facilityos"
TOMORROW = (now() + timedelta(days=30)).date().isoformat()


def item(**changes):
    return (
        dict(
            medication="Synthetic medicine",
            form="tablet",
            strength="500 mg",
            dose="1 tablet",
            route="oral",
            frequency="three times daily",
            duration="5 days",
            quantity="15",
            indication="Synthetic indication",
        )
        | changes
    )


def content(**changes):
    fields = dict(items=[item()], valid_until=TOMORROW) | changes
    return PrescriptionInput(**fields).model_dump()


async def draft(h, visit, role="clinician", **changes):
    return (await h.command(role, "prescription.draft", content(**changes), visit["id"], 2))[
        "resource"
    ]


async def freeze(h, record, version=1):
    return (
        await h.command("clinician", "prescription.freeze", target=record["id"], version=version)
    )["resource"]


async def issue(h, frozen, key=None, role="clinician", **changes):
    body = IssueInput(
        challenge=frozen["challenge"],
        professional_confirmation=True,
        safety_acknowledged=True,
        **changes,
    ).model_dump()
    return await h.command(role, "prescription.issue", body, frozen["id"], 1, key)


async def chart(h, patient, role="clinician"):
    return await h.workspace.queries.chart(h.actors[role], patient["id"])


def test_literal_name_comparison_ignores_short_words():
    assert words("Amoxicillin 500 mg") == {"amoxicillin"}

    class Allergy:
        id, label = "a", "Penicillin (rash)"

    assert name_matches([item(medication="Penicillin V"), item()], [Allergy])[0]["item"] == 0
    assert name_matches([item(medication="Paracetamol")], [Allergy]) == []


async def test_draft_review_issue_and_what_each_role_sees(harness):
    h = harness
    patient, visit, _, _, note = await journey(h)
    for role in ("nurse", "registrar", "lab_technician"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await draft(h, visit, role)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await draft(h, visit, "cover")
    record = await draft(h, visit, repeats_allowed=2, note="Take with food")
    assert (record["status"], record["prescriber_id"]) == ("draft", h.members["clinician"].id)
    edited = await h.command(
        "clinician",
        "prescription.update",
        {
            "items": [item(quantity="21")],
            "valid_until": TOMORROW,
            "repeats_allowed": 2,
            "note": "Take with food",
        },
        record["id"],
        1,
    )
    assert edited["resource"]["items"][0]["quantity"] == "21"
    assert (await chart(h, patient, "nurse"))["prescriptions"] == []
    note_review = await intent(h, note)
    frozen = await freeze(h, record, 2)
    # The review states what was not checked instead of implying a clean result.
    assert frozen["safety"]["checks"] == {
        "allergy_name_match": "literal_name_comparison",
        "interactions": "unavailable",
        "duplicate_therapy": "unavailable",
        "dose_range": "unavailable",
        "knowledge_source": "none_approved",
        "medication_identity": "unavailable",
    }
    assert frozen["safety"]["medication_identity"]["reason"] == "not_configured"
    assert (
        frozen["safety"]["allergies"] == [] and frozen["safety"]["allergy_review"] == "not_reviewed"
    )
    with pytest.raises(ValueError):
        IssueInput(challenge=frozen["challenge"], professional_confirmation=True)
    with pytest.raises(RuleViolation, match="sign_challenge_mismatch"):
        await issue(h, {**frozen, "challenge": visit["id"]})
    issued = await issue(h, frozen, "issue-once")
    assert issued == await issue(h, frozen, "issue-once")
    issued = issued["resource"]
    assert issued["signature"] == "synthetic:" + frozen["payload_hash"]
    assert issued["items"][0]["quantity"] == "21" and issued["repeats_allowed"] == 2
    assert issued["prescriber_id"] == h.members["clinician"].id
    # Issuing changed the chart the note's signer reviewed.
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, note_review)
    for role in ("clinician", "nurse"):
        seen = await chart(h, patient, role)
        assert [p["status"] for p in seen["prescriptions"]] == ["issued"]
        assert [p["id"] for p in seen["issued_prescriptions"]] == [issued["id"]]
    with pytest.raises(RuleViolation, match="prescription_not_editable"):
        await h.command(
            "clinician",
            "prescription.update",
            {"items": [item()], "valid_until": TOMORROW, "repeats_allowed": 0, "note": ""},
            record["id"],
            3,
        )
    async with h.sessions.begin() as session:
        repository = SqlRepository(session)
        with pytest.raises(RuleViolation, match="immutable_clinical_record"):
            await repository.save(await repository.get("issued_prescription", issued["id"]))


async def test_review_binds_recorded_allergies_and_goes_stale_with_the_chart(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    allergy = (
        await h.command(
            "clinician",
            "allergy.record",
            payload(label="Penicillin", certainty="confirmed"),
            visit["id"],
            2,
        )
    )["resource"]
    await h.command(
        "nurse", "medication.record", payload("medication", label="Reported tablet"), visit["id"], 2
    )
    record = await draft(h, visit, items=[item(medication="Penicillin V"), item()])
    frozen = await freeze(h, record)
    safety = frozen["safety"]
    assert [a["label"] for a in safety["allergies"]] == ["Penicillin"]
    assert [m["label"] for m in safety["medications"]] == ["Reported tablet"]
    assert safety["name_matches"] == [
        {
            "item": 0,
            "medication": "Penicillin V",
            "allergy_id": allergy["id"],
            "allergy": "Penicillin",
        }
    ]
    with pytest.raises(RuleViolation, match="allergy_match_override_required"):
        await issue(h, frozen)
    # A new allergy after the review makes the review unusable, with or without a reason.
    await h.command("nurse", "allergy.record", payload(label="Latex"), visit["id"], 2)
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await issue(h, frozen, override_reason="Tolerated previously")
    section = (await chart(h, patient))["structured"]["allergy"]
    await h.command(
        "clinician",
        "chart.review",
        dict(
            section="allergy",
            facts_hash=section["facts_hash"],
            decision="reviewed",
            source="patient",
            source_detail="Asked",
        ),
        visit["id"],
        2,
    )
    again = await freeze(h, record)
    assert [a["label"] for a in again["safety"]["allergies"]] == ["Penicillin", "Latex"]
    assert again["safety"]["allergy_review"] == "reviewed"
    # Editing the draft after the review also invalidates it.
    await h.command(
        "clinician",
        "prescription.update",
        {
            "items": [item(medication="Penicillin V")],
            "valid_until": TOMORROW,
            "repeats_allowed": 0,
            "note": "",
        },
        record["id"],
        1,
    )
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await issue(h, again, override_reason="Tolerated previously")
    final = await freeze(h, record, 2)
    issued = (await issue(h, final, override_reason="Tolerated previously; no alternative"))[
        "resource"
    ]
    assert issued["safety_override_reason"].startswith("Tolerated")
    assert issued["safety"]["name_matches"][0]["allergy"] == "Penicillin"
    # A later fact makes the visit's allergy review out of date for the next prescription.
    await h.command("nurse", "allergy.record", payload(label="Eggs"), visit["id"], 2)
    later = await freeze(h, await draft(h, visit))
    assert later["safety"]["allergy_review"] == "review_out_of_date"


async def test_cancel_replace_validity_and_responsibility(harness):
    h = harness
    patient, visit, scope, _, note = await journey(h)
    past = await draft(h, visit, valid_until=(now() - timedelta(days=1)).date().isoformat())
    with pytest.raises(RuleViolation, match="prescription_validity_past"):
        await freeze(h, past)
    discarded = await h.command(
        "clinician", "prescription.cancel", {"reason": "Entered in error"}, past["id"], 1
    )
    assert discarded["resource"]["status"] == "cancelled"
    first = await draft(h, visit)
    await issue(h, await freeze(h, first))
    with pytest.raises(RuleViolation, match="prescription_not_replaceable"):
        await draft(h, visit, replaces_id=past["id"])
    second = await draft(h, visit, items=[item(dose="2 tablets")], replaces_id=first["id"])
    replacement = (await issue(h, await freeze(h, second)))["resource"]
    assert replacement["replaces_id"] == first["id"]
    statuses = {p["id"]: p["status"] for p in (await chart(h, patient))["prescriptions"]}
    assert (statuses[first["id"]], statuses[second["id"]]) == ("replaced", "issued")
    # The replaced prescription's issued record is still there, unchanged.
    assert len((await chart(h, patient))["issued_prescriptions"]) == 2
    with pytest.raises(RuleViolation, match="prescription_not_cancellable"):
        await h.command("clinician", "prescription.cancel", {"reason": "x"}, first["id"], 3)
    # Authority to withdraw follows responsibility for the visit.
    await sign(h, await intent(h, note))
    handoff = (
        await h.command(
            "clinician",
            "handoff.offer",
            {"receiver_id": h.members["cover"].id, "summary": "Prescription issued"},
            scope["id"],
            1,
        )
    )["resource"]
    await h.command("cover", "handoff.accept", target=handoff["id"], version=1)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("clinician", "prescription.cancel", {"reason": "x"}, second["id"], 2)
    withdrawn = await h.command(
        "cover", "prescription.cancel", {"reason": "Adverse reaction reported"}, second["id"], 2
    )
    assert withdrawn["resource"]["ended_by"] == h.members["cover"].id


async def test_prescribing_api_contract(harness):
    h = harness

    def headers(key, match=None, role="clinician"):
        return {
            **h.headers[role],
            "Idempotency-Key": key,
            **({"If-Match": str(match)} if match else {}),
        }

    _patient, visit, *_ = await journey(h)
    path = ROOT + f"/visits/{visit['id']}/prescriptions"
    body = {"items": [item()], "valid_until": TOMORROW}
    incomplete = {k: v for k, v in item().items() if k != "dose"}
    for invalid in [
        {"items": []},
        {"items": [incomplete]},
        {"items": [item(code="X")]},
        {"repeats_allowed": 12},
        {"valid_until": "soon"},
        {"status": "issued"},
        {"prescriber_id": visit["id"]},
    ]:
        bad = await h.client.post(path, headers=headers("bad", 2), json={**body, **invalid})
        assert bad.status_code == 422, bad.text
    assert (await h.client.post(path, headers=headers("d"), json=body)).status_code == 428
    assert (
        await h.client.post(path, headers=headers("n", 2, "nurse"), json=body)
    ).status_code == 403
    created = await h.client.post(path, headers=headers("d", 2), json=body)
    assert created.status_code == 201, created.text
    record = created.json()["resource"]
    frozen = await h.client.post(
        ROOT + f"/prescriptions/{record['id']}/issue-intents", headers=headers("f", 1)
    )
    assert frozen.status_code == 201, frozen.text
    review = frozen.json()["resource"]
    finalize = ROOT + f"/prescription-intents/{review['id']}/issue"
    confirm = {"challenge": review["challenge"], "professional_confirmation": True}
    assert (await h.client.post(finalize, headers=headers("i", 1), json=confirm)).status_code == 422
    done = await h.client.post(
        finalize, headers=headers("i", 1), json={**confirm, "safety_acknowledged": True}
    )
    assert done.status_code == 201, done.text
    assert done.json()["resource"]["signing_scheme"] == "synthetic_test_attestation"
    cancelled = await h.client.post(
        ROOT + f"/prescriptions/{record['id']}/cancel",
        headers=headers("c", 2),
        json={"reason": "Synthetic"},
    )
    assert cancelled.status_code == 200 and cancelled.json()["resource"]["status"] == "cancelled"
