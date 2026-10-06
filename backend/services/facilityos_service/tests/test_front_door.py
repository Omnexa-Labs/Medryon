import asyncio

import pytest
from app.api.frontdoor_schemas import ResolveInput, TriageInput
from app.api.schemas import PatientInput, VisitInput
from app.domain.errors import RuleViolation
from app.domain.frontdoor import name_key, normalize_identifier
from app.infrastructure.persistence.frontdoor_models import PatientIdentifierRow, TriageRow
from app.infrastructure.persistence.models import MembershipRow
from sqlalchemy import func, select, update
from test_clinical_journey import intent, journey, sign

ROOT = "/v1/facilityos"


async def register(h, mrn, name="Ama Mensah", key=None, **fields):
    data = PatientInput(mrn=mrn, display_name=name, **fields).model_dump()
    return (await h.command("registrar", "patient.register", data, key=key))["resource"]


async def arrive(h, patient, service="outpatient", **fields):
    data = VisitInput(
        patient_id=patient["id"], service=service, reason="Synthetic arrival", **fields
    ).model_dump()
    return (await h.command("registrar", "visit.create", data))["resource"]


def assessment(**changes):
    return TriageInput(
        **(
            dict(
                chief_complaint="Synthetic complaint",
                duration="2 days",
                acuity="urgent",
                consciousness="alert",
            )
            | changes
        )
    ).model_dump()


async def triage(h, visit, role="nurse", version=1, **changes):
    return (await h.command(role, "triage.record", assessment(**changes), visit["id"], version))[
        "resource"
    ]


async def waiting(h, role="registrar", **options):
    options = {"service": None, "after": None, "limit": 30} | options
    return await h.workspace.frontdoor.queue(h.actors[role], **options)


async def matches(h, name, **fields):
    found = await h.workspace.frontdoor.matches(
        h.actors["registrar"], {"display_name": name, **fields}
    )
    return {m["patient"]["id"]: m["reasons"] for m in found["items"]}


def test_comparison_keys_ignore_order_case_marks_and_phone_prefix():
    assert name_key("Mensah-Osei, Áma") == name_key("ama  MENSAH osei") == "ama mensah osei"
    assert normalize_identifier("phone", "+233 24 123 4567") == normalize_identifier(
        "phone", "024-123-4567"
    )
    assert normalize_identifier("national_id", "gha-123 456.7") == "GHA1234567"
    assert PatientInput(mrn="X", display_name="X", date_of_birth="19900203").date_of_birth == (
        "1990-02-03"
    )


