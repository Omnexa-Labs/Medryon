//! Command/query boundaries and clinical workflows. No HTTP or SQL text here except
//! through the unit of work.

pub mod access;
pub mod administration;
pub mod bootstrap;
pub mod care;
pub mod catalog;
pub mod chart;
pub mod clinical;
pub mod commands;
pub mod duty_expiry;
pub mod erasure;
pub mod escalation;
pub mod flow;
pub mod frontdoor;
pub mod inputs;
pub mod laboratory;
pub mod links;
pub mod notifications;
pub mod orders;
pub mod person;
pub mod prescribing;
pub mod queries;
pub mod registry;
pub mod scheduling;
pub mod validate;
