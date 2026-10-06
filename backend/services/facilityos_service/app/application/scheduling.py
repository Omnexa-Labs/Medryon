"""Clinic sessions, appointments, check-in, service capacity and routing."""

from datetime import datetime

from app.domain.errors import require
from app.domain.escalation import waiting_class
from app.domain.frontdoor import queue_priority
from app.domain.records import Visit
from app.domain.scheduling import Appointment, ClinicSession, VisitRoute

from .administration import enabled_service
from .commands import Commands, Context, public
from .frontdoor import summary
from .queries import Queries


async def require_queue_capacity(c: Context, service_code: str, emergency: bool, override: str):
    """A full service refuses routine arrivals unless a named person overrides with a reason."""
    service = await enabled_service(c.uow.records, c.actor.facility_id, service_code)
    # Concurrent arrivals for different patients are counted one at a time.
    await c.uow.lock_row("service", service.id)
    if service.queue_capacity is None or emergency or override.strip():
        return
    waiting = await c.uow.records.count(
        "visit", facility_id=c.actor.facility_id, service=service_code, status="registered"
    )
    require(waiting < service.queue_capacity, "service_queue_full", 409)


async def session_create(c: Context) -> ClinicSession:
    p = c.command.payload
    require(p["ends_at"] > p["starts_at"], "session_times_invalid", 422)
    await enabled_service(c.uow.records, c.actor.facility_id, p["service"])
    if p.get("clinician_id"):
        clinician = await c.load("membership", p["clinician_id"])
        require(
            clinician.role == "clinician" and clinician.service == p["service"],
            "receiver_ineligible",
            403,
        )
    session = ClinicSession(facility_id=c.actor.facility_id, **p)
    await c.uow.records.save(session, new=True)
    return session


async def session_update(c: Context) -> ClinicSession:
    await c.uow.lock_row("clinic_session", c.command.target_id)
    session = await c.load("clinic_session", c.command.target_id, match=True)
    p = c.command.payload
    require(p["capacity"] >= session.booked, "session_capacity_below_booked", 409)
    if p["status"] == "closed":
        booked = await c.uow.records.find("appointment", session_id=session.id, status="booked")
        # A closure never silently drops people who were told to come.
        require(not booked, "session_has_appointments", 409)
    session.capacity, session.status, session.note = p["capacity"], p["status"], p["note"]
    await c.change(session)
    return session


async def take_place(c: Context, session_id: str) -> ClinicSession:
    await c.uow.lock_row("clinic_session", session_id)
    session = await c.load("clinic_session", session_id)
    require(session.status == "open" and session.ends_at > c.at, "session_unavailable", 409)
    require(session.booked < session.capacity, "session_full", 409)
    session.booked += 1
    await c.change(session)
    return session


async def release_place(c: Context, session_id: str) -> None:
    await c.uow.lock_row("clinic_session", session_id)
    session = await c.load("clinic_session", session_id)
    session.booked -= 1
    await c.change(session)


async def create_appointment(c: Context, patient_id, session_id, reason, reschedule_of=None):
    patient = await c.load("patient", patient_id)
    require(patient.record_status == "active", "patient_record_duplicate", 409)
    require(
        not await c.uow.records.find(
            "appointment", session_id=session_id, patient_id=patient_id, status="booked"
        ),
        "appointment_exists",
        409,
    )
    session = await take_place(c, session_id)
    appointment = Appointment(
        facility_id=c.actor.facility_id,
        patient_id=patient_id,
        session_id=session.id,
        service=session.service,
        reason=reason,
        booked_by=c.member.id,
        booked_at=c.at,
        reschedule_of=reschedule_of,
    )
    await c.uow.records.save(appointment, new=True)
    return appointment


async def book(c: Context) -> Appointment:
    p = c.command.payload
    return await create_appointment(c, p["patient_id"], p["session_id"], p["reason"])


async def end(c: Context, appointment: Appointment, status: str, reason: str) -> None:
    require(appointment.status == "booked", "appointment_not_booked", 409)
    appointment.status, appointment.ended_at = status, c.at
    appointment.ended_by, appointment.ended_reason = c.member.id, reason
    await c.change(appointment)


async def cancel(c: Context) -> Appointment:
    appointment = await c.load("appointment", c.command.target_id)
    await end(c, appointment, "cancelled", c.command.payload["reason"])
    await release_place(c, appointment.session_id)
    return appointment


async def no_show(c: Context) -> Appointment:
    appointment = await c.load("appointment", c.command.target_id)
    session = await c.load("clinic_session", appointment.session_id)
    require(session.starts_at <= c.at, "session_not_started", 409)
    # The place was held and is not handed to someone else after the fact.
    await end(c, appointment, "no_show", c.command.payload["reason"])
    return appointment


async def reschedule(c: Context) -> Appointment:
    """One transaction: the old place is released only if the new one is taken."""
    old = await c.load("appointment", c.command.target_id)
    p = c.command.payload
    require(p["session_id"] != old.session_id, "appointment_exists", 409)
    await end(c, old, "rescheduled", p["reason"])
    # Lock both sessions in one order whichever direction the move goes.
    for id in sorted({old.session_id, p["session_id"]}):
        await c.uow.lock_row("clinic_session", id)
    await release_place(c, old.session_id)
    return await create_appointment(c, old.patient_id, p["session_id"], old.reason, old.id)


