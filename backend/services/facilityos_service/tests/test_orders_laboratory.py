from datetime import timedelta

import pytest
from app.api.order_routes import OrderInput, ReportInput
from app.domain.errors import RuleViolation
from app.domain.records import now
from app.infrastructure.persistence.escalation_models import EscalationRow
from app.infrastructure.persistence.models import MembershipRow
from app.infrastructure.persistence.order_models import ResultReviewRow
from app.infrastructure.persistence.repository import SqlRepository
from sqlalchemy import select, update
from test_clinical_journey import intent, journey, sign
from test_escalation import inbox, limits, notices, sweep

ROOT = "/v1/facilityos"
LAB = "lab_technician"


async def order(h, visit, role="clinician", visit_version=2, **fields):
    body = OrderInput(
        **(
            dict(
                test_name="Full blood count",
                specimen_type="Venous blood",
                performing_service="laboratory",
            )
            | fields
        )
    ).model_dump()
    return (await h.command(role, "order.create", body, visit["id"], visit_version))["resource"]


async def collect(h, record, role="nurse", mrn="TEST-1", name="Synthetic Patient", version=1):
    body = {
        "confirmed_mrn": mrn,
        "confirmed_name": name,
        "specimen_type": "",
        "collected_at": now() - timedelta(minutes=1),
    }
    return (await h.command(role, "specimen.collect", body, record["id"], version))["resource"]


def values(flag="normal", value="13.2"):
    return [
        {
            "analyte": "Haemoglobin",
            "value": value,
            "unit": "g/dL",
            "reference_range": "12-16",
            "flag": flag,
        }
    ]


async def report(h, record, flag="normal", version=3, reason=""):
    body = ReportInput(values=values(flag), amendment_reason=reason).model_dump()
    return (await h.command(LAB, "result.record", body, record["id"], version))["resource"]


async def verified(h, visit, flag="normal", visit_version=2):
    """Order through to a verified result; returns the order and result."""
    record = await order(h, visit, visit_version=visit_version)
    specimen = await collect(h, record)
    await h.command(
        LAB, "specimen.receive", {"accession": specimen["accession"]}, specimen["id"], 1
    )
    entry = await report(h, record, flag)
    result = (await h.command(LAB, "result.verify", target=entry["id"], version=1))["resource"]
    return record, result


async def review_of(h, result):
    async with h.sessions() as session:
        row = await session.scalar(
            select(ResultReviewRow).where(ResultReviewRow.result_id == result["id"])
        )
        return {"id": row.id, "version": row.version, "status": row.status, "owner": row.owner_id}


