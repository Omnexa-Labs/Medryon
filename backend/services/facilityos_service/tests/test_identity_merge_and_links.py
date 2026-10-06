from datetime import timedelta

import pytest
from app.domain.errors import RuleViolation
from app.domain.records import identifier, now
from app.infrastructure.persistence.frontdoor_models import PatientLinkRow
from conftest import SECRET
from shared.auth import issue_access_token
from sqlalchemy import select, update
from test_clinical_journey import intent, journey, sign
from test_front_door import arrive, register
from test_structured_chart import payload

ROOT = "/v1/facilityos"


async def second_record(h, first):
    other = await register(
        h,
        "D-9",
        "Patient Synthetic",
        acknowledged_candidates=[first["id"]],
        duplicate_review_reason="Registered without the earlier folder",
    )
    visit = await arrive(h, other)
    await h.command(
        "registrar", "visit.assign", {"receiver_id": h.members["cover"].id}, visit["id"], 1
    )
    review = (await h.workspace.frontdoor.identity(h.actors["registrar"], other["id"]))["reviews"][
        0
    ]
    return other, visit, review


async def decide(h, review, decision, surviving=None, version=1):
    body = {"decision": decision, "surviving_id": surviving, "reason": "Synthetic evidence"}
    return await h.command("registrar", "identity.resolve", body, review["id"], version)


async def allergies(h, role, patient):
    chart = await h.workspace.queries.chart(h.actors[role], patient["id"])
    return [(f["label"], f["origin_mrn"]) for f in chart["structured"]["allergy"]["items"]]


async def test_duplicate_decision_merges_the_view_and_reopening_splits_it(harness):
    h = harness
    patient, visit, _, _, draft = await journey(h)
    other, other_visit, review = await second_record(h, patient)
    mine = (
        await h.command(
            "clinician", "allergy.record", payload(label="Recorded on first"), visit["id"], 2
        )
    )["resource"]
    theirs = (
        await h.command(
            "cover", "allergy.record", payload(label="Recorded on second"), other_visit["id"], 2
        )
    )["resource"]
    assert await allergies(h, "clinician", patient) == [("Recorded on first", None)]
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.chart.history(
            h.actors["clinician"], "allergy", theirs["id"], after=0, limit=5
        )
    frozen = await intent(h, draft)
    await decide(h, review, "duplicate", patient["id"])
    # Both care teams now see every fact, each named by the record it was written on.
    assert await allergies(h, "clinician", patient) == [
        ("Recorded on first", None),
        ("Recorded on second", "D-9"),
    ]
    assert await allergies(h, "cover", other) == [
        ("Recorded on first", "TEST-1"),
        ("Recorded on second", None),
    ]
    history = await h.workspace.chart.history(
        h.actors["clinician"], "allergy", theirs["id"], after=0, limit=5
    )
    assert history["items"][0]["id"] == theirs["id"]
    # The merge changed what the signer reviewed.
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, frozen)
    section = (await h.workspace.queries.chart(h.actors["clinician"], patient["id"]))["structured"][
        "allergy"
    ]
    review_body = dict(
        section="allergy",
        facts_hash=section["facts_hash"],
        decision="none_reported",
        source="patient",
        source_detail="Asked the patient",
    )
    with pytest.raises(RuleViolation, match="current_facts_require_resolution"):
        await h.command("clinician", "chart.review", review_body, visit["id"], 2)
    reviewed = await h.command(
        "clinician", "chart.review", {**review_body, "decision": "reviewed"}, visit["id"], 2
    )
    assert sorted(reviewed["resource"]["fact_ids"]) == sorted([mine["id"], theirs["id"]])
    # Evidence stays on its own record: it cannot be superseded from the other record.
    correction = payload(
        label="Rewritten", amends_id=theirs["id"], correction_reason="From the other record"
    )
    with pytest.raises(RuleViolation, match="patient_context_mismatch"):
        await h.command("clinician", "allergy.record", correction, visit["id"], 2)
    # A later fact on either record makes the other record's review stale.
    await h.command("cover", "allergy.record", payload(label="Later"), other_visit["id"], 2)
    section = (await h.workspace.queries.chart(h.actors["clinician"], patient["id"]))["structured"][
        "allergy"
    ]
    assert section["reviews"][0]["stale"] is True and len(section["items"]) == 3
    await decide(h, review, "open", version=2)
    assert await allergies(h, "clinician", patient) == [("Recorded on first", None)]
    assert len(await allergies(h, "cover", other)) == 2
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.chart.history(
            h.actors["clinician"], "allergy", theirs["id"], after=0, limit=5
        )