async def check_in(c: Context) -> Appointment:
    """Arrival creates the visit once; the appointment itself never granted chart access."""
    appointment = await c.load("appointment", c.command.target_id)
    require(appointment.status == "booked", "appointment_not_booked", 409)
    session = await c.load("clinic_session", appointment.session_id)
    require(session.status == "open", "session_unavailable", 409)
    await enabled_service(c.uow.records, c.actor.facility_id, appointment.service)
    patient = await c.load("patient", appointment.patient_id)
    require(patient.record_status == "active", "patient_record_duplicate", 409)
    waiting = await c.uow.records.find(
        "visit", patient_id=patient.id, service=appointment.service, status="registered"
    )
    require(not waiting, "waiting_visit_exists", 409)
    visit = Visit(
        facility_id=patient.facility_id,
        patient_id=patient.id,
        service=appointment.service,
        reason=appointment.reason,
        arrival_mode="scheduled",
        registered_at=c.at,
    )
    visit.queue_priority = queue_priority(visit.arrival_mode, None)
    await c.uow.records.save(visit, new=True)
    appointment.status, appointment.visit_id = "arrived", visit.id
    await c.change(appointment)
    return appointment


async def route(c: Context) -> VisitRoute:
    """Send a waiting visit to another service. Triage and arrival time travel with it."""
    visit = await c.load("visit", c.command.target_id)
    p = c.command.payload
    # Only a replayed receipt may reach a visit that already left the sender's service.
    require(
        c.member.role == "registrar" or visit.service == c.member.service,
        "resource_unavailable",
        404,
    )
    require(visit.status == "registered", "visit_already_assigned", 409)
    require(p["to_service"] != visit.service, "route_same_service", 422)
    require(
        not await c.uow.records.find(
            "visit", patient_id=visit.patient_id, service=p["to_service"], status="registered"
        ),
        "waiting_visit_exists",
        409,
    )
    await require_queue_capacity(
        c, p["to_service"], waiting_class(visit) == "emergency", p["capacity_override"]
    )
    record = VisitRoute(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        from_service=visit.service,
        to_service=p["to_service"],
        reason=p["reason"],
        capacity_override=p["capacity_override"],
        routed_by=c.member.id,
        routed_at=c.at,
    )
    await c.uow.records.save(record, new=True)
    visit.service = p["to_service"]
    await c.change(visit)
    # An open waiting escalation follows the patient and must be seen again there.
    for escalation in await c.uow.records.find(
        "escalation", subject_kind="visit_waiting", subject_id=visit.id, status="open"
    ):
        escalation.service = visit.service
        escalation.acknowledged_by = escalation.acknowledged_at = None
        escalation.acknowledgement_note = ""
        # The receiving service gets its own time to respond before it is raised further.
        escalation.level, escalation.opened_at = 1, c.at
        escalation.escalated_at = escalation.escalated_to = None
        await c.change(escalation)
    return record


def install(commands: Commands) -> None:
    commands.register("session.create", session_create)
    commands.register("session.update", session_update, "clinic_session")
    commands.register("appointment.book", book)
    commands.register("appointment.cancel", cancel, "appointment")
    commands.register("appointment.no_show", no_show, "appointment")
    commands.register("appointment.reschedule", reschedule, "appointment")
    commands.register("appointment.checkin", check_in, "appointment")
    commands.register("visit.route", route, "visit")


def position(value: str | None):
    if not value:
        return None
    moment, _, id = value.partition("~")
    try:
        return datetime.fromisoformat(moment), id
    except ValueError:
        require(False, "invalid_cursor", 422)


class SchedulingQueries:
    def __init__(self, queries: Queries):
        self.queries = queries

    async def sessions(self, actor, *, service, starting, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            await self.queries.prepare(uow, actor, "session.read")
            rows = await uow.records.session_page(
                actor.facility_id,
                service=service,
                starting=starting,
                after=position(after),
                limit=limit + 1,
            )
            last = rows[limit - 1] if len(rows) > limit else None
            from app.domain.records import now

            return {
                "items": [{**public(s), "remaining": s.capacity - s.booked} for s in rows[:limit]],
                "next_cursor": f"{last.starts_at.isoformat()}~{last.id}" if last else None,
                # Capacity is authoritative only at the moment of booking.
                "freshness": {"source": "native", "read_at": now().isoformat()},
            }

    async def _appointments(self, uow, actor, after, limit, **filters) -> dict:
        rows = await uow.records.page(
            "appointment", facility_id=actor.facility_id, after=after, limit=limit + 1, **filters
        )
        items = []
        for row in rows[:limit]:
            patient = await uow.records.get("patient", row.patient_id)
            session = await uow.records.get("clinic_session", row.session_id)
            items.append({**public(row), "patient": summary(patient), "session": public(session)})
        return {
            "items": items,
            "next_cursor": rows[limit - 1].id if len(rows) > limit else None,
        }

    async def session_appointments(self, actor, session_id, *, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            await self.queries.prepare(uow, actor, "appointment.read")
            return await self._appointments(uow, actor, after, limit, session_id=session_id)

    async def patient_appointments(self, actor, patient_id, *, after, limit) -> dict:
        async with self.queries.uow_factory() as uow:
            await self.queries.prepare(uow, actor, "appointment.read")
            return await self._appointments(uow, actor, after, limit, patient_id=patient_id)