async def test_order_to_verified_result_and_closed_review(harness):
    h = harness
    patient, visit, _, _, draft = await journey(h)
    for role in ("nurse", "registrar", LAB):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await order(h, visit, role)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await order(h, visit, "cover")
    with pytest.raises(RuleViolation, match="service_unavailable"):
        await order(h, visit, performing_service="missing")
    record = await order(h, visit, priority="urgent", clinical_note="Pallor")
    assert (record["status"], record["owner_id"], record["requester_service"]) == (
        "requested",
        h.members["clinician"].id,
        "outpatient",
    )
    assert [
        o["id"]
        for o in (await h.workspace.queries.chart(h.actors["nurse"], patient["id"]))["orders"]
    ] == [record["id"]]
    worklist = await h.workspace.laboratory.worklist(h.actors[LAB], after=None, limit=10)
    item = worklist["items"][0]
    # The laboratory identifies the patient and the request; it has no chart.
    assert item["patient"]["mrn"] == "TEST-1" and item["order"]["clinical_note"] == "Pallor"
    assert set(item) == {"order", "patient", "specimens", "reports", "result"}
    for role in ("nurse", "registrar", "clinician"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.workspace.laboratory.worklist(h.actors[role], after=None, limit=10)
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.workspace.queries.chart(h.actors[LAB], patient["id"])
    # A specimen taken from someone else is blocked before it exists.
    for wrong in ({"mrn": "TEST-2"}, {"name": "Another Patient"}):
        with pytest.raises(RuleViolation, match="patient_identity_mismatch"):
            await collect(h, record, **wrong)
    specimen = await collect(h, record, mrn="test-1")
    assert specimen["accession"] and specimen["collected_by"] == h.members["nurse"].id
    with pytest.raises(RuleViolation, match="order_not_awaiting_specimen"):
        await collect(h, record, version=2)
    with pytest.raises(RuleViolation, match="order_not_in_laboratory"):
        await report(h, record, version=2)
    with pytest.raises(RuleViolation, match="specimen_identity_mismatch"):
        await h.command(LAB, "specimen.receive", {"accession": "WRONG"}, specimen["id"], 1)
    received = await h.command(
        LAB, "specimen.receive", {"accession": specimen["accession"].lower()}, specimen["id"], 1
    )
    assert received["resource"]["status"] == "received"
    frozen = await intent(h, draft)
    entry = await report(h, record)
    # A working entry is not a result: the clinician sees nothing yet.
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert chart["results"] == [] and chart["orders"][0]["status"] == "in_progress"
    edited = await h.command(
        LAB,
        "result.update",
        {"values": values(value="13.4"), "comment": "Repeat run"},
        entry["id"],
        1,
    )
    assert edited["resource"]["values"][0]["value"] == "13.4"
    result = await h.command(LAB, "result.verify", target=entry["id"], version=2, key="v")
    assert result == await h.command(LAB, "result.verify", target=entry["id"], version=2, key="v")
    result = result["resource"]
    assert (result["revision"], result["status"], result["critical"], result["self_verified"]) == (
        1,
        "final",
        False,
        True,
    )
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command(LAB, "result.update", {"values": values(), "comment": ""}, entry["id"], 2)
    with pytest.raises(RuleViolation, match="sign_context_changed"):
        await sign(h, frozen)
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert chart["orders"][0]["status"] == "reported"
    assert [r["values"][0]["value"] for r in chart["results"]] == ["13.4"]
    assert [r["status"] for r in chart["result_reviews"]] == ["open"]
    assert (await h.workspace.laboratory.worklist(h.actors[LAB], after=None, limit=10))[
        "items"
    ] == []
    assert [n["category"] for n in (await notices(h, "clinician"))["items"]] == ["result_ready"]
    # A non-critical result is the owner's alone: nothing is raised to the service.
    assert (await inbox(h, "cover"))["items"] == []
    mine = await h.workspace.orders.reviews(h.actors["clinician"], after=None, limit=10)
    review = mine["items"][0]
    assert (review["test_name"], review["patient"]["mrn"]) == ("Full blood count", "TEST-1")
    assert (await h.workspace.orders.reviews(h.actors["cover"], after=None, limit=10))[
        "items"
    ] == []
    for action in ("result.acknowledge", "result.take"):
        with pytest.raises(
            RuleViolation, match=r"resource_unavailable|result_review_not_escalated"
        ):
            await h.command("cover", action, target=review["id"], version=1)
    acknowledged = await h.command(
        "clinician", "result.acknowledge", target=review["id"], version=1
    )
    assert acknowledged["resource"]["status"] == "acknowledged"
    with pytest.raises(RuleViolation, match="result_review_not_open"):
        await h.command("clinician", "result.acknowledge", target=review["id"], version=2)
    closed = await h.command(
        "clinician",
        "result.resolve",
        {"outcome": "no_action", "evidence": "Within range; no change to plan"},
        review["id"],
        2,
    )
    assert (closed["resource"]["status"], closed["resource"]["outcome"]) == (
        "resolved",
        "no_action",
    )
    assert (await h.workspace.orders.reviews(h.actors["clinician"], after=None, limit=10))[
        "items"
    ] == []
    async with h.sessions.begin() as session:
        repository = SqlRepository(session)
        with pytest.raises(RuleViolation, match="immutable_clinical_record"):
            await repository.save(await repository.get("lab_result", result["id"]))


async def test_critical_result_is_raised_at_once_and_can_be_taken_over(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    _record, result = await verified(h, visit, "critical")
    assert result["critical"] is True
    review = await review_of(h, result)
    # Raised in the verifying transaction, without waiting for a timer.
    item = (await inbox(h, "cover"))["items"][0]
    assert (item["subject_kind"], item["subject_id"]) == ("result_unacknowledged", review["id"])
    assert item["review"] == {
        "id": review["id"],
        "version": 1,
        "critical": True,
        "owner_name": "",
        "mine": False,
    }
    assert item["patient"] == {"id": patient["id"], "mrn": "TEST-1"}
    assert "Haemoglobin" not in str(item) and "13.2" not in str(item)
    for role in ("clinician", "cover", "nurse"):
        assert "critical_result" in [n["category"] for n in (await notices(h, role))["items"]]
    assert await sweep(h) == 0
    # Until a colleague takes it over, the result gives them no chart access.
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command("nurse", "result.take", target=review["id"], version=1)
    taken = await h.command("cover", "result.take", target=review["id"], version=1, key="take")
    assert taken == await h.command(
        "cover", "result.take", target=review["id"], version=1, key="take"
    )
    assert taken["resource"]["owner_id"] == h.members["cover"].id
    chart = await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    assert chart["results"][0]["critical"] is True
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("clinician", "result.acknowledge", target=review["id"], version=2)
    await h.command("cover", "result.acknowledge", target=review["id"], version=2)
    assert (await inbox(h, "cover"))["items"] == []
    async with h.sessions() as session:
        row = await session.scalar(select(EscalationRow))
        assert (row.status, row.resolution) == ("resolved", "result_acknowledged")
    await h.command(
        "cover",
        "result.resolve",
        {"outcome": "action_taken", "evidence": "Patient recalled; transfusion arranged"},
        review["id"],
        3,
    )
    # The closed review no longer keeps the chart open to the colleague.
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["cover"], patient["id"])


async def test_amendment_creates_a_new_obligation(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    record, result = await verified(h, visit)
    first = await review_of(h, result)
    with pytest.raises(RuleViolation, match="amendment_reason_required"):
        await report(h, record, version=4)
    entry = await report(h, record, "critical", version=4, reason="Sample mislabelled on analyser")
    amended = (await h.command(LAB, "result.verify", target=entry["id"], version=1))["resource"]
    assert (amended["revision"], amended["status"], amended["critical"]) == (2, "amended", True)
    # The unanswered first version is superseded; the amendment needs its own answer.
    assert (await review_of(h, result))["status"] == "superseded"
    second = await review_of(h, amended)
    assert second["status"] == "open" and second["id"] != first["id"]
    with pytest.raises(RuleViolation, match="result_review_not_open"):
        await h.command("clinician", "result.acknowledge", target=first["id"], version=2)
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert sorted(r["revision"] for r in chart["results"]) == [1, 2]
    await h.command(
        "clinician",
        "result.resolve",
        {"outcome": "action_taken", "evidence": "Reviewed amended value"},
        second["id"],
        1,
    )
    # A resolved review is reopened by a later amendment as a new obligation.
    entry = await report(h, record, version=4, reason="Second correction")
    third = (await h.command(LAB, "result.verify", target=entry["id"], version=1))["resource"]
    assert (await review_of(h, amended))["status"] == "resolved"
    assert (await review_of(h, third))["status"] == "open"


async def test_rejected_specimen_returns_to_collection_and_cancel_rules(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    record = await order(h, visit)
    specimen = await collect(h, record)
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command("nurse", "specimen.reject", {"reason": "x"}, specimen["id"], 1)
    rejected = await h.command(
        LAB, "specimen.reject", {"reason": "Haemolysed sample"}, specimen["id"], 1
    )
    assert rejected["resource"]["status"] == "rejected"
    assert "specimen_rejected" in [n["category"] for n in (await notices(h, "clinician"))["items"]]
    again = await collect(h, record, role="clinician", version=3)
    assert again["id"] != specimen["id"] and again["accession"] != specimen["accession"]
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("cover", "order.cancel", {"reason": "x"}, record["id"], 4)
    await h.command(LAB, "specimen.receive", {"accession": again["accession"]}, again["id"], 1)
    with pytest.raises(RuleViolation, match="order_not_cancellable"):
        await h.command("clinician", "order.cancel", {"reason": "Late"}, record["id"], 5)
    other = await order(h, visit)
    cancelled = await h.command(
        "clinician", "order.cancel", {"reason": "Ordered on the wrong patient"}, other["id"], 1
    )
    assert cancelled["resource"]["status"] == "cancelled"
    with pytest.raises(RuleViolation, match="order_not_awaiting_specimen"):
        await collect(h, other, version=2)


async def test_laboratory_and_collection_are_limited_by_service(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    record = await order(h, visit)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id.in_([h.members[LAB].id, h.members["nurse"].id]))
            .values(service="elsewhere")
        )
    assert (await h.workspace.laboratory.worklist(h.actors[LAB], after=None, limit=10))[
        "items"
    ] == []
    for role in ("nurse", LAB):
        with pytest.raises(RuleViolation, match="resource_unavailable"):
            await collect(h, record, role=role)


async def test_handoff_carries_orders_and_unreviewed_results(harness):
    h = harness
    patient, visit, scope, _, draft = await journey(h)
    await sign(h, await intent(h, draft))
    pending = await order(h, visit)
    _reported, result = await verified(h, visit)
    handoff = (
        await h.command(
            "clinician",
            "handoff.offer",
            {"receiver_id": h.members["cover"].id, "summary": "Results pending"},
            scope["id"],
            1,
        )
    )["resource"]
    await h.command("cover", "handoff.accept", target=handoff["id"], version=1)
    chart = await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    owners = {o["id"]: o["owner_id"] for o in chart["orders"]}
    assert owners[pending["id"]] == h.members["cover"].id
    assert chart["result_reviews"][0]["owner_id"] == h.members["cover"].id
    review = await review_of(h, result)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("clinician", "result.acknowledge", target=review["id"], version=2)
    await h.command("cover", "result.acknowledge", target=review["id"], version=2)
    await h.command("cover", "order.cancel", {"reason": "No longer needed"}, pending["id"], 2)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["clinician"], patient["id"])


async def test_unacknowledged_result_escalates_after_the_configured_time(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    _record, result = await verified(h, visit)
    review = await review_of(h, result)
    async with h.sessions.begin() as session:
        await session.execute(
            update(ResultReviewRow).values(created_at=now() - timedelta(minutes=31))
        )
    assert await sweep(h) == 0
    await limits(h, {}, result_limit_minutes=30)
    assert await sweep(h) == 1
    assert await sweep(h) == 0
    item = (await inbox(h, "cover"))["items"][0]
    assert (item["subject_id"], item["limit_minutes"]) == (review["id"], 30)
    assert item["review"]["critical"] is False
    await h.command("clinician", "result.acknowledge", target=review["id"], version=1)
    assert (await inbox(h, "cover"))["items"] == []


async def test_orders_api_contract(harness):
    h = harness

    def headers(role, key, match=None):
        return {
            **h.headers[role],
            "Idempotency-Key": key,
            **({"If-Match": str(match)} if match else {}),
        }

    _patient, visit, *_ = await journey(h)
    body = {
        "test_name": "Malaria film",
        "specimen_type": "Capillary blood",
        "performing_service": "laboratory",
    }
    path = ROOT + f"/visits/{visit['id']}/orders"
    for invalid in [
        {"category": "imaging"},
        {"priority": "now"},
        {"owner_id": visit["id"]},
        {"code": "X"},
        {"performing_service": "Bad Code"},
    ]:
        bad = await h.client.post(
            path, headers=headers("clinician", "bad", 2), json={**body, **invalid}
        )
        assert bad.status_code == 422, bad.text
    assert (
        await h.client.post(path, headers=headers("clinician", "o"), json=body)
    ).status_code == 428
    created = await h.client.post(path, headers=headers("clinician", "o", 2), json=body)
    assert created.status_code == 201, created.text
    record = created.json()["resource"]
    listed = await h.client.get(ROOT + "/laboratory/worklist", headers=h.headers[LAB])
    assert listed.status_code == 200 and listed.json()["items"][0]["order"]["id"] == record["id"]
    assert (
        await h.client.get(ROOT + "/laboratory/worklist", headers=h.headers["nurse"])
    ).status_code == 403
    collected = await h.client.post(
        ROOT + f"/orders/{record['id']}/specimens",
        headers=headers("nurse", "c", 1),
        json={
            "confirmed_mrn": "TEST-1",
            "confirmed_name": "Synthetic Patient",
            "collected_at": (now() - timedelta(minutes=1)).isoformat(),
        },
    )
    assert collected.status_code == 201, collected.text
    specimen = collected.json()["resource"]
    received = await h.client.post(
        ROOT + f"/specimens/{specimen['id']}/receive",
        headers=headers(LAB, "r", 1),
        json={"accession": specimen["accession"]},
    )
    assert received.status_code == 200
    reports = ROOT + f"/orders/{record['id']}/reports"
    for invalid in [[], [{"analyte": "X", "value": "1", "flag": "high"}], [{"analyte": "X"}]]:
        bad = await h.client.post(reports, headers=headers(LAB, "bad", 3), json={"values": invalid})
        assert bad.status_code == 422
    entered = await h.client.post(
        reports, headers=headers(LAB, "e", 3), json={"values": values("abnormal")}
    )
    assert entered.status_code == 201, entered.text
    verify = ROOT + f"/laboratory/reports/{entered.json()['resource']['id']}/verify"
    assert (await h.client.post(verify, headers=headers("clinician", "x", 1))).status_code == 403
    done = await h.client.post(verify, headers=headers(LAB, "v", 1))
    assert done.status_code == 201 and done.json()["resource"]["status"] == "final"
    mine = await h.client.get(ROOT + "/result-reviews", headers=h.headers["clinician"])
    review = mine.json()["items"][0]
    resolve = ROOT + f"/result-reviews/{review['id']}/resolve"
    for invalid in [{"outcome": "ignored", "evidence": "x"}, {"outcome": "no_action"}]:
        bad = await h.client.post(resolve, headers=headers("clinician", "bad", 1), json=invalid)
        assert bad.status_code == 422
    closed = await h.client.post(
        resolve,
        headers=headers("clinician", "done", 1),
        json={"outcome": "action_taken", "evidence": "Treatment started"},
    )
    assert closed.status_code == 200 and closed.json()["resource"]["acknowledged_at"]


async def test_accepted_coverage_carries_orders_and_unreviewed_results(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    pending = await order(h, visit)
    _reported, result = await verified(h, visit)
    member = h.members["clinician"]
    await h.command(
        "administrator",
        "member.status",
        {"status": "suspended", "reason": "Immediate access restriction"},
        member.id,
        member.version,
    )
    case = (await h.workspace.administration.coverage(h.actors["cover"]))["items"][0]
    await h.command("cover", "coverage.accept", target=case["id"], version=case["version"])
    chart = await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    owners = {o["id"]: o["owner_id"] for o in chart["orders"]}
    assert owners[pending["id"]] == h.members["cover"].id
    review = await review_of(h, result)
    assert review["owner"] == h.members["cover"].id
    await h.command("cover", "result.acknowledge", target=review["id"], version=review["version"])


async def test_laboratory_finds_reported_orders_to_amend(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    first, first_result = await verified(h, visit)
    second, _ = await verified(h, visit)

    async def reported(role=LAB, **options):
        options = {"after": None, "limit": 10} | options
        return await h.workspace.laboratory.worklist(h.actors[role], reported=True, **options)

    page = await reported(limit=1)
    # Newest first, each with the laboratory's own latest result and no chart content.
    assert page["items"][0]["order"]["id"] == second["id"]
    rest = await reported(limit=1, after=page["next_cursor"])
    assert rest["items"][0]["order"]["id"] == first["id"] and rest["next_cursor"] is None
    assert rest["items"][0]["result"]["id"] == first_result["id"]
    entry = await report(h, first, version=4, reason="Transcription error")
    item = next(i for i in (await reported())["items"] if i["order"]["id"] == first["id"])
    assert [r["id"] for r in item["reports"]] == [entry["id"]]
    await h.command(LAB, "result.verify", target=entry["id"], version=1)
    item = next(i for i in (await reported())["items"] if i["order"]["id"] == first["id"])
    assert item["result"]["revision"] == 2 and item["reports"] == []
    for role in ("clinician", "nurse", "registrar"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await reported(role)
    listed = await h.client.get(ROOT + "/laboratory/reported?limit=1", headers=h.headers[LAB])
    assert listed.status_code == 200 and len(listed.json()["items"]) == 1
    assert (
        await h.client.get(ROOT + "/laboratory/reported", headers=h.headers["clinician"])
    ).status_code == 403