async def test_possible_duplicates_require_acknowledgement_and_open_review(harness):
    h = harness
    card = [{"system": "national_id", "value": "GHA-000111222-3"}]
    phone = [{"system": "phone", "value": "0241234567"}]
    first = await register(
        h, "D-1", date_of_birth="1990-02-03", identifiers=card + phone, sex="female"
    )
    # A common name with a different known birth date is not flagged on name alone.
    assert await matches(h, "Ama Mensah", date_of_birth="1985-01-01") == {}
    assert await matches(h, "MENSAH, Ama", date_of_birth="1990-02-03") == {
        first["id"]: ["name_and_birth_date"]
    }
    assert await matches(h, "Ama Mensah") == {first["id"]: ["name_birth_date_unknown"]}
    assert await matches(
        h, "Mensah Ama", identifiers=[{"system": "phone", "value": "+233241234567"}]
    ) == {first["id"]: ["name_and_phone"]}
    # A shared family phone alone does not suggest the same person.
    assert await matches(h, "Kofi Boateng", identifiers=phone) == {}
    assert await matches(h, "Different Name", identifiers=card) == {first["id"]: ["identifier"]}
    with pytest.raises(RuleViolation, match="possible_duplicate_review_required"):
        await register(h, "D-2", "Different Name", identifiers=card)
    with pytest.raises(RuleViolation, match="duplicate_review_reason_required"):
        await register(
            h, "D-2", "Different Name", identifiers=card, acknowledged_candidates=[first["id"]]
        )
    fields = dict(
        identifiers=card,
        acknowledged_candidates=[first["id"]],
        duplicate_review_reason="Patient states a first visit; card number to be checked",
    )
    second = await register(h, "D-2", "Different Name", key="acknowledged", **fields)
    assert second == await register(h, "D-2", "Different Name", key="acknowledged", **fields)
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], second["id"])
    assert [i["value"] for i in detail["identifiers"]] == ["GHA-000111222-3"]
    assert len(detail["reviews"]) == 1
    review = detail["reviews"][0]
    assert (review["status"], review["reasons"], review["other"]["mrn"]) == (
        "open",
        ["identifier"],
        "D-1",
    )
    # The earlier record shows the same open pair.
    earlier = await h.workspace.frontdoor.identity(h.actors["registrar"], first["id"])
    assert earlier["reviews"][0]["id"] == review["id"]
    for role in ("clinician", "nurse", "administrator"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.workspace.frontdoor.identity(h.actors[role], second["id"])
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.workspace.frontdoor.matches(h.actors[role], {"display_name": "Ama Mensah"})


async def test_duplicate_decision_blocks_new_visits_without_merging_and_can_be_reopened(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    later = await register(
        h,
        "D-9",
        "Patient Synthetic",
        acknowledged_candidates=[patient["id"]],
        duplicate_review_reason="Registered at night without the earlier folder",
    )
    review = (await h.workspace.frontdoor.identity(h.actors["registrar"], later["id"]))["reviews"][
        0
    ]
    notice = (await h.workspace.queries.chart(h.actors["clinician"], patient["id"]))["identity"]
    assert notice == {
        "record_status": "active",
        "related_records": [{"status": "open", "mrn": "D-9"}],
    }
    with pytest.raises(ValueError, match="surviving record"):
        ResolveInput(decision="duplicate", reason="Same person")
    for role in ("clinician", "nurse"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.command(
                role, "identity.resolve", {"decision": "distinct", "reason": "x"}, review["id"], 1
            )
    decided = (
        await h.command(
            "registrar",
            "identity.resolve",
            ResolveInput(
                decision="duplicate", surviving_id=patient["id"], reason="Same card and folder"
            ).model_dump(),
            review["id"],
            1,
        )
    )["resource"]
    assert decided["status"] == "duplicate" and decided["history"][0]["reason"]
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], later["id"])
    assert detail["patient"]["record_status"] == "duplicate"
    assert detail["patient"]["duplicate_of"] == patient["id"]
    with pytest.raises(RuleViolation, match="patient_record_duplicate"):
        await arrive(h, later)
    # The surviving chart is untouched and still usable; nothing was merged.
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert chart["identity"]["related_records"] == [{"status": "duplicate", "mrn": "D-9"}]
    assert chart["visits"][0]["id"] == visit["id"]
    with pytest.raises(RuleViolation, match="identity_review_transition_invalid"):
        await h.command(
            "registrar",
            "identity.resolve",
            {"decision": "distinct", "surviving_id": None, "reason": "Skips reopening"},
            review["id"],
            2,
        )
    reopened = (
        await h.command(
            "registrar",
            "identity.resolve",
            {"decision": "open", "surviving_id": None, "reason": "Different birth certificates"},
            review["id"],
            2,
        )
    )["resource"]
    assert reopened["status"] == "open" and len(reopened["history"]) == 2
    await arrive(h, later)
    await h.command(
        "registrar",
        "identity.resolve",
        {"decision": "distinct", "surviving_id": None, "reason": "Confirmed two people"},
        review["id"],
        3,
    )
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert chart["identity"]["related_records"] == []


async def test_identifier_history_and_collision_review(harness):
    h = harness
    first = await register(h, "I-1", "First Person", date_of_birth="1980-01-01")
    second = await register(h, "I-2", "Second Person", date_of_birth="1981-01-01")
    insurance = {"system": "health_insurance", "value": "NHIS 1234 5678"}
    added = (await h.command("registrar", "patient.identify", insurance, first["id"], 1))[
        "resource"
    ]
    assert added["normalized"] == "NHIS12345678" and added["recorded_by"]
    with pytest.raises(RuleViolation, match="identifier_already_recorded"):
        await h.command(
            "registrar",
            "patient.identify",
            {"system": "health_insurance", "value": "nhis-1234-5678"},
            first["id"],
            1,
        )
    # The same strong identifier on another record opens a review instead of failing.
    await h.command("registrar", "patient.identify", insurance, second["id"], 1)
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], second["id"])
    assert detail["reviews"][0]["reasons"] == ["identifier"]
    assert detail["reviews"][0]["other"]["id"] == first["id"]
    retired = (
        await h.command(
            "registrar",
            "identifier.retire",
            {"reason": "Card belonged to a relative"},
            added["id"],
            1,
        )
    )["resource"]
    assert retired["status"] == "retired" and retired["value"] == insurance["value"]
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command("registrar", "identifier.retire", {"reason": "Again"}, added["id"], 1)
    # History is retained and the value can be recorded again after correction.
    await h.command("registrar", "patient.identify", insurance, first["id"], 1)
    async with h.sessions() as session:
        rows = await session.scalars(
            select(PatientIdentifierRow.status)
            .where(PatientIdentifierRow.patient_id == first["id"])
            .order_by(PatientIdentifierRow.recorded_at)
        )
        assert sorted(rows) == ["active", "retired"]
    assert await matches(h, "Unrelated", identifiers=[insurance]) == {
        first["id"]: ["identifier"],
        second["id"]: ["identifier"],
    }
    for role in ("nurse", "clinician", "administrator"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.command(role, "patient.identify", insurance, second["id"], 1)


async def test_search_uses_the_directory_scope(harness):
    h = harness
    patient, *_ = await journey(h)
    hidden = await register(
        h,
        "S-77",
        "Yaw Darko-Addo",
        date_of_birth="1970-05-05",
        identifiers=[{"system": "phone", "value": "020 999 8888"}],
    )

    async def found(role, text):
        page = await h.workspace.frontdoor.search(h.actors[role], text, after=None, limit=10)
        return {p["id"] for p in page["items"]}

    assert await found("registrar", "darko yaw") == {hidden["id"]}
    assert await found("registrar", "s-77") == {hidden["id"]}
    assert await found("registrar", "+233209998888") == {hidden["id"]}
    assert await found("registrar", "synthetic") == {patient["id"]}
    assert await found("registrar", "100%") == set()
    # Clinical roles search only patients already in their care scope.
    assert await found("clinician", "synthetic") == {patient["id"]}
    assert await found("clinician", "darko") == set()
    assert await found("cover", "synthetic") == set()
    assert await found("nurse", "test-1") == {patient["id"]}
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await found("administrator", "synthetic")
    for index in range(3):
        await register(h, f"PAGE-{index}", f"Paged Person{index}", date_of_birth="2000-01-01")
    page = await h.workspace.frontdoor.search(h.actors["registrar"], "paged", after=None, limit=2)
    rest = await h.workspace.frontdoor.search(
        h.actors["registrar"], "paged", after=page["next_cursor"], limit=2
    )
    assert len(page["items"]) == 2 and len(rest["items"]) == 1 and rest["next_cursor"] is None


async def test_queue_orders_by_acuity_then_arrival_and_pages(harness):
    h = harness
    visits = {}
    for name, mode in [("first", "walk_in"), ("second", "scheduled"), ("third", "walk_in")]:
        patient = await register(h, name.upper(), name.title() + " Waiting")
        visits[name] = await arrive(h, patient, arrival_mode=mode)
    crash = await arrive(h, await register(h, "CRASH", "Unknown Arrival"), arrival_mode="emergency")
    assert crash["queue_priority"] == 0 and crash["acuity"] is None

    async def order(role="registrar"):
        return [i["visit"]["id"] for i in (await waiting(h, role))["items"]]

    assert await order() == [crash["id"]] + [visits[n]["id"] for n in ("first", "second", "third")]
    await triage(h, visits["third"], acuity="very_urgent")
    await triage(h, visits["first"], acuity="routine")
    expected = [crash["id"], visits["third"]["id"], visits["second"]["id"], visits["first"]["id"]]
    assert await order() == expected and await order("nurse") == expected
    assert await order("clinician") == expected
    # An emergency arrival keeps the assessed category once a professional has triaged it.
    assert (await triage(h, crash, acuity="urgent"))["acuity"] == "urgent"
    assert (await order())[0] == visits["third"]["id"]
    page = await waiting(h, limit=3)
    rest = await waiting(h, limit=3, after=page["next_cursor"])
    assert [i["visit"]["id"] for i in page["items"] + rest["items"]] == await order()
    assert rest["next_cursor"] is None
    # Registration orders the queue but does not read the clinical assessment.
    assert all(i["triage"] is None for i in page["items"])
    nurse_view = (await waiting(h, "nurse"))["items"][0]
    assert nurse_view["triage"]["chief_complaint"] == "Synthetic complaint"
    assert nurse_view["patient"]["mrn"] == "THIRD"
    with pytest.raises(RuleViolation, match="invalid_cursor"):
        await waiting(h, after="not-a-cursor")
    for role in ("administrator", "credential_reviewer"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await waiting(h, role)


async def test_queue_and_triage_are_limited_to_the_assigned_service(harness):
    h = harness
    unit = (await h.workspace.administration.configuration(h.actors["administrator"]))["units"][0]
    await h.command(
        "administrator",
        "service.create",
        {"code": "dental", "display_name": "Dental", "unit_id": unit["id"]},
    )
    here = await arrive(h, await register(h, "HERE", "Outpatient Person"))
    there = await arrive(h, await register(h, "THERE", "Dental Person"), service="dental")
    everything = {i["visit"]["id"] for i in (await waiting(h))["items"]}
    assert everything == {here["id"], there["id"]}
    filtered = await waiting(h, service="dental")
    assert [i["visit"]["id"] for i in filtered["items"]] == [there["id"]]
    for role in ("nurse", "clinician"):
        # A requested service cannot widen a clinical member's own queue.
        seen = await waiting(h, role, service="dental")
        assert [i["visit"]["id"] for i in seen["items"]] == [here["id"]]
        with pytest.raises(RuleViolation, match="resource_unavailable"):
            await triage(h, there, role)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("clinician", "visit.claim", target=there["id"], version=1)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command(
            "nurse", "visit.close", {"outcome": "left_unseen", "reason": "x"}, there["id"], 1
        )
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await triage(h, here, "registrar")


async def test_triage_is_append_only_evidence_and_invalidates_frozen_review(harness):
    h = harness
    patient, visit, _, _, draft = await journey(h)
    frozen = await intent(h, draft)
    data = assessment(pain_score=6, red_flags="None reported", population_note="Adult")
    first = await h.command("nurse", "triage.record", data, visit["id"], 2, "triage-once")
    assert first == await h.command("nurse", "triage.record", data, visit["id"], 2, "triage-once")
    assert first["resource"]["revision"] == 1
    assert first["resource"]["performer_id"] == h.members["nurse"].id
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, frozen)
    with pytest.raises(RuleViolation, match="version_conflict"):
        await triage(h, visit, version=2, acuity="emergency", acuity_reason="Deteriorated")
    with pytest.raises(RuleViolation, match="retriage_reason_required"):
        await triage(h, visit, version=3, acuity="emergency")
    second = await triage(
        h, visit, "clinician", version=3, acuity="emergency", acuity_reason="Deteriorated"
    )
    assert second["revision"] == 2 and second["performer_role"] == "clinician"
    for role in ("nurse", "clinician"):
        chart = await h.workspace.queries.chart(h.actors[role], patient["id"])
        assert [t["acuity"] for t in chart["triage"]] == ["urgent", "emergency"]
        assert chart["visits"][0]["acuity"] == "emergency"
    from app.infrastructure.persistence.repository import SqlRepository

    async with h.sessions.begin() as session:
        repository = SqlRepository(session)
        record = await repository.get("triage", second["id"])
        with pytest.raises(RuleViolation, match="immutable_clinical_record"):
            await repository.save(record)
    for invalid in [{"pain_score": 11}, {"acuity": "blue"}, {"consciousness": "asleep"}]:
        with pytest.raises(ValueError):
            assessment(**invalid)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["nurse"].id)
            .values(privileges=["chart.read"])
        )
    with pytest.raises(RuleViolation, match="privilege_disallowed"):
        await triage(h, visit, version=4, acuity_reason="No privilege")
    async with h.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(TriageRow)) == 2


