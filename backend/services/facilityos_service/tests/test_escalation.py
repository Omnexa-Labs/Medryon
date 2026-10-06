from datetime import timedelta

import pytest
from app.api.administration_schemas import ServiceUpdate
from app.domain.errors import RuleViolation
from app.domain.records import now
from app.infrastructure.escalation_timers import escalate_overdue, raise_unacknowledged
from app.infrastructure.persistence.escalation_models import EscalationRow, NotificationRow
from app.infrastructure.persistence.models import Audit, MembershipRow, Outbox, Receipt, VisitRow
from sqlalchemy import func, select, update
from test_clinical_journey import journey
from test_front_door import arrive, register, triage

ROOT = "/v1/facilityos"


async def sweep(h):
    return await escalate_overdue(h.sessions, "synthetic-authority")


SETTINGS = {
    "queue_capacity": None,
    "clinician_capacity": None,
    "escalation_lead_id": None,
    "escalation_after_minutes": None,
    "result_limit_minutes": None,
}


async def limits(h, values, **settings):
    config = await h.workspace.administration.configuration(h.actors["administrator"])
    service = next(s for s in config["services"] if s["code"] == "outpatient")
    body = ServiceUpdate(
        display_name=service["display_name"],
        unit_id=service["unit_id"],
        active=True,
        waiting_limits=values,
        **(SETTINGS | settings),
    ).model_dump()
    return await h.command(
        "administrator", "service.update", body, service["id"], service["version"]
    )


async def waited(h, visit, minutes):
    async with h.sessions.begin() as session:
        await session.execute(
            update(VisitRow)
            .where(VisitRow.id == visit["id"])
            .values(registered_at=now() - timedelta(minutes=minutes))
        )


async def inbox(h, role="nurse", **options):
    options = {"after": None, "limit": 30} | options
    return await h.workspace.escalation.inbox(h.actors[role], **options)


