import asyncio
from datetime import timedelta

import pytest
from app.api.scheduling_routes import SessionInput
from app.domain.errors import RuleViolation
from app.domain.records import now
from app.infrastructure.persistence.scheduling_models import ClinicSessionRow
from sqlalchemy import update
from test_escalation import SETTINGS, inbox, limits, sweep, waited
from test_front_door import arrive, register, triage, waiting

ROOT = "/v1/facilityos"


async def session(h, capacity=2, service="outpatient", starts_in=1, role="registrar", **fields):
    body = SessionInput(
        service=service,
        starts_at=now() + timedelta(hours=starts_in),
        ends_at=now() + timedelta(hours=starts_in + 4),
        capacity=capacity,
        **fields,
    ).model_dump()
    return (await h.command(role, "session.create", body))["resource"]


async def book(h, patient, clinic, key=None, reason="Synthetic review"):
    body = {"patient_id": patient["id"], "session_id": clinic["id"], "reason": reason}
    return (await h.command("registrar", "appointment.book", body, key=key))["resource"]


async def remaining(h, clinic):
    page = await h.workspace.scheduling.sessions(
        h.actors["registrar"],
        service=None,
        starting=now() - timedelta(days=1),
        after=None,
        limit=50,
    )
    return next(s for s in page["items"] if s["id"] == clinic["id"])["remaining"]


async def dental(h):
    unit = (await h.workspace.administration.configuration(h.actors["administrator"]))["units"][0]
    await h.command(
        "administrator",
        "service.create",
        {"code": "dental", "display_name": "Dental", "unit_id": unit["id"]},
    )