async def test_claim_gives_one_clinician_responsibility(harness):
    h = harness
    patient = await register(h, "CLAIM", "Claimed Person")
    visit = await arrive(h, patient)
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command("nurse", "visit.claim", target=visit["id"], version=1)
    assert (await h.workspace.queries.patients(h.actors["clinician"], after=None, limit=5))[
        "items"
    ] == []
    claimed = await h.command("clinician", "visit.claim", target=visit["id"], version=1, key="c")
    assert claimed["resource"]["holder_id"] == h.members["clinician"].id
    assert claimed == await h.command(
        "clinician", "visit.claim", target=visit["id"], version=1, key="c"
    )
    # An accepted visit is outside another clinician's scope, whatever revision is sent.
    for version in (1, 2):
        with pytest.raises(RuleViolation, match="resource_unavailable"):
            await h.command("cover", "visit.claim", target=visit["id"], version=version)
    assert (await waiting(h))["items"] == []
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert chart["visits"][0]["status"] == "active"
    # A replayed claim does not return the receipt once the claimant lost the scope.
    from app.infrastructure.persistence.models import ScopeRow

    async with h.sessions.begin() as session:
        await session.execute(update(ScopeRow).values(holder_id=h.members["cover"].id, version=2))
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("clinician", "visit.claim", target=visit["id"], version=1, key="c")
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.operation(h.actors["clinician"], claimed["operation_id"])


