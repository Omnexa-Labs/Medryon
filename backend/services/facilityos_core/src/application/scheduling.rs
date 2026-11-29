//! Clinic sessions, appointments, check-in, service capacity and routing.

use serde_json::{json, Value};

use super::administration::enabled_service;
use super::commands::Context;
use super::frontdoor::summary;
use super::inputs::{
    BookInput, ReasonInput, RescheduleInput, RouteInput, SessionInput, SessionUpdate,
};
use super::queries::{prepare, time_cursor, time_position};
use crate::domain::escalation::{waiting_class, Escalation};
use crate::domain::frontdoor::queue_priority;
use crate::domain::records::*;
use crate::domain::scheduling::*;
use crate::error::{require, AppError, AppResult};
use crate::services::Workspace;
use crate::time::{now, Timestamp};

/// A full service refuses routine arrivals unless a named person overrides with a reason.
pub async fn require_queue_capacity(
    c: &mut Context<'_>,
    service_code: &str,
    emergency: bool,
    override_reason: &str,
) -> AppResult<()> {
    let facility = c.actor.facility_id.clone();
    let service = enabled_service(&mut c.uow, &facility, service_code).await?;
    // Concurrent arrivals for different patients are counted one at a time.
    c.uow.lock_row("service", &service.id).await?;
    let Some(capacity) = service.queue_capacity else {
        return Ok(());
    };
    if emergency || !override_reason.trim().is_empty() {
        return Ok(());
    }
    let waiting = c
        .uow
        .count::<Visit>(&[
            ("facility_id", facility.to_sql()),
            ("service", service_code.to_sql()),
            ("status", "registered".to_sql()),
        ])
        .await?;
    require(waiting < capacity as i64, "service_queue_full", 409)
}

pub async fn session_create(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<SessionInput>()?;
    require(
        p.ends_at.utc() > p.starts_at.utc(),
        "session_times_invalid",
        422,
    )?;
    let facility = c.actor.facility_id.clone();
    enabled_service(&mut c.uow, &facility, &p.service).await?;
    if let Some(clinician_id) = &p.clinician_id {
        let clinician: Membership = c.load(clinician_id).await?;
        require(
            clinician.role == "clinician" && clinician.service == p.service,
            "receiver_ineligible",
            403,
        )?;
    }
    let session = ClinicSession {
        facility_id: facility,
        service: p.service.clone(),
        starts_at: p.starts_at.utc(),
        ends_at: p.ends_at.utc(),
        capacity: p.capacity,
        clinician_id: p.clinician_id.clone(),
        note: p.note.clone(),
        ..Default::default()
    };
    c.insert(&session).await?;
    Ok(session.into())
}

pub async fn session_update(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<SessionUpdate>()?;
    let id = c.target()?;
    c.uow.lock_row("clinic_session", &id).await?;
    let mut session: ClinicSession = c.load_matching(&id).await?;
    require(
        p.capacity >= session.booked,
        "session_capacity_below_booked",
        409,
    )?;
    if p.status == "closed" {
        // A closure never silently drops people who were told to come.
        let booked = c
            .uow
            .exists::<Appointment>(&[
                ("session_id", session.id.to_sql()),
                ("status", "booked".to_sql()),
            ])
            .await?;
        require(!booked, "session_has_appointments", 409)?;
    }
    session.capacity = p.capacity;
    session.status = p.status.clone();
    session.note = p.note.clone();
    c.change(&mut session).await?;
    Ok(session.into())
}

async fn take_place(c: &mut Context<'_>, session_id: &str) -> AppResult<ClinicSession> {
    c.uow.lock_row("clinic_session", session_id).await?;
    let mut session: ClinicSession = c.load(session_id).await?;
    require(
        session.status == "open" && session.ends_at > c.at,
        "session_unavailable",
        409,
    )?;
    require(session.booked < session.capacity, "session_full", 409)?;
    session.booked += 1;
    c.change(&mut session).await?;
    Ok(session)
}

async fn release_place(c: &mut Context<'_>, session_id: &str) -> AppResult<()> {
    c.uow.lock_row("clinic_session", session_id).await?;
    let mut session: ClinicSession = c.load(session_id).await?;
    session.booked -= 1;
    c.change(&mut session).await
}