async def test_booking_protects_capacity_and_is_idempotent(harness):
    h = harness
    clinic = await session(h, capacity=2, clinician_id=h.members["clinician"].id)
    patients = [await register(h, f"B-{i}", f"Booked Person{i}") for i in range(3)]
    first = await book(h, patients[0], clinic, key="once")
    assert first == await book(h, patients[0], clinic, key="once")
    assert (first["status"], first["service"]) == ("booked", "outpatient")
    with pytest.raises(RuleViolation, match="appointment_exists"):
        await book(h, patients[0], clinic)
    await book(h, patients[1], clinic)
    assert await remaining(h, clinic) == 0
    with pytest.raises(RuleViolation, match="session_full"):
        await book(h, patients[2], clinic)
    # A booking alone grants nothing: the session clinician still has no patient or chart.
    assert (await h.workspace.queries.patients(h.actors["clinician"], after=None, limit=5))[
        "items"
    ] == []
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.workspace.queries.chart(h.actors["clinician"], patients[0]["id"])
    assert (await waiting(h))["items"] == []
    cancelled = await h.command(
        "registrar", "appointment.cancel", {"reason": "Patient phoned"}, first["id"], 1
    )
    assert cancelled["resource"]["status"] == "cancelled" and await remaining(h, clinic) == 1
    with pytest.raises(RuleViolation, match="version_conflict"):
        await h.command("registrar", "appointment.cancel", {"reason": "Again"}, first["id"], 1)
    await book(h, patients[2], clinic)
    for role in ("nurse", "clinician"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await h.command(
                role,
                "appointment.book",
                {"patient_id": patients[0]["id"], "session_id": clinic["id"], "reason": "x"},
            )
    listed = await h.workspace.scheduling.session_appointments(
        h.actors["registrar"], clinic["id"], after=None, limit=10
    )
    assert sorted(a["status"] for a in listed["items"]) == ["booked", "booked", "cancelled"]
    assert listed["items"][0]["patient"]["mrn"].startswith("B-")
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.workspace.scheduling.session_appointments(
            h.actors["nurse"], clinic["id"], after=None, limit=10
        )


async def test_concurrent_bookings_cannot_exceed_capacity(harness, postgres_only):
    h = harness
    clinic = await session(h, capacity=1)
    patients = [await register(h, f"R-{i}", f"Raced Booking{i}") for i in range(4)]
    results = await asyncio.gather(*(book(h, p, clinic) for p in patients), return_exceptions=True)
    assert sum(isinstance(r, dict) for r in results) == 1
    assert all(isinstance(r, dict) or "session_full" in str(r) for r in results)
    assert await remaining(h, clinic) == 0


async def test_check_in_creates_one_scheduled_visit(harness):
    h = harness
    clinic = await session(h)
    patient = await register(h, "C-1", "Checked In")
    appointment = await book(h, patient, clinic, reason="Blood pressure review")
    with pytest.raises(RuleViolation, match="session_not_started"):
        await h.command("registrar", "appointment.no_show", {"reason": "x"}, appointment["id"], 1)
    arrived = await h.command(
        "registrar", "appointment.checkin", target=appointment["id"], version=1, key="in"
    )
    assert arrived == await h.command(
        "registrar", "appointment.checkin", target=appointment["id"], version=1, key="in"
    )
    assert arrived["resource"]["status"] == "arrived"
    queue = (await waiting(h))["items"]
    assert [i["visit"]["id"] for i in queue] == [arrived["resource"]["visit_id"]]
    assert (queue[0]["visit"]["arrival_mode"], queue[0]["visit"]["reason"]) == (
        "scheduled",
        "Blood pressure review",
    )
    with pytest.raises(RuleViolation, match="appointment_not_booked"):
        await h.command("registrar", "appointment.checkin", target=appointment["id"], version=2)
    with pytest.raises(RuleViolation, match="appointment_not_booked"):
        await h.command("registrar", "appointment.cancel", {"reason": "x"}, appointment["id"], 2)
    # A patient already waiting for the service is not queued twice by a second appointment.
    later = await session(h, starts_in=6)
    second = await book(h, patient, later)
    with pytest.raises(RuleViolation, match="waiting_visit_exists"):
        await h.command("registrar", "appointment.checkin", target=second["id"], version=1)
    async with h.sessions.begin() as db:
        await db.execute(
            update(ClinicSessionRow)
            .where(ClinicSessionRow.id == later["id"])
            .values(starts_at=now() - timedelta(minutes=1))
        )
    missed = await h.command(
        "registrar", "appointment.no_show", {"reason": "Did not attend"}, second["id"], 1
    )
    assert missed["resource"]["status"] == "no_show"
    mine = await h.workspace.scheduling.patient_appointments(
        h.actors["registrar"], patient["id"], after=None, limit=10
    )
    assert sorted(a["status"] for a in mine["items"]) == ["arrived", "no_show"]


async def test_reschedule_moves_the_place_atomically(harness):
    h = harness
    morning, afternoon = await session(h, capacity=1), await session(h, capacity=1, starts_in=5)
    patient, blocker = await register(h, "M-1", "Moved Person"), await register(h, "M-2", "Blocker")
    appointment = await book(h, patient, morning)
    held = await book(h, blocker, afternoon)
    move = {"session_id": afternoon["id"], "reason": "Patient asked for the afternoon"}
    # A full target leaves the original appointment and its place untouched.
    with pytest.raises(RuleViolation, match="session_full"):
        await h.command("registrar", "appointment.reschedule", move, appointment["id"], 1)
    assert await remaining(h, morning) == 0
    await h.command("registrar", "appointment.cancel", {"reason": "Freed"}, held["id"], 1)
    moved = (await h.command("registrar", "appointment.reschedule", move, appointment["id"], 1))[
        "resource"
    ]
    assert (moved["session_id"], moved["reschedule_of"], moved["status"]) == (
        afternoon["id"],
        appointment["id"],
        "booked",
    )
    assert await remaining(h, morning) == 1 and await remaining(h, afternoon) == 0
    mine = await h.workspace.scheduling.patient_appointments(
        h.actors["registrar"], patient["id"], after=None, limit=10
    )
    assert sorted(a["status"] for a in mine["items"]) == ["booked", "rescheduled"]


async def test_session_rules_and_closure(harness):
    h = harness
    with pytest.raises(ValueError):
        SessionInput(service="outpatient", starts_at=now(), ends_at=now(), capacity=0)
    with pytest.raises(RuleViolation, match="session_times_invalid"):
        await h.command(
            "registrar",
            "session.create",
            {
                "service": "outpatient",
                "starts_at": now(),
                "ends_at": now() - timedelta(hours=1),
                "capacity": 1,
                "clinician_id": None,
                "note": "",
            },
        )
    with pytest.raises(RuleViolation, match="service_unavailable"):
        await session(h, service="missing")
    with pytest.raises(RuleViolation, match="receiver_ineligible"):
        await session(h, clinician_id=h.members["nurse"].id)
    for role in ("nurse", "clinician"):
        with pytest.raises(RuleViolation, match="action_disallowed"):
            await session(h, role=role)
    clinic = await session(h, capacity=3, role="administrator")
    patient = await register(h, "S-1", "Session Person")
    appointment = await book(h, patient, clinic)
    change = {"capacity": 3, "status": "closed", "note": "Clinician on leave"}
    with pytest.raises(RuleViolation, match="session_has_appointments"):
        await h.command("registrar", "session.update", change, clinic["id"], 2)
    more = await book(h, await register(h, "S-2", "Session Second"), clinic)
    with pytest.raises(RuleViolation, match="session_capacity_below_booked"):
        await h.command(
            "registrar",
            "session.update",
            {**change, "status": "open", "capacity": 1},
            clinic["id"],
            3,
        )
    await h.command("registrar", "appointment.cancel", {"reason": "Leave"}, more["id"], 1)
    await h.command("registrar", "appointment.cancel", {"reason": "Leave"}, appointment["id"], 1)
    closed = await h.command("registrar", "session.update", change, clinic["id"], 5)
    assert closed["resource"]["status"] == "closed"
    with pytest.raises(RuleViolation, match="session_unavailable"):
        await book(h, patient, clinic)
    past = await session(h)
    async with h.sessions.begin() as db:
        await db.execute(
            update(ClinicSessionRow)
            .where(ClinicSessionRow.id == past["id"])
            .values(starts_at=now() - timedelta(hours=5), ends_at=now() - timedelta(hours=1))
        )
    with pytest.raises(RuleViolation, match="session_unavailable"):
        await book(h, patient, past)
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.workspace.scheduling.sessions(
            h.actors["nurse"], service=None, starting=now(), after=None, limit=5
        )


async def test_queue_and_clinician_capacity_with_emergency_and_override(harness):
    h = harness
    await limits(h, {}, queue_capacity=1, clinician_capacity=1)
    first = await arrive(h, await register(h, "Q-1", "Queue One"))
    second = await register(h, "Q-2", "Queue Two")
    with pytest.raises(RuleViolation, match="service_queue_full"):
        await arrive(h, second)
    # An emergency arrival is never refused, and registration can override with a reason.
    crash = await arrive(h, await register(h, "Q-3", "Queue Three"), arrival_mode="emergency")
    forced = await arrive(h, second, capacity_override="Came from far; senior nurse agreed")
    assert forced["capacity_override"].startswith("Came from far")
    # A booked patient's place was reserved by the appointment, not by the queue.
    clinic = await session(h)
    booked = await book(h, await register(h, "Q-4", "Queue Four"), clinic)
    await h.command("registrar", "appointment.checkin", target=booked["id"], version=1)
    assign = {"receiver_id": h.members["clinician"].id}
    await h.command("registrar", "visit.assign", assign, first["id"], 1)
    with pytest.raises(RuleViolation, match="clinician_at_capacity"):
        await h.command("registrar", "visit.assign", assign, forced["id"], 1)
    with pytest.raises(RuleViolation, match="clinician_at_capacity"):
        await h.command("clinician", "visit.claim", target=forced["id"], version=1)
    await h.command("clinician", "visit.claim", target=crash["id"], version=1)
    await h.command("cover", "visit.claim", target=forced["id"], version=1)


async def test_routing_moves_a_waiting_visit_with_its_triage_and_escalation(harness):
    h = harness
    await dental(h)
    await limits(h, {"urgent": 10})
    patient = await register(h, "T-1", "Routed Person")
    visit = await arrive(h, patient)
    await triage(h, visit, acuity="urgent")
    await waited(h, visit, 11)
    assert await sweep(h) == 1
    item = (await inbox(h))["items"][0]
    await h.command("nurse", "escalation.acknowledge", {"note": "Seen"}, item["id"], 1)
    body = {"to_service": "dental", "reason": "Dental pain only", "capacity_override": ""}
    with pytest.raises(RuleViolation, match="action_disallowed"):
        await h.command("clinician", "visit.route", body, visit["id"], 2)
    with pytest.raises(RuleViolation, match="route_same_service"):
        await h.command(
            "nurse", "visit.route", {**body, "to_service": "outpatient"}, visit["id"], 2
        )
    with pytest.raises(RuleViolation, match="service_unavailable"):
        await h.command("nurse", "visit.route", {**body, "to_service": "missing"}, visit["id"], 2)
    routed = await h.command("nurse", "visit.route", body, visit["id"], 2, "route")
    assert routed == await h.command("nurse", "visit.route", body, visit["id"], 2, "route")
    assert (routed["resource"]["from_service"], routed["resource"]["to_service"]) == (
        "outpatient",
        "dental",
    )
    # The visit left the nurse's service, keeping its category and place by arrival time.
    assert (await waiting(h, "nurse"))["items"] == []
    there = (await waiting(h, service="dental"))["items"][0]["visit"]
    assert (there["id"], there["acuity"], there["service"]) == (visit["id"], "urgent", "dental")
    assert (await inbox(h))["items"] == []
    async with h.sessions() as db:
        from app.infrastructure.persistence.escalation_models import EscalationRow

        row = await db.get(EscalationRow, item["id"])
        assert (row.service, row.status, row.acknowledged_by) == ("dental", "open", None)
    with pytest.raises(RuleViolation, match="resource_unavailable"):
        await h.command("nurse", "visit.route", {**body, "reason": "Again"}, visit["id"], 3)
    back = await h.command(
        "registrar",
        "visit.route",
        {"to_service": "outpatient", "reason": "Sent in error", "capacity_override": ""},
        visit["id"],
        3,
    )
    assert back["resource"]["from_service"] == "dental"
    await h.command("clinician", "visit.claim", target=visit["id"], version=4)
    chart = await h.workspace.queries.chart(h.actors["clinician"], patient["id"])
    assert [r["to_service"] for r in sorted(chart["routes"], key=lambda r: r["routed_at"])] == [
        "dental",
        "outpatient",
    ]
    with pytest.raises(RuleViolation, match="visit_already_assigned"):
        await h.command("registrar", "visit.route", body, visit["id"], 5)


async def test_routing_respects_destination_capacity(harness):
    h = harness
    await dental(h)
    config = await h.workspace.administration.configuration(h.actors["administrator"])
    service = next(s for s in config["services"] if s["code"] == "dental")
    await h.command(
        "administrator",
        "service.update",
        {
            "display_name": "Dental",
            "unit_id": service["unit_id"],
            "active": True,
            "waiting_limits": {},
            **SETTINGS,
            "queue_capacity": 1,
        },
        service["id"],
        1,
    )
    await arrive(h, await register(h, "F-1", "Full One"), service="dental")
    visit = await arrive(h, await register(h, "F-2", "Full Two"))
    body = {"to_service": "dental", "reason": "Dental pain", "capacity_override": ""}
    with pytest.raises(RuleViolation, match="service_queue_full"):
        await h.command("registrar", "visit.route", body, visit["id"], 1)
    await triage(h, visit, acuity="emergency")
    routed = await h.command("registrar", "visit.route", body, visit["id"], 2)
    assert routed["resource"]["to_service"] == "dental"


async def test_scheduling_api_contract(harness):
    h = harness

    def headers(role, key, match=None):
        return {
            **h.headers[role],
            "Idempotency-Key": key,
            **({"If-Match": str(match)} if match else {}),
        }

    body = {
        "service": "outpatient",
        "starts_at": (now() + timedelta(hours=1)).isoformat(),
        "ends_at": (now() + timedelta(hours=3)).isoformat(),
        "capacity": 5,
    }
    for invalid in [{"capacity": 0}, {"booked": 3}, {"starts_at": "2026-01-01T09:00:00"}]:
        bad = await h.client.post(
            ROOT + "/sessions", headers=headers("registrar", "bad"), json={**body, **invalid}
        )
        assert bad.status_code == 422, bad.text
    created = await h.client.post(ROOT + "/sessions", headers=headers("registrar", "s"), json=body)
    assert created.status_code == 201, created.text
    clinic = created.json()["resource"]
    assert (
        await h.client.post(ROOT + "/sessions", headers=headers("nurse", "n"), json=body)
    ).status_code == 403
    listed = await h.client.get(
        ROOT + "/sessions?service=outpatient", headers=h.headers["registrar"]
    )
    assert listed.status_code == 200 and listed.json()["items"][0]["remaining"] == 5
    assert listed.json()["freshness"]["source"] == "native"
    assert (
        await h.client.get(ROOT + "/sessions?after=bad", headers=h.headers["registrar"])
    ).status_code == 422
    patient = await register(h, "API-S", "Api Scheduled")
    booked = await h.client.post(
        ROOT + "/appointments",
        headers=headers("registrar", "b"),
        json={"patient_id": patient["id"], "session_id": clinic["id"], "reason": "Review"},
    )
    assert booked.status_code == 201, booked.text
    appointment = booked.json()["resource"]
    path = ROOT + f"/appointments/{appointment['id']}"
    assert (
        await h.client.post(path + "/check-in", headers=headers("registrar", "c"))
    ).status_code == 428
    arrived = await h.client.post(path + "/check-in", headers=headers("registrar", "c", 1))
    assert arrived.status_code == 200 and arrived.json()["resource"]["visit_id"]
    visit_id = arrived.json()["resource"]["visit_id"]
    route = await h.client.post(
        ROOT + f"/visits/{visit_id}/route",
        headers=headers("registrar", "r", 1),
        json={"to_service": "Not A Code", "reason": "x"},
    )
    assert route.status_code == 422
    mine = await h.client.get(
        ROOT + f"/patients/{patient['id']}/appointments", headers=h.headers["registrar"]
    )
    assert [a["status"] for a in mine.json()["items"]] == ["arrived"]
    update_body = {"capacity": 5, "status": "closed", "note": "Done"}
    closed = await h.client.patch(
        ROOT + f"/sessions/{clinic['id']}", headers=headers("registrar", "u", 2), json=update_body
    )
    assert closed.status_code == 200, closed.text