async def test_concurrent_claims_have_one_winner(harness, postgres_only):
    h = harness
    visit = await arrive(h, await register(h, "RACE-CLAIM", "Raced Person"))
    results = await asyncio.gather(
        *(
            h.command(role, "visit.claim", target=visit["id"], version=1)
            for role in ("clinician", "cover")
        ),
        return_exceptions=True,
    )
    assert sum(isinstance(r, dict) for r in results) == 1
    assert sum(isinstance(r, RuleViolation) for r in results) == 1


async def test_repeated_check_in_and_unseen_outcome(harness):
    h = harness
    patient = await register(h, "WAIT", "Waiting Person")
    visit = await arrive(h, patient)
    with pytest.raises(RuleViolation, match="waiting_visit_exists"):
        await arrive(h, patient)
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command(
            "clinician", "visit.close", {"outcome": "left_unseen", "reason": "x"}, visit["id"], 1
        )
    closed = (
        await h.command(
            "nurse",
            "visit.close",
            {"outcome": "left_unseen", "reason": "Called three times; not in waiting area"},
            visit["id"],
            1,
        )
    )["resource"]
    assert closed["status"] == "left_unseen" and closed["disposition"].startswith("Called")
    assert (await waiting(h))["items"] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await triage(h, visit, "clinician", version=2)
    # The outcome stays visible in the visit history and a later arrival is a new visit.
    history = await h.workspace.queries.visits(
        h.actors["registrar"], patient["id"], after=None, limit=10
    )
    assert [v["status"] for v in history["items"]] == ["left_unseen"]
    again = await arrive(h, patient)
    await h.command(
        "registrar", "visit.assign", {"receiver_id": h.members["clinician"].id}, again["id"], 1
    )
    with pytest.raises(RuleViolation, match="visit_already_assigned"):
        await h.command(
            "registrar", "visit.close", {"outcome": "cancelled", "reason": "x"}, again["id"], 2
        )