async def test_waiting_visit_escalates_only_past_a_configured_limit(harness):
    h = harness
    visit = await arrive(h, await register(h, "W-1", "Waiting One"))
    crash = await arrive(h, await register(h, "W-2", "Waiting Two"), arrival_mode="emergency")
    calm = await arrive(h, await register(h, "W-3", "Waiting Three"))
    for v in (visit, crash, calm):
        await waited(h, v, 31)
    # No approved limit means the service has no waiting escalation at all.
    assert await sweep(h) == 0
    await limits(h, {"untriaged": 30, "emergency": 60})
    await triage(h, calm, acuity="routine")
    # The emergency arrival is inside its own limit and routine has none configured.
    assert await sweep(h) == 1
    assert await sweep(h) == 0
    items = (await inbox(h))["items"]
    assert len(items) == 1 and items[0]["subject_id"] == visit["id"]
    item = items[0]
    assert (item["subject_kind"], item["limit_minutes"], item["status"]) == (
        "visit_waiting",
        30,
        "open",
    )
    assert item["patient"] == {
        "id": visit["patient_id"],
        "mrn": "W-1",
        "display_name": "Waiting One",
    }
    assert item["visit"]["arrival_mode"] == "walk_in" and item["task"] is None
    assert [i["id"] for i in (await inbox(h, "cover"))["items"]] == [item["id"]]
    for role in ("registrar", "administrator", "credential_reviewer"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await inbox(h, role)
    summary = await h.workspace.escalation.summary(h.actors["administrator"])
    assert [(s["service"], s["open"], s["unacknowledged"]) for s in summary["items"]] == [
        ("outpatient", 1, 1)
    ]
    for role in ("nurse", "clinician", "registrar"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.workspace.escalation.summary(h.actors[role])
    async with h.sessions() as session:
        receipts = await session.scalar(select(func.count()).select_from(Receipt))
        assert receipts == await session.scalar(
            select(func.count()).select_from(Audit).where(~Audit.action.like("query.%"))
        )
        assert receipts == await session.scalar(select(func.count()).select_from(Outbox))
    await waited(h, crash, 90)
    assert await sweep(h) == 1
    # Longest overdue first.
    assert [i["subject_id"] for i in (await inbox(h))["items"]] == [crash["id"], visit["id"]]


async def test_acknowledgement_is_recorded_once_and_resolution_follows_the_work(harness):
    h = harness
    visit = await arrive(h, await register(h, "A-1", "Acknowledged One"))
    await limits(h, {"untriaged": 10})
    await waited(h, visit, 11)
    assert await sweep(h) == 1
    item = (await inbox(h))["items"][0]
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command("registrar", "escalation.acknowledge", {"note": "x"}, item["id"], 1)
    note = {"note": "Calling the patient to the triage desk"}
    done = await h.command("nurse", "escalation.acknowledge", note, item["id"], 1, "ack")
    assert done == await h.command("nurse", "escalation.acknowledge", note, item["id"], 1, "ack")
    assert done["resource"]["acknowledged_by"] == h.members["nurse"].id
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command("cover", "escalation.acknowledge", note, item["id"], 1)
    with pytest.raises(RuleViolation, match="escalation_already_acknowledged"):
        await h.command("cover", "escalation.acknowledge", note, item["id"], 2)
    # Acknowledging does not take the work: the visit still waits and stays in the inbox.
    seen = (await inbox(h, "cover"))["items"][0]
    assert seen["acknowledgement_note"] == note["note"] and seen["status"] == "open"
    summary = await h.workspace.escalation.summary(h.actors["administrator"])
    assert (summary["items"][0]["open"], summary["items"][0]["unacknowledged"]) == (1, 0)
    await h.command("clinician", "visit.claim", target=visit["id"], version=1)
    assert (await inbox(h))["items"] == []
    async with h.sessions() as session:
        row = await session.get(EscalationRow, item["id"])
        assert (row.status, row.resolution) == ("resolved", "responsibility_accepted")
    with pytest.raises(RuleViolation, match="escalation_resolved"):
        await h.command("cover", "escalation.acknowledge", note, item["id"], 3)
    # One escalation per subject: a resolved visit is never raised again.
    assert await sweep(h) == 0
    left = await arrive(h, await register(h, "A-2", "Acknowledged Two"))
    await waited(h, left, 11)
    assert await sweep(h) == 1
    await h.command(
        "nurse", "visit.close", {"outcome": "left_unseen", "reason": "Not found"}, left["id"], 1
    )
    assert (await inbox(h))["items"] == []


async def test_overdue_required_task_reaches_the_service_without_chart_content(harness):
    h = harness
    patient, visit, *_ = await journey(h)

    async def task(title, **fields):
        body = {"title": title, "due_at": now() - timedelta(minutes=1), **fields}
        return (await h.command("clinician", "task.create", body, visit["id"], 2))["resource"]

    overdue = await task("Synthetic confidential follow-up")
    await task("Optional reminder", required=False)
    await task("Due tomorrow", due_at=now() + timedelta(days=1))
    assert await sweep(h) == 1
    item = (await inbox(h, "cover"))["items"][0]
    assert (item["subject_kind"], item["subject_id"]) == ("task_overdue", overdue["id"])
    assert item["patient"] == {"id": patient["id"], "mrn": "TEST-1"}
    assert item["task"]["mine"] is False and item["visit"] is None
    assert "Synthetic confidential" not in str(item)
    assert (await inbox(h, "clinician"))["items"][0]["task"]["mine"] is True
    # The inbox is not a grant: a colleague still cannot open the chart or the task.
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["cover"], patient["id"])
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("cover", "task.complete", {"evidence": "x"}, overdue["id"], 1)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["nurse"].id)
            .values(service="different")
        )
    assert (await inbox(h, "nurse"))["items"] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("nurse", "escalation.acknowledge", {"note": "x"}, item["id"], 1)
    await h.command("clinician", "task.complete", {"evidence": "Reviewed"}, overdue["id"], 1)
    assert (await inbox(h, "cover"))["items"] == []
    async with h.sessions() as session:
        assert (await session.get(EscalationRow, item["id"])).resolution == "task_completed"