async fn create_appointment(
    c: &mut Context<'_>,
    patient_id: &str,
    session_id: &str,
    reason: &str,
    reschedule_of: Option<String>,
) -> AppResult<Appointment> {
    let patient: Patient = c.load(patient_id).await?;
    require(
        patient.record_status == "active",
        "patient_record_duplicate",
        409,
    )?;
    let exists = c
        .uow
        .exists::<Appointment>(&[
            ("session_id", session_id.to_sql()),
            ("patient_id", patient_id.to_sql()),
            ("status", "booked".to_sql()),
        ])
        .await?;
    require(!exists, "appointment_exists", 409)?;
    let session = take_place(c, session_id).await?;
    let appointment = Appointment {
        facility_id: c.actor.facility_id.clone(),
        patient_id: patient_id.into(),
        session_id: session.id.clone(),
        service: session.service.clone(),
        reason: reason.into(),
        booked_by: c.member.id.clone(),
        booked_at: c.at,
        reschedule_of,
        ..Default::default()
    };
    c.insert(&appointment).await?;
    Ok(appointment)
}

pub async fn book(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<BookInput>()?;
    Ok(
        create_appointment(c, &p.patient_id, &p.session_id, &p.reason, None)
            .await?
            .into(),
    )
}

async fn end(
    c: &mut Context<'_>,
    appointment: &mut Appointment,
    status: &str,
    reason: &str,
) -> AppResult<()> {
    require(
        appointment.status == "booked",
        "appointment_not_booked",
        409,
    )?;
    appointment.status = status.into();
    appointment.ended_at = Some(c.at);
    appointment.ended_by = Some(c.member.id.clone());
    appointment.ended_reason = reason.into();
    c.change(appointment).await
}

pub async fn cancel(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut appointment: Appointment = c.load_target().await?;
    end(c, &mut appointment, "cancelled", &p.reason).await?;
    release_place(c, &appointment.session_id).await?;
    Ok(appointment.into())
}

pub async fn no_show(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ReasonInput>()?;
    let mut appointment: Appointment = c.load_target().await?;
    let session: ClinicSession = c.load(&appointment.session_id).await?;
    require(session.starts_at <= c.at, "session_not_started", 409)?;
    // The place was held and is not handed to someone else after the fact.
    end(c, &mut appointment, "no_show", &p.reason).await?;
    Ok(appointment.into())
}

/// One transaction: the old place is released only if the new one is taken.
pub async fn reschedule(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<RescheduleInput>()?;
    let mut old: Appointment = c.load_target().await?;
    require(p.session_id != old.session_id, "appointment_exists", 409)?;
    end(c, &mut old, "rescheduled", &p.reason).await?;
    // Lock both sessions in one order whichever direction the move goes.
    let mut sessions = vec![old.session_id.clone(), p.session_id.clone()];
    sessions.sort();
    sessions.dedup();
    for id in &sessions {
        c.uow.lock_row("clinic_session", id).await?;
    }
    release_place(c, &old.session_id).await?;
    let replacement = create_appointment(
        c,
        &old.patient_id,
        &p.session_id,
        &old.reason,
        Some(old.id.clone()),
    )
    .await?;
    Ok(replacement.into())
}

/// Arrival creates the visit once; the appointment itself never granted chart access.
pub async fn check_in(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut appointment: Appointment = c.load_target().await?;
    require(
        appointment.status == "booked",
        "appointment_not_booked",
        409,
    )?;
    let session: ClinicSession = c.load(&appointment.session_id).await?;
    require(session.status == "open", "session_unavailable", 409)?;
    let facility = c.actor.facility_id.clone();
    enabled_service(&mut c.uow, &facility, &appointment.service).await?;
    let patient: Patient = c.load(&appointment.patient_id).await?;
    require(
        patient.record_status == "active",
        "patient_record_duplicate",
        409,
    )?;
    let waiting = c
        .uow
        .exists::<Visit>(&[
            ("patient_id", patient.id.to_sql()),
            ("service", appointment.service.to_sql()),
            ("status", "registered".to_sql()),
        ])
        .await?;
    require(!waiting, "waiting_visit_exists", 409)?;
    let mut visit = Visit {
        facility_id: patient.facility_id.clone(),
        patient_id: patient.id.clone(),
        service: appointment.service.clone(),
        reason: appointment.reason.clone(),
        arrival_mode: "scheduled".into(),
        registered_at: c.at,
        ..Default::default()
    };
    visit.queue_priority = queue_priority(&visit.arrival_mode, None);
    c.insert(&visit).await?;
    appointment.status = "arrived".into();
    appointment.visit_id = Some(visit.id.clone());
    c.change(&mut appointment).await?;
    Ok(appointment.into())
}