async def test_front_door_api_contract(harness):
    h = harness

    def headers(role, key, match=None):
        return {
            **h.headers[role],
            "Idempotency-Key": key,
            **({"If-Match": str(match)} if match else {}),
        }

    body = {
        "mrn": "API-FD-1",
        "display_name": "Efua Synthetic",
        "date_of_birth": "1995-04-04",
        "sex": "female",
        "identifiers": [{"system": "phone", "value": "0550001111"}],
    }
    created = await h.client.post(ROOT + "/patients", headers=headers("registrar", "p1"), json=body)
    assert created.status_code == 201, created.text
    patient = created.json()["resource"]
    assert patient["sex"] == "female" and patient["record_status"] == "active"
    preview = await h.client.post(
        ROOT + "/patients/matches",
        headers=h.headers["registrar"],
        json={"display_name": "Synthetic Efua", "date_of_birth": "1995-04-04"},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["items"][0]["reasons"] == ["name_and_birth_date"]
    again = {**body, "mrn": "API-FD-2"}
    conflict = await h.client.post(
        ROOT + "/patients", headers=headers("registrar", "p2"), json=again
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "possible_duplicate_review_required"
    for invalid in [
        {**body, "identifiers": [{"system": "passport", "value": "X"}]},
        {**body, "sex": "F"},
        {**body, "name_key": "forged"},
        {**body, "record_status": "duplicate"},
    ]:
        response = await h.client.post(
            ROOT + "/patients", headers=headers("registrar", "bad"), json=invalid
        )
        assert response.status_code == 422, response.text
    search = await h.client.post(
        ROOT + "/patients/search", headers=h.headers["registrar"], json={"query": "efua"}
    )
    assert [p["id"] for p in search.json()["items"]] == [patient["id"]]
    short = await h.client.post(
        ROOT + "/patients/search", headers=h.headers["registrar"], json={"query": "e"}
    )
    assert short.status_code == 422
    identity = await h.client.get(
        ROOT + f"/patients/{patient['id']}/identity", headers=h.headers["registrar"]
    )
    assert identity.status_code == 200 and len(identity.json()["identifiers"]) == 1
    assert (
        await h.client.get(ROOT + f"/patients/{patient['id']}/identity", headers=h.headers["nurse"])
    ).status_code == 403
    visit = await h.client.post(
        ROOT + "/visits",
        headers=headers("registrar", "v1"),
        json={
            "patient_id": patient["id"],
            "service": "outpatient",
            "reason": "Synthetic",
            "arrival_mode": "referral",
        },
    )
    assert visit.status_code == 201 and visit.json()["resource"]["arrival_mode"] == "referral"
    visit_id = visit.json()["resource"]["id"]
    path = ROOT + f"/visits/{visit_id}/triage"
    assert (
        await h.client.post(path, headers=headers("nurse", "t1"), json=assessment())
    ).status_code == 428
    for invalid in [{"performer_id": patient["id"]}, {"revision": 9}, {"pain_score": -1}]:
        response = await h.client.post(
            path, headers=headers("nurse", "t-bad", 1), json={**assessment(), **invalid}
        )
        assert response.status_code == 422
    recorded = await h.client.post(path, headers=headers("nurse", "t1", 1), json=assessment())
    assert recorded.status_code == 201, recorded.text
    queue = await h.client.get(ROOT + "/queue?limit=1", headers=h.headers["clinician"])
    assert queue.status_code == 200
    assert queue.json()["items"][0]["triage"]["id"] == recorded.json()["resource"]["id"]
    assert (
        await h.client.get(ROOT + "/queue?after=bad", headers=h.headers["registrar"])
    ).status_code == 422
    assert (
        await h.client.get(ROOT + "/queue", headers=h.headers["administrator"])
    ).status_code == 403
    claim = await h.client.post(
        ROOT + f"/visits/{visit_id}/claim", headers=headers("clinician", "c1", 2)
    )
    assert claim.status_code == 200, claim.text
    close = await h.client.post(
        ROOT + f"/visits/{visit_id}/close",
        headers=headers("registrar", "x1", 3),
        json={"outcome": "cancelled", "reason": "Synthetic"},
    )
    assert close.status_code == 409


async def test_common_names_neither_hide_a_candidate_nor_skip_review(harness):
    h = harness
    ids = {}
    for day in range(1, 26):
        born = f"1990-01-{day:02d}"
        ids[born] = (await register(h, f"COMMON-{day}", "Kwame Mensah", date_of_birth=born))["id"]
    # Many same-name records with other birth dates do not crowd out the real candidate.
    for born in ("1990-01-01", "1990-01-25"):
        assert await matches(h, "Kwame Mensah", date_of_birth=born) == {
            ids[born]: ["name_and_birth_date"]
        }
    assert await matches(h, "Kwame Mensah", date_of_birth="1991-06-06") == {}
    preview = await h.workspace.frontdoor.matches(
        h.actors["registrar"], {"display_name": "Kwame Mensah"}
    )
    assert preview["truncated"] and len(preview["items"]) == 20
    # Too many to review cannot be acknowledged away; a birth date narrows them.
    with pytest.raises(RuleViolation, match="duplicate_candidates_exceed_review"):
        await register(
            h,
            "COMMON-X",
            "Kwame Mensah",
            acknowledged_candidates=list(ids.values())[:20],
            duplicate_review_reason="Unknown birth date",
        )
    await register(h, "COMMON-X", "Kwame Mensah", date_of_birth="1991-06-06")


async def test_demographic_correction_keeps_history_and_rechecks_duplicates(harness):
    from app.api.frontdoor_schemas import CorrectInput

    h = harness
    earlier = await register(h, "DC-1", "Abena Owusu", date_of_birth="1988-03-04")
    patient = await register(h, "DC-2", "Abina Owusu", date_of_birth="1988-03-04", sex="female")

    def body(**changes):
        return CorrectInput(
            **(
                dict(
                    display_name="Abina Owusu",
                    date_of_birth="1988-03-04",
                    sex="female",
                    identity_certainty="patient_reported",
                    reason="Checked against the national ID card",
                )
                | changes
            )
        ).model_dump()

    for role in ("nurse", "clinician", "administrator"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.command(role, "patient.correct", body(), patient["id"], 1)
    with pytest.raises(RuleViolation, match="no_change"):
        await h.command("registrar", "patient.correct", body(), patient["id"], 1)
    with pytest.raises(ValueError):
        body(reason="")
    with pytest.raises(ValueError):
        body(date_of_birth="2999-01-01")
    corrected = body(display_name="Abena Owusu", identity_certainty="document_verified")
    change = await h.command("registrar", "patient.correct", corrected, patient["id"], 1, "c")
    assert change == await h.command(
        "registrar", "patient.correct", corrected, patient["id"], 1, "c"
    )
    change = change["resource"]
    assert change["before"]["display_name"] == "Abina Owusu"
    assert change["after"]["display_name"] == "Abena Owusu"
    assert change["changed_by"] == h.members["registrar"].id
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command("registrar", "patient.correct", body(sex="male"), patient["id"], 1)
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], patient["id"])
    assert detail["patient"]["display_name"] == "Abena Owusu"
    assert detail["patient"]["identity_certainty"] == "document_verified"
    assert [c["reason"] for c in detail["changes"]] == ["Checked against the national ID card"]
    # The corrected name now matches an earlier record, which opens a review instead of hiding it.
    assert [(r["other"]["id"], r["status"]) for r in detail["reviews"]] == [(earlier["id"], "open")]
    assert detail["reviews"][0]["opened_reason"].startswith("Details corrected")
    # Search finds the record under its corrected name only.
    found = await h.workspace.frontdoor.search(h.actors["registrar"], "abena", after=None, limit=10)
    assert {p["id"] for p in found["items"]} == {earlier["id"], patient["id"]}
    gone = await h.workspace.frontdoor.search(h.actors["registrar"], "abina", after=None, limit=10)
    assert gone["items"] == []
    again = await h.command(
        "registrar",
        "patient.correct",
        body(display_name="Abena Owusu", sex="other"),
        patient["id"],
        2,
    )
    assert again["resource"]["before"]["sex"] == "female"
    detail = await h.workspace.frontdoor.identity(h.actors["registrar"], patient["id"])
    assert len(detail["changes"]) == 2 and len(detail["reviews"]) == 1
    from app.infrastructure.persistence.repository import SqlRepository

    async with h.sessions.begin() as session:
        repository = SqlRepository(session)
        with pytest.raises(RuleViolation, match="immutable_clinical_record"):
            await repository.save(await repository.get("demographic_change", change["id"]))
    response = await h.client.post(
        ROOT + f"/patients/{patient['id']}/demographics",
        headers={**h.headers["registrar"], "Idempotency-Key": "api", "If-Match": "3"},
        json={**body(display_name="Abena Owusu", sex="female"), "mrn": "CHANGED"},
    )
    assert response.status_code == 422