async def test_inbox_pages_in_overdue_order(harness):
    h = harness
    await limits(h, {"untriaged": 5})
    visits = []
    for index in range(3):
        visit = await arrive(h, await register(h, f"P-{index}", f"Paged Waiting{index}"))
        await waited(h, visit, 60 - index)
        visits.append(visit["id"])
    assert await sweep(h) == 3
    page = await inbox(h, limit=2)
    rest = await inbox(h, limit=2, after=page["next_cursor"])
    assert [i["subject_id"] for i in page["items"] + rest["items"]] == visits
    assert rest["next_cursor"] is None
    with pytest.raises(RuleViolation, match="invalid_cursor"):
        await inbox(h, after="bad")


async def test_escalation_api_contract(harness):
    h = harness
    config = await h.workspace.administration.configuration(h.actors["administrator"])
    service = next(s for s in config["services"] if s["code"] == "outpatient")
    body = {
        "display_name": "Outpatient",
        "unit_id": service["unit_id"],
        "active": True,
        **SETTINGS,
    }
    path = ROOT + f"/administration/services/{service['id']}"
    admin = {**h.headers["administrator"], "Idempotency-Key": "limits", "If-Match": "1"}
    assert (await h.client.patch(path, headers=admin, json=body)).status_code == 422
    for invalid in [{"untriaged": 0}, {"untriaged": 1441}, {"blue": 5}, {"urgent": "soon"}]:
        response = await h.client.patch(
            path, headers=admin, json={**body, "waiting_limits": invalid}
        )
        assert response.status_code == 422, response.text
    saved = await h.client.patch(
        path, headers=admin, json={**body, "waiting_limits": {"urgent": 20}}
    )
    assert saved.status_code == 200 and saved.json()["resource"]["waiting_limits"] == {"urgent": 20}
    visit = await arrive(h, await register(h, "API-E", "Api Escalated"))
    await triage(h, visit, acuity="urgent")
    await waited(h, visit, 21)
    assert await sweep(h) == 1
    listed = await h.client.get(ROOT + "/service-inbox", headers=h.headers["nurse"])
    assert listed.status_code == 200
    item = listed.json()["items"][0]
    assert (
        await h.client.get(ROOT + "/service-inbox?after=bad", headers=h.headers["nurse"])
    ).status_code == 422
    assert (
        await h.client.get(ROOT + "/service-inbox", headers=h.headers["registrar"])
    ).status_code == 403
    url = ROOT + f"/escalations/{item['id']}/acknowledge"
    nurse = {**h.headers["nurse"], "Idempotency-Key": "ack"}
    assert (await h.client.post(url, headers=nurse, json={"note": "Seen"})).status_code == 428
    assert (
        await h.client.post(url, headers={**nurse, "If-Match": "1"}, json={"note": ""})
    ).status_code == 422
    assert (
        await h.client.post(url, headers={**nurse, "If-Match": "1"}, json={"note": "Seen"})
    ).status_code == 200
    summary = await h.client.get(
        ROOT + "/administration/escalations", headers=h.headers["administrator"]
    )
    assert summary.status_code == 200 and summary.json()["items"][0]["unacknowledged"] == 0
    assert (
        await h.client.get(ROOT + "/administration/escalations", headers=h.headers["clinician"])
    ).status_code == 403


async def notices(h, role, **options):
    options = {"unread": False, "after": None, "limit": 30} | options
    return await h.workspace.notifications.mine(h.actors[role], **options)


async def aged(h, minutes):
    async with h.sessions.begin() as session:
        await session.execute(
            update(EscalationRow).values(opened_at=now() - timedelta(minutes=minutes))
        )