async def test_merged_view_gives_no_note_access_and_chains_stay_one_person(harness):
    h = harness
    patient, _visit, *_ = await journey(h)
    other, other_visit, review = await second_record(h, patient)
    await decide(h, review, "duplicate", patient["id"])
    # Structured facts are shared; visits, notes and observations stay scoped.
    chart = await h.workspace.queries.chart(h.actors["cover"], other["id"])
    assert [v["id"] for v in chart["visits"]] == [other_visit["id"]]
    assert chart["drafts"] == [] and chart["encounters"] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    third = await register(
        h,
        "D-10",
        "Synthetic Patient",
        acknowledged_candidates=[patient["id"], other["id"]],
        duplicate_review_reason="Third folder",
    )
    reviews = (await h.workspace.frontdoor.identity(h.actors["registrar"], third["id"]))["reviews"]
    with_first = next(r for r in reviews if r["other"]["id"] == patient["id"])
    await decide(h, with_first, "duplicate", third["id"])
    from app.application.person import person_ids
    from app.infrastructure.persistence.repository import SqlRepository

    async with h.sessions() as session:
        group = await person_ids(SqlRepository(session), [other["id"]])
    assert set(group) == {patient["id"], other["id"], third["id"]}


async def test_account_link_is_confirmed_only_by_its_holder(harness):
    h = harness
    patient = await register(h, "L-1", "Linked Person", date_of_birth="1990-01-01")
    for role in ("nurse", "clinician", "administrator"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.command(role, "link.request", target=patient["id"], version=1)
    first = await h.command("registrar", "link.request", target=patient["id"], version=1, key="l")
    code = first["link_code"]
    assert len(code) == 10 and "code_hash" in first["resource"]
    # The code is disclosed once; a replay returns the receipt without it.
    replay = await h.command("registrar", "link.request", target=patient["id"], version=1, key="l")
    assert "link_code" not in replay and replay["resource"]["id"] == first["resource"]["id"]
    with pytest.raises(RuleViolation, match="patient_link_exists"):
        await h.command("registrar", "link.request", target=patient["id"], version=1)
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], patient["id"])
    assert [link["status"] for link in detail["links"]] == ["pending"]
    assert not {"code_hash", "medapp_subject"} & set(detail["links"][0])

    def holder(subject):
        token = issue_access_token(subject=subject, role="patient", secret=SECRET)
        return {"Authorization": "Bearer " + token}

    account, stranger = identifier(), identifier()
    confirm = ROOT + "/me/links/confirm"
    assert (await h.client.post(confirm, json={"code": code})).status_code == 401
    wrong = await h.client.post(confirm, headers=holder(account), json={"code": "AAAAAAAAAA"})
    assert wrong.status_code == 409 and wrong.json()["error"]["code"] == "link_code_unavailable"
    spaced = f"{code[:5]}-{code[5:]}".lower()
    done = await h.client.post(confirm, headers=holder(account), json={"code": spaced})
    assert done.status_code == 200, done.text
    assert done.json()["facility_name"] == "Synthetic clinic" and "patient" not in done.text
    # Single use.
    again = await h.client.post(confirm, headers=holder(stranger), json={"code": code})
    assert again.status_code == 409
    async with h.sessions() as session:
        row = await session.scalar(select(PatientLinkRow))
        assert (row.status, row.medapp_subject) == ("active", account)
    mine = (await h.client.get(ROOT + "/me/links", headers=holder(account))).json()["items"]
    assert [m["id"] for m in mine] == [first["resource"]["id"]]
    assert (await h.client.get(ROOT + "/me/links", headers=holder(stranger))).json()["items"] == []
    # The same account on a second local record is refused: that is a duplicate to resolve.
    other = await register(h, "L-2", "Other Person", date_of_birth="1991-01-01")
    second = await h.command("registrar", "link.request", target=other["id"], version=1)
    clash = await h.client.post(
        confirm, headers=holder(account), json={"code": second["link_code"]}
    )
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "account_already_linked"
    link_id = first["resource"]["id"]
    revoke = ROOT + f"/me/links/{link_id}/revoke"
    assert (await h.client.post(revoke, headers=holder(stranger))).status_code == 404
    assert (await h.client.post(revoke, headers=holder(account))).status_code == 200
    assert (await h.client.post(revoke, headers=holder(account))).status_code == 404
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], patient["id"])
    assert detail["links"][0]["ended_by"] == "account_holder"


