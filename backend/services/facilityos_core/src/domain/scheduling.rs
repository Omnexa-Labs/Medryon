//! Clinic sessions with protected capacity, appointments and service routing.

use crate::record;
use crate::time::Timestamp;

fn s(value: &str) -> String {
    value.to_string()
}

record! {
    pub struct ClinicSession = "clinic_session" {
        service: String,
        starts_at: Timestamp,
        ends_at: Timestamp,
        capacity: i32,
        booked: i32,
        clinician_id: Option<String>,
        status: String = s("open"),
        note: String,
    }
}

record! {
    pub struct Appointment = "appointment" {
        patient_id: String,
        session_id: String,
        service: String,
        reason: String,
        booked_by: String,
        booked_at: Timestamp,
        status: String = s("booked"),
        visit_id: Option<String>,
        reschedule_of: Option<String>,
        ended_at: Option<Timestamp>,
        ended_by: Option<String>,
        ended_reason: String,
    }
}

record! {
    pub struct VisitRoute = "visit_route" {
        patient_id: String,
        visit_id: String,
        from_service: String,
        to_service: String,
        reason: String,
        capacity_override: String,
        routed_by: String,
        routed_at: Timestamp,
    }
}

/// A place in a session is held until the appointment ends without arrival.
pub const HOLDS_PLACE: &[&str] = &["booked", "arrived", "no_show"];
