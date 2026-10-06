import pytest
from app.application.queries import VISIT_PAGE
from app.domain.errors import RuleViolation
from app.domain.records import now
from app.infrastructure.persistence.models import MembershipRow
from sqlalchemy import update
from test_clinical_journey import journey
from test_front_door import arrive, register

ROOT = "/v1/facilityos"


async def owned_visits(h, count):
    patient = await register(h, "HIST-1", "History Person")
    visits = []
    for _ in range(count):
        visit = await arrive(h, patient)
        await h.command(
            "registrar", "visit.assign", {"receiver_id": h.members["clinician"].id}, visit["id"], 1
        )
        visits.append(visit["id"])
    return patient, visits


async def observe(h, visit_id, value):
    await h.command(
        "clinician",
        "observation.record",
        {"concept": "heart_rate", "value": value, "unit": "/min", "effective_at": now()},
        visit_id,
        2,
    )


async def test_chart_loads_one_visit_and_pages_older_visits(harness):
    h = harness
    patient, visits = await owned_visits(h, VISIT_PAGE + 3)
    oldest, newest = visits[0], visits[-1]
    await observe(h, oldest, "61")
    await observe(h, newest, "99")
    actor = h.actors["clinician"]
    chart = await h.workspace.queries.chart(actor, patient["id"])
    assert chart["visit_id"] == newest
    assert [v["id"] for v in chart["visits"]] == visits[::-1][:VISIT_PAGE]
    assert [o["value"] for o in chart["observations"]] == ["99"]
    assert {s["visit_id"] for s in chart["scopes"]} == {newest}
    earlier = await h.workspace.queries.visits(
        actor, patient["id"], after=chart["visits_next_cursor"], limit=10
    )
    assert [v["id"] for v in earlier["items"]] == visits[:3][::-1]
    assert earlier["next_cursor"] is None
    # An older visit beyond the first page stays selectable and brings only its own records.
    old = await h.workspace.queries.chart(actor, patient["id"], oldest)
    assert old["visit_id"] == oldest and [o["value"] for o in old["observations"]] == ["61"]
    assert [v["id"] for v in old["visits"]][-1] == oldest and len(old["visits"]) == VISIT_PAGE + 1
    with pytest.raises(RuleViolation, match="invalid_cursor"):
        await h.workspace.queries.visits(actor, patient["id"], after="bad", limit=10)


async def test_selected_visit_must_be_authorized_for_the_same_patient(harness):
    h = harness
    patient, visit, *_ = await journey(h)
    _other, other_visits = await owned_visits(h, 1)
    actor = h.actors["clinician"]
    assert (await h.workspace.queries.chart(actor, patient["id"], visit["id"]))["visit_id"] == (
        visit["id"]
    )
    # Another patient's visit, or a visit outside the reader's scope, selects nothing.
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(actor, patient["id"], other_visits[0])
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["cover"], patient["id"], visit["id"])
    response = await h.client.get(
        ROOT + f"/patients/{patient['id']}/chart?visit=not-a-visit", headers=h.headers["clinician"]
    )
    assert response.status_code == 422
    response = await h.client.get(
        ROOT + f"/patients/{patient['id']}/chart?visit={visit['id']}",
        headers=h.headers["clinician"],
    )
    assert response.status_code == 200 and response.json()["visits_next_cursor"] is None


async def test_roster_pages_and_filters_by_service(harness):
    h = harness
    actor = h.actors["registrar"]
    both = {h.members["clinician"].id, h.members["cover"].id}
    first = await h.workspace.queries.roster(actor, limit=1)
    second = await h.workspace.queries.roster(actor, limit=1, after=first["next_cursor"])
    assert {r["id"] for r in first["items"] + second["items"]} == both
    assert second["next_cursor"] is None and first["services"]
    assert (await h.workspace.queries.roster(actor, service="dental"))["items"] == []
    assert {
        r["id"] for r in (await h.workspace.queries.roster(actor, service="outpatient"))["items"]
    } == both
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["cover"].id)
            .values(on_duty=False)
        )
    response = await h.client.get(ROOT + "/workforce?limit=5", headers=h.headers["registrar"])
    assert [r["id"] for r in response.json()["items"]] == [h.members["clinician"].id]
    assert (
        await h.client.get(ROOT + "/workforce?limit=500", headers=h.headers["registrar"])
    ).status_code == 422