async def test_staff_end_expiry_and_api_contract(harness):
    h = harness
    patient = await register(h, "L-3", "Expiring Person")
    headers = {**h.headers["registrar"], "Idempotency-Key": "request"}
    path = ROOT + f"/patients/{patient['id']}/medapp-link"
    assert (await h.client.post(path, headers=headers)).status_code == 428
    created = await h.client.post(path, headers={**headers, "If-Match": "1"})
    assert created.status_code == 201 and len(created.json()["link_code"]) == 10
    link = created.json()["resource"]
    async with h.sessions.begin() as session:
        await session.execute(
            update(PatientLinkRow).values(expires_at=now() - timedelta(seconds=1))
        )
    token = issue_access_token(subject=identifier(), role="patient", secret=SECRET)
    expired = await h.client.post(
        ROOT + "/me/links/confirm",
        headers={"Authorization": "Bearer " + token},
        json={"code": created.json()["link_code"]},
    )
    assert expired.status_code == 409
    # An expired request is closed and replaced; it never becomes confirmable again.
    renewed = await h.command("registrar", "link.request", target=patient["id"], version=1)
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], patient["id"])
    assert [x["status"] for x in detail["links"]] == ["ended", "pending"]
    assert detail["links"][0]["id"] == link["id"]
    end = ROOT + f"/patient-links/{renewed['resource']['id']}/end"
    ended = await h.client.post(
        end,
        headers={**h.headers["registrar"], "Idempotency-Key": "end", "If-Match": "1"},
        json={"reason": "Requested on the wrong record"},
    )
    assert ended.status_code == 200 and ended.json()["resource"]["status"] == "ended"
    assert "link_code" not in ended.json()
    denied = await h.client.post(
        end,
        headers={**h.headers["nurse"], "Idempotency-Key": "end2", "If-Match": "2"},
        json={"reason": "x"},
    )
    assert denied.status_code == 403
    late = await h.client.post(
        ROOT + "/me/links/confirm",
        headers={"Authorization": "Bearer " + token},
        json={"code": renewed["link_code"]},
    )
    assert late.status_code == 409


async def test_link_code_guessing_is_limited_per_account(harness):
    from app.infrastructure.persistence.control import LinkAttempt

    h = harness
    patient = await register(h, "L-9", "Guessed Person")
    link = await h.command("registrar", "link.request", target=patient["id"], version=1)

    def holder(subject):
        token = issue_access_token(subject=subject, role="patient", secret=SECRET)
        return {"Authorization": "Bearer " + token}

    guesser, owner = identifier(), identifier()
    confirm = ROOT + "/me/links/confirm"

    async def guess(subject, code="AAAAAAAAAA"):
        return (
            await h.client.post(confirm, headers=holder(subject), json={"code": code})
        ).status_code

    assert [await guess(guesser) for _ in range(5)] == [409] * 5
    # Further attempts are refused before any code is looked up, even the right one.
    assert await guess(guesser, link["link_code"]) == 429
    refused = await h.client.post(confirm, headers=holder(guesser), json={"code": "AAAAAAAAAA"})
    assert refused.json()["error"]["code"] == "link_attempts_exceeded"
    # Another account is unaffected, and a success clears its own count.
    assert await guess(owner) == 409
    assert await guess(owner, link["link_code"]) == 200
    async with h.sessions() as session:
        assert await session.get(LinkAttempt, owner) is None
    # The window ends after fifteen minutes.
    async with h.sessions.begin() as session:
        await session.execute(
            update(LinkAttempt).values(window_started_at=now() - timedelta(minutes=16))
        )
    assert await guess(guesser) == 409