async def test_opening_notifies_on_duty_service_staff_without_patient_content(harness):
    h = harness
    await limits(h, {"untriaged": 5})
    visit = await arrive(h, await register(h, "N-1", "Notified Person"))
    await waited(h, visit, 6)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["cover"].id)
            .values(on_duty=False)
        )
    assert await sweep(h) == 1
    mine = await notices(h, "nurse")
    assert mine["unread"] == 1 and len(mine["items"]) == 1
    notice = mine["items"][0]
    assert (notice["category"], notice["service"], notice["reference_kind"]) == (
        "escalation_opened",
        "outpatient",
        "escalation",
    )
    assert "Notified" not in str(notice) and "N-1" not in str(notice)
    assert (await notices(h, "clinician"))["unread"] == 1
    # Off-duty staff and other roles are not told; a notice is not an inbox entry.
    for role in ("cover", "registrar", "administrator"):
        assert (await notices(h, role))["items"] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("clinician", "notification.read", target=notice["id"], version=1)
    read = await h.command("nurse", "notification.read", target=notice["id"], version=1)
    assert read["resource"]["read_at"] is not None
    assert (await notices(h, "nurse"))["unread"] == 0
    assert (await notices(h, "nurse", unread=True))["items"] == []
    # Reading the notice acknowledged nothing.
    assert (await inbox(h))["items"][0]["acknowledged_at"] is None
    # A member can still read notices when off duty or without clinical privileges.
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["clinician"].id)
            .values(on_duty=False, privileges=[])
        )
    assert (await notices(h, "clinician"))["unread"] == 1


async def test_task_owner_is_notified_even_off_duty(harness):
    h = harness
    _patient, visit, *_ = await journey(h)
    await h.command(
        "clinician",
        "task.create",
        {"title": "Overdue", "due_at": now() - timedelta(minutes=1)},
        visit["id"],
        2,
    )
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["clinician"].id)
            .values(on_duty=False)
        )
    assert await sweep(h) == 1
    assert (await notices(h, "clinician"))["unread"] == 1
    assert await sweep(h) == 0
    async with h.sessions() as session:
        assert await session.scalar(select(func.count()).select_from(NotificationRow)) == 3


async def test_unacknowledged_escalation_is_raised_to_the_service_lead(harness):
    h = harness

    async def raised():
        return await raise_unacknowledged(h.sessions, "synthetic-authority")

    with pytest.raises(RuleViolation, match="escalation_lead_ineligible"):
        await limits(h, {"untriaged": 5}, escalation_lead_id=h.members["nurse"].id)
    await limits(h, {"untriaged": 5})
    first = await arrive(h, await register(h, "R-1", "Raised One"))
    second = await arrive(h, await register(h, "R-2", "Raised Two"))
    for visit in (first, second):
        await waited(h, visit, 6)
    assert await sweep(h) == 2
    await aged(h, 30)
    # Nothing is raised until the institution sets a time.
    assert await raised() == 0
    await limits(
        h,
        {"untriaged": 5},
        escalation_lead_id=h.members["cover"].id,
        escalation_after_minutes=20,
    )
    acknowledged, ignored = (await inbox(h))["items"]
    await h.command("nurse", "escalation.acknowledge", {"note": "On it"}, acknowledged["id"], 1)
    assert await raised() == 1
    assert await raised() == 0
    items = {i["id"]: i for i in (await inbox(h))["items"]}
    assert (items[acknowledged["id"]]["level"], items[ignored["id"]]["level"]) == (1, 2)
    assert items[ignored["id"]]["escalated_to"] == h.members["cover"].id
    lead = [n["category"] for n in (await notices(h, "cover"))["items"]]
    assert lead.count("escalation_raised") == 1
    summary = (await h.workspace.escalation.summary(h.actors["administrator"]))["items"][0]
    assert (summary["raised"], summary["unrouted"]) == (1, 0)
    # The lead acknowledges like any member of the service; raising moved no responsibility.
    done = await h.command(
        "cover", "escalation.acknowledge", {"note": "Lead reviewing"}, ignored["id"], 2
    )
    assert done["resource"]["acknowledged_by"] == h.members["cover"].id
    assert (await waiting_ids(h)) == {first["id"], second["id"]}