/// Send a waiting visit to another service. Triage and arrival time travel with it.
pub async fn route(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<RouteInput>()?;
    let mut visit: Visit = c.load_target().await?;
    // Only a replayed receipt may reach a visit that already left the sender's service.
    require(
        c.member.role == "registrar" || visit.service == c.member.service,
        "resource_unavailable",
        404,
    )?;
    require(visit.status == "registered", "visit_already_assigned", 409)?;
    require(p.to_service != visit.service, "route_same_service", 422)?;
    let waiting = c
        .uow
        .exists::<Visit>(&[
            ("patient_id", visit.patient_id.to_sql()),
            ("service", p.to_service.to_sql()),
            ("status", "registered".to_sql()),
        ])
        .await?;
    require(!waiting, "waiting_visit_exists", 409)?;
    require_queue_capacity(
        c,
        &p.to_service,
        waiting_class(&visit) == "emergency",
        &p.capacity_override,
    )
    .await?;
    let record = VisitRoute {
        facility_id: visit.facility_id.clone(),
        patient_id: visit.patient_id.clone(),
        visit_id: visit.id.clone(),
        from_service: visit.service.clone(),
        to_service: p.to_service.clone(),
        reason: p.reason.clone(),
        capacity_override: p.capacity_override.clone(),
        routed_by: c.member.id.clone(),
        routed_at: c.at,
        ..Default::default()
    };
    c.insert(&record).await?;
    visit.service = p.to_service.clone();
    c.change(&mut visit).await?;
    // An open waiting escalation follows the patient and must be seen again there.
    let open: Vec<Escalation> = c
        .uow
        .find(&[
            ("subject_kind", "visit_waiting".to_sql()),
            ("subject_id", visit.id.to_sql()),
            ("status", "open".to_sql()),
        ])
        .await?;
    for mut escalation in open {
        escalation.service = visit.service.clone();
        escalation.acknowledged_by = None;
        escalation.acknowledged_at = None;
        escalation.acknowledgement_note = String::new();
        // The receiving service gets its own time to respond before it is raised further.
        escalation.level = 1;
        escalation.opened_at = c.at;
        escalation.escalated_at = None;
        escalation.escalated_to = None;
        c.change(&mut escalation).await?;
    }
    Ok(record.into())
}

// --- queries ---------------------------------------------------------------------

pub async fn sessions(
    ws: &Workspace,
    service: Option<&str>,
    starting: Timestamp,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    prepare(&mut uow, &ws.actor, "session.read").await?;
    let rows = uow
        .session_page(
            &ws.actor.facility_id,
            service,
            starting,
            time_position(after)?,
            limit as i64 + 1,
        )
        .await?;
    uow.commit().await?;
    Ok(json!({
        "items": rows.iter().take(limit).map(|s| {
            let mut item = public(s);
            item["remaining"] = json!(s.capacity - s.booked);
            item
        }).collect::<Vec<_>>(),
        "next_cursor": (rows.len() > limit).then(|| time_cursor(&rows[limit - 1].starts_at, &rows[limit - 1].id)),
        // Capacity is authoritative only at the moment of booking.
        "freshness": {"source": "native", "read_at": now().isoformat()},
    }))
}

async fn appointments(
    ws: &Workspace,
    filter: (&str, &str),
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    prepare(&mut uow, actor, "appointment.read").await?;
    let rows: Vec<Appointment> = uow
        .page(
            &[
                ("facility_id", actor.facility_id.to_sql()),
                (filter.0, filter.1.to_sql()),
            ],
            after,
            limit as i64 + 1,
        )
        .await?;
    let shown: Vec<&Appointment> = rows.iter().take(limit).collect();
    let patients = uow
        .get_many::<Patient>(
            &shown
                .iter()
                .map(|a| a.patient_id.clone())
                .collect::<Vec<_>>(),
        )
        .await?;
    let sessions = uow
        .get_many::<ClinicSession>(
            &shown
                .iter()
                .map(|a| a.session_id.clone())
                .collect::<Vec<_>>(),
        )
        .await?;
    uow.commit().await?;
    let mut items = Vec::new();
    for row in shown {
        let patient = patients
            .get(&row.patient_id)
            .ok_or(AppError::rule("resource_unavailable", 404))?;
        let session = sessions
            .get(&row.session_id)
            .ok_or(AppError::rule("resource_unavailable", 404))?;
        let mut item = public(row);
        item["patient"] = summary(patient);
        item["session"] = public(session);
        items.push(item);
    }
    Ok(
        json!({"items": items, "next_cursor": (rows.len() > limit).then(|| rows[limit - 1].id.clone())}),
    )
}

pub async fn session_appointments(
    ws: &Workspace,
    session_id: &str,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    appointments(ws, ("session_id", session_id), after, limit).await
}

pub async fn patient_appointments(
    ws: &Workspace,
    patient_id: &str,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    appointments(ws, ("patient_id", patient_id), after, limit).await
}
