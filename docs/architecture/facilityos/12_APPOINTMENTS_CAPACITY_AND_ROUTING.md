# Appointments, capacity and routing implementation contract

2026-10-06 · Increment `scheduling_capacity_routing_v1` · F03/F08/F09/F10/F11.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release.

## Clinic sessions and appointments

A **clinic session** is a block of time for one service with a number of places, an optional named clinician and a note. Registration staff and administrators create sessions and can change the capacity or close one. A session with booked patients cannot be closed, and capacity cannot drop below the places taken.

An **appointment** takes one place in a session for one patient. FacilityOS is the owner of this capacity; nothing external is consulted.

| State | Meaning | Place |
| --- | --- | --- |
| `booked` | Expected | Held |
| `arrived` | Checked in; a visit exists | Held |
| `no_show` | Did not attend, recorded after the session started | Held |
| `cancelled` | Cancelled with a reason | Released |
| `rescheduled` | Moved; the new appointment names this one | Released |

- Booking is refused when the session is full, closed or over, when the patient already has an open appointment in it, or on a retired duplicate record.
- The places taken are a ledger changed only under the session row lock, with a database check as backstop. Concurrent bookings for the last place have one winner.
- Rescheduling is one transaction: the old place is released only if the new one is taken.
- Every command is idempotent by key and returns a receipt, so a lost response is resolved by repeating the same request.

**An appointment grants nothing.** The patient does not appear in any clinician's list, queue or chart, including the session's named clinician, until check-in and assignment or claim.

**Check-in** creates the visit once, with arrival mode `scheduled` and the appointment's reason, and puts it in the service queue. It is refused if the patient already waits for that service. The named clinician is not assigned automatically.

The session list shows places left with its read time and `source: native`. It is advisory; the place is confirmed only by the booking.

## Capacity

Two optional limits per service. **None is set by default or by the migration.**

| Setting | Effect when set |
| --- | --- |
| Most patients waiting | A new arrival or a routed visit is refused with `service_queue_full` when the service already has that many waiting |
| Most active visits per clinician | Assignment or claim is refused with `clinician_at_capacity` when the clinician already holds that many active visits |

Exceptions, all deliberate:

- An emergency arrival or an emergency-triaged visit is never refused by either limit.
- Registration can add a routine arrival to a full queue by stating a reason, which is stored on the visit. Routing has the same override, stored on the route.
- A patient checking in for an appointment is not counted against the queue limit; the session reserved the place.

Concurrent arrivals are counted under the service row lock, and concurrent assignments under the clinician's membership lock.

## Routing

A waiting visit can be sent to another service by registration, or by a nurse of the visit's current service with `visit.route`. The triage category and the arrival time go with the patient, so they keep their place by arrival. Each move is an append-only route record with the sender, reason and any capacity override. A visit a clinician has accepted cannot be routed.

An open waiting escalation moves with the visit: it appears in the new service's inbox, its acknowledgement is cleared, and it returns to level one with a fresh clock.

Routing is manual. Nothing suggests or selects a destination.

## Access decision

| Action | Registrar | Administrator | Nurse | Clinician |
| --- | --- | --- | --- | --- |
| Read, create, change sessions | Yes | Yes | No | No |
| Book, cancel, move, check in, record no-show | Yes | No | No | No |
| Read a session's or patient's appointments | Yes | No | No | No |
| Route a waiting visit | Any service | No | Own service | No |

`visit.route` is a new privilege for nurses. Migration grants it to nobody.

## Routes

`GET /sessions`, `POST /sessions`, `PATCH /sessions/{id}`, `GET /sessions/{id}/appointments`, `GET /patients/{id}/appointments`, `POST /appointments`, `POST /appointments/{id}/cancel`, `/no-show`, `/reschedule`, `/check-in`, and `POST /visits/{id}/route`. `POST /visits` accepts `capacity_override`. Service create and update accept `queue_capacity` and `clinician_capacity`; update requires both, as null or a number.

## Migration

Tenant head `fos_tenant_0007` adds the session, appointment and route tables, the two service capacity columns and the visit override column. Route records are frozen in PostgreSQL.

## Known limits

- No recurring sessions, resources, rooms, closures calendar or leave integration.
- No patient self-booking, reminders or MedAPP booking link. The existing MedAPP booking service is not connected.
- No external schedule owner; availability freshness applies to this one native source.
- No waiting-list or overbooking rule.
- A no-show keeps its place; nothing reallocates it.
- Capacity is a count. There are no opening hours, rooms or skill rules.

## Acceptance scope

Exercise capacity under sequential and concurrent booking, idempotent booking and check-in, no access from a booking, cancel and move, a full move target, closure rules, expired sessions, both capacity limits with their emergency and override exceptions, routing with triage and escalation, routing into a full service, and role denials. G05 is not passed: referral arrival, external schedule owners and approved routing rules remain open.