async def waiting_ids(h):
    from test_front_door import waiting

    return {i["visit"]["id"] for i in (await waiting(h))["items"]}


async def test_raise_without_an_available_lead_tells_administration(harness):
    h = harness
    await limits(
        h,
        {"untriaged": 5},
        escalation_lead_id=h.members["cover"].id,
        escalation_after_minutes=10,
    )
    visit = await arrive(h, await register(h, "U-1", "Unrouted One"))
    await waited(h, visit, 6)
    assert await sweep(h) == 1
    await aged(h, 11)
    async with h.sessions.begin() as session:
        await session.execute(
            update(MembershipRow)
            .where(MembershipRow.id == h.members["cover"].id)
            .values(active=False, status="suspended")
        )
    assert await raise_unacknowledged(h.sessions, "synthetic-authority") == 1
    summary = (await h.workspace.escalation.summary(h.actors["administrator"]))["items"][0]
    assert (summary["raised"], summary["unrouted"]) == (1, 1)
    admin = (await notices(h, "administrator"))["items"]
    assert [n["category"] for n in admin] == ["escalation_unrouted"]
    assert "Unrouted" not in str(admin)
    # Resolution still follows the work.
    await h.command("clinician", "visit.claim", target=visit["id"], version=1)
    assert (await inbox(h))["items"] == []
    assert await raise_unacknowledged(h.sessions, "synthetic-authority") == 0


async def test_notification_api_contract(harness):
    h = harness
    await limits(h, {"untriaged": 5})
    visit = await arrive(h, await register(h, "API-N", "Api Notified"))
    await waited(h, visit, 6)
    assert await sweep(h) == 1
    listed = await h.client.get(ROOT + "/notifications?unread=true", headers=h.headers["nurse"])
    assert listed.status_code == 200 and listed.json()["unread"] == 1
    notice = listed.json()["items"][0]
    assert (await h.client.get(ROOT + "/notifications")).status_code == 401
    assert (
        await h.client.get(ROOT + "/notifications?after=bad", headers=h.headers["nurse"])
    ).status_code == 422
    path = ROOT + f"/notifications/{notice['id']}/read"
    nurse = {**h.headers["nurse"], "Idempotency-Key": "read"}
    assert (await h.client.post(path, headers=nurse)).status_code == 428
    assert (await h.client.post(path, headers={**nurse, "If-Match": "1"})).status_code == 200
    other = {**h.headers["clinician"], "Idempotency-Key": "read2", "If-Match": "2"}
    assert (await h.client.post(path, headers=other)).status_code == 404


async def test_stopped_timers_are_visible_to_staff_administration_and_monitoring(harness):
    from app.infrastructure.heartbeat import beat
    from app.infrastructure.persistence.operations_models import HeartbeatRow

    h = harness

    async def running():
        staff = (await inbox(h))["timers"]["running"]
        admin = (await h.workspace.escalation.summary(h.actors["administrator"]))["timers"]
        assert staff == admin["running"]
        return staff, (await h.client.get("/workerz")).status_code

    # A worker that never ran is reported as not running, not as healthy.
    assert await running() == (False, 503)
    await beat(h.sessions)
    await beat(h.sessions)
    assert await running() == (True, 200)
    async with h.sessions.begin() as session:
        await session.execute(update(HeartbeatRow).values(beat_at=now() - timedelta(seconds=121)))
    assert await running() == (False, 503)
    assert (await h.client.get("/workerz")).json() == {"status": "stale"}
