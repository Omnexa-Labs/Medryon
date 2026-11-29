//! Overdue accountable work raised to a service. Thresholds are facility configuration.

use super::records::{Task, Visit};
use crate::record;
use crate::time::Timestamp;

fn s(value: &str) -> String {
    value.to_string()
}

/// A waiting class is the triaged category, or how the visit arrived before triage.
pub const WAITING_CLASSES: &[&str] =
    &["emergency", "very_urgent", "urgent", "routine", "untriaged"];

record! {
    pub struct Escalation = "escalation" {
        patient_id: String,
        visit_id: String,
        service: String,
        subject_kind: String,
        subject_id: String,
        due_at: Timestamp,
        limit_minutes: Option<i32>,
        opened_at: Timestamp,
        status: String = s("open"),
        acknowledged_by: Option<String>,
        acknowledged_at: Option<Timestamp>,
        acknowledgement_note: String,
        resolved_at: Option<Timestamp>,
        resolution: String,
        /// Level 2: nobody acknowledged in time and it was raised beyond the service inbox.
        level: i32 = 1,
        escalated_at: Option<Timestamp>,
        escalated_to: Option<String>,
    }
}

record! {
    /// A pointer for one member to look at something. It carries no patient content.
    pub struct Notification = "notification" {
        recipient_id: String,
        category: String,
        service: String,
        reference_kind: String,
        reference_id: String,
        created_at: Timestamp,
        read_at: Option<Timestamp>,
    }
}

pub fn waiting_class(visit: &Visit) -> &str {
    match visit.acuity.as_deref() {
        Some(acuity) if !acuity.is_empty() => acuity,
        _ if visit.arrival_mode == "emergency" => "emergency",
        _ => "untriaged",
    }
}

/// When a waiting visit breaches its configured limit; None without a configured limit.
pub fn waiting_due(visit: &Visit, limit: Option<i64>) -> Option<(Timestamp, i64)> {
    let minutes = limit.filter(|m| *m != 0)?;
    if visit.status != "registered" {
        return None;
    }
    Some((visit.registered_at.plus_minutes(minutes), minutes))
}

pub fn task_due(task: &Task) -> Option<Timestamp> {
    (task.required && task.status != "completed").then_some(task.due_at)
}
